using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading.RateLimiting;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;
using FusionOS.Modules.IntegrationHub.Domain.ConnectorRuntime;
using FusionOS.Modules.IntegrationHub.Domain.ConnectorSyncRuns;
using FusionOS.Modules.IntegrationHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime;

public sealed class ConnectorEngineOptions
{
    public int MaxPagesPerRun { get; set; } = 20;
    public int MaxRetriesPerRun { get; set; } = 50;
    public int MaxStockItemsPerRun { get; set; } = 2000;
    public int TransientAttempts { get; set; } = 3;
    public TimeSpan BaseRetryDelay { get; set; } = TimeSpan.FromSeconds(1);
}

/// <summary>One token bucket per connection, honouring the connector's declared rate limit (also below 1 request/second).</summary>
public sealed class ConnectorRateLimiters : IDisposable
{
    private readonly ConcurrentDictionary<Guid, RateLimiter> _limiters = new();

    public async Task WaitAsync(Guid connectionId, RateLimit limit, CancellationToken ct)
    {
        var limiter = _limiters.GetOrAdd(connectionId, _ =>
        {
            var slow = limit.RequestsPerSecond is > 0 and < 1;
            return new TokenBucketRateLimiter(new TokenBucketRateLimiterOptions
            {
                TokenLimit = Math.Max(1, limit.Burst),
                TokensPerPeriod = slow ? 1 : Math.Max(1, (int)Math.Ceiling(limit.RequestsPerSecond)),
                ReplenishmentPeriod = slow ? TimeSpan.FromSeconds(1 / limit.RequestsPerSecond) : TimeSpan.FromSeconds(1),
                QueueLimit = 1000,
                QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
                AutoReplenishment = true,
            });
        });
        using var lease = await limiter.AcquireAsync(1, ct);
    }

    public void Dispose()
    {
        foreach (var l in _limiters.Values) l.Dispose();
    }
}

/// <summary>Accepts any record whose payload is valid JSON (records without a handler or order mapper).</summary>
internal static class DefaultRecordHandler
{
    public static Task HandleAsync(StreamRecord record)
    {
        using var _ = JsonDocument.Parse(record.PayloadJson);
        return Task.CompletedTask;
    }
}

public sealed class ConnectorSyncEngine : IConnectorSyncEngine
{
    private readonly IntegrationHubDbContext _db;
    private readonly IConnectorContextFactory _contexts;
    private readonly IConnectorRuntimeRepository _runtime;
    private readonly IEnumerable<IStreamReader> _readers;
    private readonly IEnumerable<IConnectionTester> _testers;
    private readonly IEnumerable<IRecordHandler> _handlers;
    private readonly IEnumerable<IOrderMapper> _orderMappers;
    private readonly IEnumerable<IStockPublisher> _stockPublishers;
    private readonly ChannelOrderDelivery _orderDelivery;
    private readonly IChannelCatalogService _catalog;
    private readonly ConnectorRateLimiters _limiters;
    private readonly ConnectorEngineOptions _options;
    private readonly ILogger<ConnectorSyncEngine> _logger;

    public ConnectorSyncEngine(IntegrationHubDbContext db, IConnectorContextFactory contexts, IConnectorRuntimeRepository runtime,
        IEnumerable<IStreamReader> readers, IEnumerable<IConnectionTester> testers, IEnumerable<IRecordHandler> handlers,
        IEnumerable<IOrderMapper> orderMappers, IEnumerable<IStockPublisher> stockPublishers, ChannelOrderDelivery orderDelivery,
        IChannelCatalogService catalog, ConnectorRateLimiters limiters, ConnectorEngineOptions options, ILogger<ConnectorSyncEngine> logger)
    {
        _db = db;
        _contexts = contexts;
        _runtime = runtime;
        _readers = readers;
        _testers = testers;
        _handlers = handlers;
        _orderMappers = orderMappers;
        _stockPublishers = stockPublishers;
        _orderDelivery = orderDelivery;
        _catalog = catalog;
        _limiters = limiters;
        _options = options;
        _logger = logger;
    }

    public async Task<ConnectionTestResult> TestAsync(Guid companyId, Guid connectionId, CancellationToken ct = default)
    {
        ConnectorContext context;
        try
        {
            context = await _contexts.CreateAsync(companyId, connectionId, ct);
        }
        catch (ConnectorConfigurationException ex)
        {
            return new ConnectionTestResult(false, ex.Message);
        }
        var tester = _testers.FirstOrDefault(t => Same(t.ConnectorCode, context.Manifest.Code));
        if (tester is null) return new ConnectionTestResult(false, "This connector cannot be tested yet.");
        try
        {
            await _limiters.WaitAsync(connectionId, context.Manifest.RateLimit, ct);
            return await WithTransientRetries(() => tester.TestAsync(context, ct), ct);
        }
        catch (ConnectorConfigurationException ex) // includes ConnectorAuthException
        {
            return new ConnectionTestResult(false, ex.Message);
        }
        catch (Exception ex) when (IsTransient(ex))
        {
            return new ConnectionTestResult(false, $"Provider not reachable: {ex.Message}");
        }
    }

