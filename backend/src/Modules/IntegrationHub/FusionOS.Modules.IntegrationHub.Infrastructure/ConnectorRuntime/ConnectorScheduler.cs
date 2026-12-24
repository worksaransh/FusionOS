using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime;

/// <summary>
/// Runs enabled connector streams when they are due (every 30 s it picks up to
/// 20 due streams across all companies). Each run gets its own DI scope and
/// DbContext; failures are recorded on the stream state (with back-off) and
/// never stop the scheduler.
/// </summary>
public sealed class ConnectorScheduler(IServiceScopeFactory scopes, ILogger<ConnectorScheduler> logger) : BackgroundService
{
    private static readonly TimeSpan Tick = TimeSpan.FromSeconds(30);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Let the host finish starting (migrations run at startup).
        await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await RunDueAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Connector scheduler tick failed");
            }
            await Task.Delay(Tick, stoppingToken);
        }
    }

    private async Task RunDueAsync(CancellationToken ct)
    {
        IReadOnlyList<(Guid CompanyId, Guid ConnectionId, string Stream)> due;
        using (var scope = scopes.CreateScope())
        {
            var runtime = scope.ServiceProvider.GetRequiredService<IConnectorRuntimeRepository>();
            due = (await runtime.GetDueStreamsAsync(DateTimeOffset.UtcNow, 20, ct))
                .Select(s => (s.CompanyId, s.ConnectorConnectionId, s.Stream)).ToList();
        }

        foreach (var (companyId, connectionId, stream) in due)
        {
            using var scope = scopes.CreateScope();
            var engine = scope.ServiceProvider.GetRequiredService<IConnectorSyncEngine>();
            try
            {
                var result = await engine.RunStreamAsync(companyId, connectionId, stream, ct);
                logger.LogInformation("Connector stream {Stream} on {ConnectionId}: read {Read}, processed {Processed}, failed {Failed}, dead {Dead}{Error}",
                    stream, connectionId, result.Read, result.Processed, result.Failed, result.DeadLettered, result.Error is null ? "" : $", error: {result.Error}");
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogWarning(ex, "Scheduled run of stream {Stream} on {ConnectionId} failed", stream, connectionId);
            }
        }
    }
}
