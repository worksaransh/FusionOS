using FusionOS.Modules.IntegrationHub.Domain.ConnectorRuntime;

namespace FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;

/// <summary>Encrypts/decrypts connection settings (AES-256-GCM in Infrastructure).</summary>
public interface ISettingProtector
{
    int CurrentKeyVersion { get; }
    string Protect(string plainText, Guid companyId, Guid connectionId, string name);
    string Unprotect(string cipherText, int keyVersion, Guid companyId, Guid connectionId, string name);
}

public interface IConnectorRuntimeRepository
{
    Task<IReadOnlyList<ConnectorSetting>> GetSettingsAsync(Guid companyId, Guid connectionId, CancellationToken ct = default);
    Task AddSettingAsync(ConnectorSetting setting, CancellationToken ct = default);
    void RemoveSetting(ConnectorSetting setting);

    Task<IReadOnlyList<ConnectorStreamState>> GetStreamsAsync(Guid companyId, Guid connectionId, CancellationToken ct = default);
    Task<IReadOnlyList<ConnectorStreamState>> GetStreamsForCompanyAsync(Guid companyId, CancellationToken ct = default);
    Task<ConnectorStreamState?> GetStreamAsync(Guid companyId, Guid connectionId, string stream, CancellationToken ct = default);
    Task AddStreamAsync(ConnectorStreamState state, CancellationToken ct = default);
    /// <summary>Enabled streams due to run, across all companies (for the scheduler).</summary>
    Task<IReadOnlyList<ConnectorStreamState>> GetDueStreamsAsync(DateTimeOffset now, int max, CancellationToken ct = default);

    Task<ConnectorSyncItem?> FindItemAsync(Guid connectionId, string stream, string externalId, string contentHash, CancellationToken ct = default);
    Task<IReadOnlyList<ConnectorSyncItem>> GetRetryableItemsAsync(Guid connectionId, string stream, int max, CancellationToken ct = default);
    Task<IReadOnlyList<ConnectorSyncItem>> GetItemsForExternalIdAsync(Guid connectionId, string stream, string externalId, CancellationToken ct = default);
    Task<ConnectorSyncItem?> GetItemAsync(Guid companyId, Guid itemId, CancellationToken ct = default);
    Task AddItemAsync(ConnectorSyncItem item, CancellationToken ct = default);
    Task<(IReadOnlyList<ConnectorSyncItem> Items, int Total)> ListItemsAsync(Guid companyId, Guid connectionId, SyncItemStatus? status, int page, int pageSize, CancellationToken ct = default);
    Task<Dictionary<SyncItemStatus, int>> CountItemsByStatusAsync(Guid companyId, Guid connectionId, CancellationToken ct = default);

    Task SaveChangesAsync(CancellationToken ct = default);
}

/// <summary>Builds a <see cref="ConnectorContext"/> (manifest + decrypted settings) for a connection.</summary>
public interface IConnectorContextFactory
{
    Task<ConnectorContext> CreateAsync(Guid companyId, Guid connectionId, CancellationToken ct = default);
    /// <summary>Webhook path: the caller is anonymous, so the company comes from the connection itself.</summary>
    Task<ConnectorContext?> CreateForWebhookAsync(Guid connectionId, CancellationToken ct = default);
}

public sealed record StreamRunResult(string Stream, bool Ok, int Read, int Processed, int Duplicates, int Failed, int DeadLettered, int RetriedOk, string? Error, string? Cursor);

/// <summary>Runs streams: paging, cursors, rate limiting, retries, idempotency, per-record log.</summary>
public interface IConnectorSyncEngine
{
    Task<StreamRunResult> RunStreamAsync(Guid companyId, Guid connectionId, string stream, CancellationToken ct = default);
    Task<ConnectionTestResult> TestAsync(Guid companyId, Guid connectionId, CancellationToken ct = default);
    /// <summary>Processes one verified webhook body as a record of stream "webhook:{topic}".</summary>
    Task<SyncItemStatus> IngestWebhookAsync(ConnectorContext context, string topic, string eventId, string rawBody, CancellationToken ct = default);
    /// <summary>Re-processes one failed / dead-lettered record from its stored payload.</summary>
    Task<SyncItemStatus> RetryItemAsync(Guid companyId, Guid itemId, CancellationToken ct = default);
}