    public async Task<StreamRunResult> RunStreamAsync(Guid companyId, Guid connectionId, string stream, CancellationToken ct = default)
    {
        var context = await _contexts.CreateAsync(companyId, connectionId, ct);
        var def = context.Manifest.Streams.FirstOrDefault(s => Same(s.Code, stream))
            ?? throw new KeyNotFoundException($"Connector '{context.Manifest.Code}' has no stream '{stream}'.");
        stream = def.Code;

        var publisher = Same(stream, SellSettings.StockStream)
            ? _stockPublishers.FirstOrDefault(p => Same(p.ConnectorCode, context.Manifest.Code))
            : null;
        var reader = publisher is null
            ? _readers.FirstOrDefault(r => Same(r.ConnectorCode, context.Manifest.Code) && Same(r.Stream, stream))
                ?? throw new ConnectorConfigurationException($"Stream '{stream}' of '{context.Manifest.Name}' is not implemented yet.")
            : null;

        var state = await _runtime.GetStreamAsync(companyId, connectionId, stream, ct);
        if (state is null)
        {
            state = ConnectorStreamState.Create(companyId, connectionId, def.Code, def.DefaultIntervalMinutes);
            await _runtime.AddStreamAsync(state, ct);
        }

        var run = ConnectorSyncRun.Start(companyId, connectionId);
        await _db.ConnectorSyncRuns.AddAsync(run, ct);

        var counts = new RunCounts();
        var cursor = state.Cursor;
        string? error = null;
        try
        {
            if (publisher is not null)
            {
                await PushStockAsync(context, publisher, stream, counts, ct);
            }
            else
            {
                // 1. Retry records that failed on earlier runs.
                foreach (var item in await _runtime.GetRetryableItemsAsync(connectionId, stream, _options.MaxRetriesPerRun, ct))
                {
                    var status = await ProcessAsync(context, item, new StreamRecord(item.ExternalId, item.Payload ?? "{}", item.Summary), stream, ct);
                    if (status == SyncItemStatus.Succeeded) counts.RetriedOk++;
                    else if (status == SyncItemStatus.DeadLetter) counts.Dead++;
                }

                // 2. Read new pages from the cursor.
                for (var page = 0; page < _options.MaxPagesPerRun; page++)
                {
                    await _limiters.WaitAsync(connectionId, context.Manifest.RateLimit, ct);
                    var pageCursor = cursor;
                    var batch = await WithTransientRetries(() => reader!.ReadAsync(context, pageCursor, ct), ct);
                    foreach (var record in batch.Records)
                    {
                        counts.Read++;
                        var hash = Hash(record.PayloadJson);
                        var existing = await _runtime.FindItemAsync(connectionId, stream, record.ExternalId, hash, ct);
                        if (existing is not null)
                        {
                            counts.Duplicates++;
                            continue;
                        }
                        var item = ConnectorSyncItem.Create(companyId, connectionId, stream, record.ExternalId, hash, record.PayloadJson, record.Summary, DateTimeOffset.UtcNow);
                        await _runtime.AddItemAsync(item, ct);
                        var status = await ProcessAsync(context, item, record, stream, ct);
                        if (status == SyncItemStatus.Succeeded) counts.Processed++;
                        else if (status == SyncItemStatus.DeadLetter) counts.Dead++;
                        else counts.Failed++;
                    }
                    cursor = batch.NextCursor ?? cursor;
                    // Persist progress per page so a crash resumes from the last completed page.
                    state.RecordRun(DateTimeOffset.UtcNow, cursor, counts.Read, counts.Failed + counts.Dead, null);
                    await _db.SaveChangesAsync(ct);
                    if (!batch.HasMore) break;
                }
            }
        }
        catch (ConnectorAuthException ex)
        {
            error = ex.Message;
            var connection = await _db.ConnectorConnections.FirstAsync(c => c.Id == connectionId, ct);
            connection.MarkError();
        }
        catch (ConnectorConfigurationException ex)
        {
            error = ex.Message;
        }
        catch (Exception ex) when (IsTransient(ex))
        {
            error = $"Provider not reachable after {_options.TransientAttempts} attempts: {ex.Message}";
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(ex, "Connector stream {Stream} failed for connection {ConnectionId}", stream, connectionId);
            error = "Unexpected error while syncing — see server logs.";
        }

        state.RecordRun(DateTimeOffset.UtcNow, cursor, counts.Read, counts.Failed + counts.Dead, error);
        if (error is null) run.Complete(counts.Processed + counts.RetriedOk);
        else run.Fail(error);
        await _db.SaveChangesAsync(ct);

        return new StreamRunResult(stream, error is null, counts.Read, counts.Processed, counts.Duplicates, counts.Failed, counts.Dead, counts.RetriedOk, error, cursor);
    }

