using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;
using FusionOS.Modules.IntegrationHub.Domain.ConnectorConnections;
using FusionOS.Modules.IntegrationHub.Domain.ConnectorRuntime;
using FusionOS.Modules.IntegrationHub.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime;

public sealed class ConnectorRuntimeRepository(IntegrationHubDbContext db) : IConnectorRuntimeRepository
{
    public async Task<IReadOnlyList<ConnectorSetting>> GetSettingsAsync(Guid companyId, Guid connectionId, CancellationToken ct = default) =>
        await db.ConnectorSettings.Where(s => s.CompanyId == companyId && s.ConnectorConnectionId == connectionId).ToListAsync(ct);

    public async Task AddSettingAsync(ConnectorSetting setting, CancellationToken ct = default) => await db.ConnectorSettings.AddAsync(setting, ct);

    public void RemoveSetting(ConnectorSetting setting) => db.ConnectorSettings.Remove(setting);

    public async Task<IReadOnlyList<ConnectorStreamState>> GetStreamsAsync(Guid companyId, Guid connectionId, CancellationToken ct = default) =>
        await db.ConnectorStreamStates.Where(s => s.CompanyId == companyId && s.ConnectorConnectionId == connectionId).ToListAsync(ct);

    public async Task<IReadOnlyList<ConnectorStreamState>> GetStreamsForCompanyAsync(Guid companyId, CancellationToken ct = default) =>
        await db.ConnectorStreamStates.Where(s => s.CompanyId == companyId).ToListAsync(ct);

    public Task<ConnectorStreamState?> GetStreamAsync(Guid companyId, Guid connectionId, string stream, CancellationToken ct = default) =>
        db.ConnectorStreamStates.FirstOrDefaultAsync(s => s.CompanyId == companyId && s.ConnectorConnectionId == connectionId && s.Stream == stream, ct);

    public async Task AddStreamAsync(ConnectorStreamState state, CancellationToken ct = default) => await db.ConnectorStreamStates.AddAsync(state, ct);

    public async Task<IReadOnlyList<ConnectorStreamState>> GetDueStreamsAsync(DateTimeOffset now, int max, CancellationToken ct = default)
    {
        var connected = db.ConnectorConnections.Where(c => c.Status != ConnectionStatus.Disconnected).Select(c => c.Id);
        return await db.ConnectorStreamStates
            .Where(s => s.Enabled && s.NextRunAt != null && s.NextRunAt <= now && connected.Contains(s.ConnectorConnectionId))
            .OrderBy(s => s.NextRunAt)
            .Take(max)
            .ToListAsync(ct);
    }

    public Task<ConnectorSyncItem?> FindItemAsync(Guid connectionId, string stream, string externalId, string contentHash, CancellationToken ct = default) =>
        db.ConnectorSyncItems.FirstOrDefaultAsync(i => i.ConnectorConnectionId == connectionId && i.Stream == stream && i.ExternalId == externalId && i.ContentHash == contentHash, ct);

    public async Task<IReadOnlyList<ConnectorSyncItem>> GetRetryableItemsAsync(Guid connectionId, string stream, int max, CancellationToken ct = default) =>
        await db.ConnectorSyncItems
            .Where(i => i.ConnectorConnectionId == connectionId && i.Stream == stream && i.Status == SyncItemStatus.Failed)
            .OrderBy(i => i.LastAttemptAt)
            .Take(max)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<ConnectorSyncItem>> GetItemsForExternalIdAsync(Guid connectionId, string stream, string externalId, CancellationToken ct = default) =>
        await db.ConnectorSyncItems.Where(i => i.ConnectorConnectionId == connectionId && i.Stream == stream && i.ExternalId == externalId).ToListAsync(ct);

    public Task<ConnectorSyncItem?> GetItemAsync(Guid companyId, Guid itemId, CancellationToken ct = default) =>
        db.ConnectorSyncItems.FirstOrDefaultAsync(i => i.CompanyId == companyId && i.Id == itemId, ct);

    public async Task AddItemAsync(ConnectorSyncItem item, CancellationToken ct = default) => await db.ConnectorSyncItems.AddAsync(item, ct);

    public async Task<(IReadOnlyList<ConnectorSyncItem> Items, int Total)> ListItemsAsync(Guid companyId, Guid connectionId, SyncItemStatus? status, int page, int pageSize, CancellationToken ct = default)
    {
        var q = db.ConnectorSyncItems.Where(i => i.CompanyId == companyId && i.ConnectorConnectionId == connectionId);
        if (status is { } s) q = q.Where(i => i.Status == s);
        var total = await q.CountAsync(ct);
        var items = await q.OrderByDescending(i => i.LastAttemptAt).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return (items, total);
    }

    public async Task<Dictionary<SyncItemStatus, int>> CountItemsByStatusAsync(Guid companyId, Guid connectionId, CancellationToken ct = default) =>
        await db.ConnectorSyncItems
            .Where(i => i.CompanyId == companyId && i.ConnectorConnectionId == connectionId)
            .GroupBy(i => i.Status)
            .Select(g => new { g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Key, x => x.Count, ct);

    public Task SaveChangesAsync(CancellationToken ct = default) => db.SaveChangesAsync(ct);
}

public sealed class ConnectorContextFactory(IntegrationHubDbContext db, IConnectorRuntimeRepository runtime, ISettingProtector protector) : IConnectorContextFactory
{
    public async Task<ConnectorContext> CreateAsync(Guid companyId, Guid connectionId, CancellationToken ct = default) =>
        await BuildAsync(companyId, connectionId, ct) ?? throw new KeyNotFoundException($"Connection '{connectionId}' was not found.");

    public async Task<ConnectorContext?> CreateForWebhookAsync(Guid connectionId, CancellationToken ct = default)
    {
        var companyId = await db.ConnectorConnections.Where(c => c.Id == connectionId && c.Status != ConnectionStatus.Disconnected)
            .Select(c => (Guid?)c.CompanyId).FirstOrDefaultAsync(ct);
        return companyId is null ? null : await BuildAsync(companyId.Value, connectionId, ct);
    }

    private async Task<ConnectorContext?> BuildAsync(Guid companyId, Guid connectionId, CancellationToken ct)
    {
        var row = await (from c in db.ConnectorConnections
                         join k in db.IntegrationConnectors on c.IntegrationConnectorId equals k.Id
                         where c.Id == connectionId && c.CompanyId == companyId
                         select new { k.Code }).FirstOrDefaultAsync(ct);
        if (row is null) return null;
        var manifest = ConnectorCatalog.Find(row.Code)
            ?? throw new ConnectorConfigurationException($"Connector '{row.Code}' is not part of the connector library.");
        var settings = (await runtime.GetSettingsAsync(companyId, connectionId, ct))
            .ToDictionary(s => s.Name, s => protector.Unprotect(s.CipherText, s.KeyVersion, companyId, connectionId, s.Name));
        return new ConnectorContext(companyId, connectionId, manifest, settings);
    }
}