    /// <summary>
    /// Outbound stock: one sync item per channel SKU and stock value. A SKU whose latest
    /// successful push already has this value is skipped (counted as unchanged), so a
    /// 15-minute schedule only calls the channel for SKUs whose stock actually moved.
    /// </summary>
    private async Task PushStockAsync(ConnectorContext context, IStockPublisher publisher, string stream, RunCounts counts, CancellationToken ct)
    {
        var levels = await _catalog.GetStockLevelsAsync(context.CompanyId, publisher.Channel(context), ct);
        if (levels.Count == 0)
            throw new ConnectorConfigurationException($"No products are mapped to {publisher.Channel(context)} yet. Map SKUs in Inventory → Channel SKU mapping first.");

        foreach (var level in levels.Take(_options.MaxStockItemsPerRun))
        {
            counts.Read++;
            var hash = Hash($"{level.ChannelSku}|{level.Available}");
            var history = await _runtime.GetItemsForExternalIdAsync(context.ConnectionId, stream, level.ChannelSku, ct);
            var latest = history.OrderByDescending(i => i.LastAttemptAt).FirstOrDefault();
            if (latest is { Status: SyncItemStatus.Succeeded } && latest.ContentHash == hash)
            {
                counts.Duplicates++;
                continue;
            }

            var payload = JsonSerializer.Serialize(new { sku = level.ChannelSku, channelProductId = level.ChannelProductId, productId = level.ProductId, available = level.Available });
            var item = history.FirstOrDefault(i => i.ContentHash == hash);
            if (item is null)
            {
                item = ConnectorSyncItem.Create(context.CompanyId, context.ConnectionId, stream, level.ChannelSku, hash, payload, $"{level.ChannelSku}: {level.Available:0.##} available", DateTimeOffset.UtcNow);
                await _runtime.AddItemAsync(item, ct);
            }
            else
            {
                item.Reopen();
            }

            var status = await PublishAsync(context, publisher, item, level, ct);
            if (status == SyncItemStatus.Succeeded)
            {
                counts.Processed++;
                // Older failures for this SKU are superseded by the successful push.
                foreach (var old in history.Where(i => i != item && i.Status is SyncItemStatus.Failed or SyncItemStatus.DeadLetter))
                    old.MarkDuplicate(DateTimeOffset.UtcNow);
            }
            else if (status == SyncItemStatus.DeadLetter) counts.Dead++;
            else counts.Failed++;

            if (counts.Read % 25 == 0) await _db.SaveChangesAsync(ct);
        }
    }

    private async Task<SyncItemStatus> PublishAsync(ConnectorContext context, IStockPublisher publisher, ConnectorSyncItem item, ChannelStockLevel level, CancellationToken ct)
    {
        try
        {
            await _limiters.WaitAsync(context.ConnectionId, context.Manifest.RateLimit, ct);
            await WithTransientRetries(async () =>
            {
                await publisher.PublishAsync(context, level, ct);
                return true;
            }, ct);
            item.Succeed(DateTimeOffset.UtcNow);
            item.Annotate($"set to {level.Available:0.##} on {publisher.Channel(context)}");
        }
        catch (ConnectorAuthException)
        {
            throw; // stops the run and flags the connection
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            item.Fail(UserMessage(ex), DateTimeOffset.UtcNow);
        }
        return item.Status;
    }

    public async Task<SyncItemStatus> IngestWebhookAsync(ConnectorContext context, string topic, string eventId, string rawBody, CancellationToken ct = default)
    {
        var stream = $"webhook:{topic}";
        var hash = Hash(rawBody);
        var existing = await _runtime.FindItemAsync(context.ConnectionId, stream, eventId, hash, ct);
        if (existing is not null) return SyncItemStatus.Duplicate;
        var item = ConnectorSyncItem.Create(context.CompanyId, context.ConnectionId, stream, eventId, hash, rawBody, $"Webhook {topic}", DateTimeOffset.UtcNow);
        await _runtime.AddItemAsync(item, ct);
        var status = await ProcessAsync(context, item, new StreamRecord(eventId, rawBody, $"Webhook {topic}"), stream, ct);
        await _db.SaveChangesAsync(ct);
        return status;
    }

    public async Task<SyncItemStatus> RetryItemAsync(Guid companyId, Guid itemId, CancellationToken ct = default)
    {
        var item = await _runtime.GetItemAsync(companyId, itemId, ct) ?? throw new KeyNotFoundException($"Sync record '{itemId}' was not found.");
        item.Requeue();
        var context = await _contexts.CreateAsync(companyId, item.ConnectorConnectionId, ct);
        var status = await ProcessAsync(context, item, new StreamRecord(item.ExternalId, item.Payload ?? "{}", item.Summary), item.Stream, ct);
        await _db.SaveChangesAsync(ct);
        return status;
    }

    private async Task<SyncItemStatus> ProcessAsync(ConnectorContext context, ConnectorSyncItem item, StreamRecord record, string stream, CancellationToken ct)
    {
        // Outbound stock records are re-pushed with their stored value (the next scheduled run pushes the latest).
        if (Same(stream, SellSettings.StockStream))
        {
            var publisher = _stockPublishers.FirstOrDefault(p => Same(p.ConnectorCode, context.Manifest.Code));
            if (publisher is not null)
            {
                using var doc = JsonDocument.Parse(record.PayloadJson);
                var r = doc.RootElement;
                var level = new ChannelStockLevel(
                    r.GetProperty("sku").GetString()!,
                    r.TryGetProperty("channelProductId", out var cp) && cp.ValueKind == JsonValueKind.String ? cp.GetString() : null,
                    r.GetProperty("productId").GetGuid(),
                    r.GetProperty("available").GetDecimal());
                try
                {
                    return await PublishAsync(context, publisher, item, level, ct);
                }
                catch (ConnectorAuthException ex)
                {
                    item.Fail(ex.Message, DateTimeOffset.UtcNow);
                    return item.Status;
                }
            }
        }

        var handler = _handlers.FirstOrDefault(h => Same(h.ConnectorCode, context.Manifest.Code) && Same(h.Stream, stream));
        var mapper = handler is null && SellSettings.IsOrderStream(stream)
            ? _orderMappers.FirstOrDefault(m => Same(m.ConnectorCode, context.Manifest.Code))
            : null;
        try
        {
            string? note = null;
            if (handler is not null) await handler.HandleAsync(context, record, ct);
            else if (mapper is not null) note = await _orderDelivery.DeliverAsync(context, mapper, record, mapper.CreatesSalesOrdersByDefault, ct);
            else await DefaultRecordHandler.HandleAsync(record);
            item.Succeed(DateTimeOffset.UtcNow);
            if (note is not null) item.Annotate(note);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            if (ex is not (RecordRejectedException or JsonException or ArgumentException or InvalidOperationException or ConnectorConfigurationException))
                _logger.LogWarning(ex, "Processing {Stream} record {ExternalId} failed", stream, record.ExternalId);
            item.Fail(UserMessage(ex), DateTimeOffset.UtcNow);
        }
        return item.Status;
    }

    /// <summary>Messages safe to show on the sync log; anything unexpected is summarised (details go to the server log).</summary>
    private static string UserMessage(Exception ex) => ex switch
    {
        RecordRejectedException or ConnectorConfigurationException or ConnectorAuthException or ConnectorTransientException
            or ArgumentException or InvalidOperationException => ex.Message,
        JsonException => "Payload is not valid JSON.",
        HttpRequestException => $"Provider not reachable: {ex.Message}",
        DbUpdateException => "Could not save in FusionOS (database rejected it) — see server logs.",
        _ => "Unexpected error — see server logs.",
    };

    private async Task<T> WithTransientRetries<T>(Func<Task<T>> action, CancellationToken ct)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                return await action();
            }
            catch (Exception ex) when (IsTransient(ex) && attempt < _options.TransientAttempts)
            {
                var delay = ex is ConnectorTransientException { RetryAfter: { } ra } ? ra : _options.BaseRetryDelay * Math.Pow(2, attempt - 1);
                if (delay > TimeSpan.FromSeconds(30)) delay = TimeSpan.FromSeconds(30);
                await Task.Delay(delay, ct);
            }
        }
    }

    private static bool IsTransient(Exception ex) =>
        ex is ConnectorTransientException or HttpRequestException or TimeoutException
        || (ex is TaskCanceledException tce && tce.InnerException is TimeoutException);

    private static bool Same(string a, string b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    internal static string Hash(string payload) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(payload)))[..32];

    private sealed class RunCounts
    {
        public int Read, Processed, Duplicates, Failed, Dead, RetriedOk;
    }
}
