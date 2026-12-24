using FluentValidation;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.IntegrationHub.Application.ConnectorConnections.Contracts;
using FusionOS.Modules.IntegrationHub.Application.IntegrationConnectors.Contracts;
using FusionOS.Modules.IntegrationHub.Domain.ConnectorConnections;
using FusionOS.Modules.IntegrationHub.Domain.ConnectorRuntime;
using FusionOS.Modules.IntegrationHub.Domain.IntegrationConnectors;
using MediatR;

namespace FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;

// ============================== DTOs ===========================================

public sealed record ConfigFieldDto(string Name, string Label, bool IsSecret, bool Required, string? Help, string? Placeholder);
public sealed record StreamDefinitionDto(string Code, string Label, int DefaultIntervalMinutes, string Description, bool Outbound);

public sealed record ConnectorManifestDto(
    string Code, string Name, string Category, string Vendor, string Description, string Auth, string Access,
    string Maturity, int Wave, IReadOnlyList<string> Capabilities, IReadOnlyList<ConfigFieldDto> Config,
    IReadOnlyList<StreamDefinitionDto> Streams, IReadOnlyList<string> WebhookTopics, double RequestsPerSecond, string? DocsUrl);

public sealed record SettingStatusDto(string Name, bool IsSet, bool IsSecret, string? Value);

public sealed record StreamStateDto(
    string Stream, bool Enabled, int IntervalMinutes, string? Cursor, DateTimeOffset? LastRunAt, DateTimeOffset? NextRunAt,
    string LastStatus, int ConsecutiveFailures, string? LastError, int LastRecordCount);

public sealed record LibraryConnectionDto(
    Guid Id, string Label, string ConnectorCode, string Status, DateTimeOffset ConnectedAt,
    IReadOnlyList<SettingStatusDto> Settings, IReadOnlyList<StreamStateDto> Streams,
    IReadOnlyDictionary<string, int> ItemCounts, string WebhookUrl);

public sealed record ConnectorLibraryDto(IReadOnlyList<ConnectorManifestDto> Connectors, IReadOnlyList<LibraryConnectionDto> Connections);

public sealed record SyncItemDto(
    Guid Id, string Stream, string ExternalId, string Status, int Attempts, string? Error, string? Summary,
    DateTimeOffset LastAttemptAt, DateTimeOffset CreatedAt);

internal static class LibraryMapping
{
    public static ConnectorManifestDto ToDto(this ConnectorManifest m) => new(
        m.Code, m.Name, m.Category.ToString(), m.Vendor, m.Description, m.Auth.ToString(), m.Access.ToString(),
        m.Maturity.ToString(), m.Wave, m.Capabilities.Select(c => c.ToString()).ToList(),
        m.Config.Select(c => new ConfigFieldDto(c.Name, c.Label, c.IsSecret, c.Required, c.Help, c.Placeholder)).ToList(),
        m.Streams.Select(s => new StreamDefinitionDto(s.Code, s.Label, s.DefaultIntervalMinutes, s.Description, s.Outbound)).ToList(),
        m.WebhookTopics, m.RateLimit.RequestsPerSecond, m.DocsUrl);

    public static StreamStateDto ToDto(this ConnectorStreamState s) => new(
        s.Stream, s.Enabled, s.IntervalMinutes, s.Cursor, s.LastRunAt, s.NextRunAt, s.LastStatus.ToString(),
        s.ConsecutiveFailures, s.LastError, s.LastRecordCount);

    public static SyncItemDto ToDto(this ConnectorSyncItem i) => new(
        i.Id, i.Stream, i.ExternalId, i.Status.ToString(), i.Attempts, i.Error, i.Summary, i.LastAttemptAt, i.CreatedAt);

    public static string WebhookPath(string connectorCode, Guid connectionId) =>
        $"/api/v1/integration-hub/webhooks/{connectorCode}/{connectionId}";
}

// ============================== Library (read) ==================================

/// <summary>The whole library: every manifest plus this company's library connections with settings/stream status.</summary>
public sealed record GetConnectorLibraryQuery(Guid CompanyId) : IQuery<ConnectorLibraryDto>, IRequirePermission
{
    public string[] RequiredPermissions => new[] { "integration_hub.connector.read" };
}

public sealed class GetConnectorLibraryQueryHandler : IRequestHandler<GetConnectorLibraryQuery, ConnectorLibraryDto>
{
    private readonly IIntegrationConnectorRepository _connectors;
    private readonly IConnectorConnectionRepository _connections;
    private readonly IConnectorRuntimeRepository _runtime;
    private readonly ISettingProtector _protector;

    public GetConnectorLibraryQueryHandler(IIntegrationConnectorRepository connectors, IConnectorConnectionRepository connections, IConnectorRuntimeRepository runtime, ISettingProtector protector)
    {
        _connectors = connectors;
        _connections = connections;
        _runtime = runtime;
        _protector = protector;
    }

    public async Task<ConnectorLibraryDto> Handle(GetConnectorLibraryQuery request, CancellationToken ct)
    {
        var catalogue = (await _connectors.ListAsync(request.CompanyId, null, 1, 1000, ct)).ToDictionary(c => c.Id);
        var connections = await _connections.ListAsync(request.CompanyId, 1, 1000, ct);
        var streams = (await _runtime.GetStreamsForCompanyAsync(request.CompanyId, ct)).ToLookup(s => s.ConnectorConnectionId);

        var result = new List<LibraryConnectionDto>();
        foreach (var conn in connections.Where(c => c.Status != ConnectionStatus.Disconnected))
        {
            if (!catalogue.TryGetValue(conn.IntegrationConnectorId, out var connector)) continue;
            var manifest = ConnectorCatalog.Find(connector.Code);
            if (manifest is null) continue; // legacy connection without a library manifest

            var settings = await _runtime.GetSettingsAsync(request.CompanyId, conn.Id, ct);
            var byName = settings.ToDictionary(s => s.Name);
            var settingDtos = manifest.Config.Select(f =>
            {
                var has = byName.TryGetValue(f.Name, out var s);
                string? value = null;
                if (has && !f.IsSecret)
                    value = _protector.Unprotect(s!.CipherText, s.KeyVersion, request.CompanyId, conn.Id, f.Name);
                return new SettingStatusDto(f.Name, has, f.IsSecret, value);
            }).ToList();

            var counts = await _runtime.CountItemsByStatusAsync(request.CompanyId, conn.Id, ct);
            result.Add(new LibraryConnectionDto(
                conn.Id, conn.Label, manifest.Code, conn.Status.ToString(), conn.ConnectedAt, settingDtos,
                streams[conn.Id].OrderBy(s => s.Stream).Select(s => s.ToDto()).ToList(),
                counts.ToDictionary(k => k.Key.ToString(), v => v.Value),
                LibraryMapping.WebhookPath(manifest.Code, conn.Id)));
        }

        return new ConnectorLibraryDto(ConnectorCatalog.All.Select(m => m.ToDto()).ToList(), result);
    }
}

// ============================== Install =========================================

/// <summary>Connects a library connector: ensures its catalogue row, creates the connection and its stream states (disabled).</summary>
public sealed record InstallConnectorCommand(Guid CompanyId, string ConnectorCode, string Label)
    : ICommand<LibraryConnectionCreatedDto>, IRequirePermission, IAuditableCommand
{
    public string[] RequiredPermissions => new[] { "integration_hub.connection.connect" };
    public string EntityType => nameof(ConnectorConnection);
    public Guid EntityId { get; init; }
    public string Action => "Installed";
}

public sealed record LibraryConnectionCreatedDto(Guid ConnectionId, string ConnectorCode);

public sealed class InstallConnectorValidator : AbstractValidator<InstallConnectorCommand>
{
    public InstallConnectorValidator()
    {
        RuleFor(x => x.CompanyId).NotEmpty();
        RuleFor(x => x.Label).NotEmpty().MaximumLength(100);
        RuleFor(x => x.ConnectorCode).NotEmpty()
            .Must(c => ConnectorCatalog.Find(c) is { IsRunnable: true })
            .WithMessage("This connector is not available yet (planned).");
    }
}

public sealed class InstallConnectorCommandHandler : IRequestHandler<InstallConnectorCommand, LibraryConnectionCreatedDto>
{
    private readonly IIntegrationConnectorRepository _connectors;
    private readonly IConnectorConnectionRepository _connections;
    private readonly IConnectorRuntimeRepository _runtime;
    private readonly IUnitOfWork _unitOfWork;

    public InstallConnectorCommandHandler(IIntegrationConnectorRepository connectors, IConnectorConnectionRepository connections, IConnectorRuntimeRepository runtime, IUnitOfWork unitOfWork)
    {
        _connectors = connectors;
        _connections = connections;
        _runtime = runtime;
        _unitOfWork = unitOfWork;
    }

    public async Task<LibraryConnectionCreatedDto> Handle(InstallConnectorCommand request, CancellationToken ct)
    {
        var manifest = ConnectorCatalog.Find(request.ConnectorCode)!;
        var existing = (await _connectors.ListAsync(request.CompanyId, null, 1, 1000, ct))
            .FirstOrDefault(c => string.Equals(c.Code, manifest.Code, StringComparison.OrdinalIgnoreCase));
        if (existing is null)
        {
            existing = IntegrationConnector.Create(request.CompanyId, manifest.Code, manifest.Name, manifest.LegacyProvider ?? manifest.Vendor, manifest.Category);
            await _connectors.AddAsync(existing, ct);
        }

        var connection = ConnectorConnection.Create(request.CompanyId, existing.Id, request.Label);
        await _connections.AddAsync(connection, ct);
        foreach (var s in manifest.Streams)
            await _runtime.AddStreamAsync(ConnectorStreamState.Create(request.CompanyId, connection.Id, s.Code, s.DefaultIntervalMinutes), ct);

        await _unitOfWork.SaveChangesAsync(ct);
        return new LibraryConnectionCreatedDto(connection.Id, manifest.Code);
    }
}

// ============================== Settings (vault) =================================

/// <summary>Writes connection settings into the encrypted vault. Null/empty value = leave unchanged; "__clear__" removes it.</summary>
public sealed record SetConnectionSettingsCommand(Guid CompanyId, Guid ConnectionId, IReadOnlyDictionary<string, string?> Values)
    : ICommand<IReadOnlyList<SettingStatusDto>>, IRequirePermission, IAuditableCommand
{
    public const string Clear = "__clear__";
    public string[] RequiredPermissions => new[] { "integration_hub.credential.configure" };
    public string EntityType => nameof(ConnectorConnection);
    public Guid EntityId => ConnectionId;
    public string Action => "SettingsUpdated";
}

public sealed class SetConnectionSettingsValidator : AbstractValidator<SetConnectionSettingsCommand>
{
    public SetConnectionSettingsValidator()
    {
        RuleFor(x => x.CompanyId).NotEmpty();
        RuleFor(x => x.ConnectionId).NotEmpty();
        RuleFor(x => x.Values).NotNull();
        RuleForEach(x => x.Values).Must(kv => kv.Value is null || kv.Value.Length <= 4000).WithMessage("A setting value is too long.");
    }
}

public sealed class SetConnectionSettingsCommandHandler : IRequestHandler<SetConnectionSettingsCommand, IReadOnlyList<SettingStatusDto>>
{
    private readonly IConnectorContextFactory _contexts;
    private readonly IConnectorRuntimeRepository _runtime;
    private readonly ISettingProtector _protector;

    public SetConnectionSettingsCommandHandler(IConnectorContextFactory contexts, IConnectorRuntimeRepository runtime, ISettingProtector protector)
    {
        _contexts = contexts;
        _runtime = runtime;
        _protector = protector;
    }

    public async Task<IReadOnlyList<SettingStatusDto>> Handle(SetConnectionSettingsCommand request, CancellationToken ct)
    {
        var context = await _contexts.CreateAsync(request.CompanyId, request.ConnectionId, ct);
        var fields = context.Manifest.Config.ToDictionary(f => f.Name);
        var unknown = request.Values.Keys.Where(k => !fields.ContainsKey(k)).ToList();
        if (unknown.Count > 0)
            throw new BuildingBlocks.Application.Exceptions.ValidationException(new[] { new FluentValidation.Results.ValidationFailure("Values", $"Unknown setting(s): {string.Join(", ", unknown)}.") });

        var current = (await _runtime.GetSettingsAsync(request.CompanyId, request.ConnectionId, ct)).ToDictionary(s => s.Name);
        foreach (var (name, value) in request.Values)
        {
            if (string.IsNullOrEmpty(value)) continue;
            if (value == SetConnectionSettingsCommand.Clear)
            {
                if (current.TryGetValue(name, out var gone)) _runtime.RemoveSetting(gone);
                continue;
            }
            var cipher = _protector.Protect(value.Trim(), request.CompanyId, request.ConnectionId, name);
            if (current.TryGetValue(name, out var s)) s.Replace(cipher, _protector.CurrentKeyVersion);
            else await _runtime.AddSettingAsync(ConnectorSetting.Create(request.CompanyId, request.ConnectionId, name, cipher, _protector.CurrentKeyVersion, fields[name].IsSecret), ct);
        }
        await _runtime.SaveChangesAsync(ct);

        var after = (await _runtime.GetSettingsAsync(request.CompanyId, request.ConnectionId, ct)).ToDictionary(s => s.Name);
        return context.Manifest.Config.Select(f => new SettingStatusDto(f.Name, after.ContainsKey(f.Name), f.IsSecret,
            after.TryGetValue(f.Name, out var s) && !f.IsSecret ? _protector.Unprotect(s.CipherText, s.KeyVersion, request.CompanyId, request.ConnectionId, f.Name) : null)).ToList();
    }
}

// ============================== Test / streams / run ==============================

public sealed record TestConnectionCommand(Guid CompanyId, Guid ConnectionId) : ICommand<ConnectionTestResult>, IRequirePermission
{
    public string[] RequiredPermissions => new[] { "integration_hub.sync.trigger" };
}

public sealed class TestConnectionCommandHandler(IConnectorSyncEngine engine) : IRequestHandler<TestConnectionCommand, ConnectionTestResult>
{
    public Task<ConnectionTestResult> Handle(TestConnectionCommand request, CancellationToken ct) => engine.TestAsync(request.CompanyId, request.ConnectionId, ct);
}

public sealed record ConfigureStreamCommand(Guid CompanyId, Guid ConnectionId, string Stream, bool Enabled, int IntervalMinutes, bool ResetCursor = false)
    : ICommand<StreamStateDto>, IRequirePermission, IAuditableCommand
{
    public string[] RequiredPermissions => new[] { "integration_hub.sync.trigger" };
    public string EntityType => nameof(ConnectorStreamState);
    public Guid EntityId => ConnectionId;
    public string Action => "StreamConfigured";
}

public sealed class ConfigureStreamValidator : AbstractValidator<ConfigureStreamCommand>
{
    public ConfigureStreamValidator()
    {
        RuleFor(x => x.CompanyId).NotEmpty();
        RuleFor(x => x.ConnectionId).NotEmpty();
        RuleFor(x => x.Stream).NotEmpty().MaximumLength(60);
        RuleFor(x => x.IntervalMinutes).InclusiveBetween(1, 1440);
    }
}

public sealed class ConfigureStreamCommandHandler(IConnectorRuntimeRepository runtime) : IRequestHandler<ConfigureStreamCommand, StreamStateDto>
{
    public async Task<StreamStateDto> Handle(ConfigureStreamCommand request, CancellationToken ct)
    {
        var state = await runtime.GetStreamAsync(request.CompanyId, request.ConnectionId, request.Stream, ct)
            ?? throw new KeyNotFoundException($"Stream '{request.Stream}' was not found on this connection.");
        state.Configure(request.Enabled, request.IntervalMinutes, DateTimeOffset.UtcNow);
        if (request.ResetCursor) state.ResetCursor();
        await runtime.SaveChangesAsync(ct);
        return state.ToDto();
    }
}

public sealed record RunStreamCommand(Guid CompanyId, Guid ConnectionId, string Stream) : ICommand<StreamRunResult>, IRequirePermission
{
    public string[] RequiredPermissions => new[] { "integration_hub.sync.trigger" };
}

public sealed class RunStreamCommandHandler(IConnectorSyncEngine engine) : IRequestHandler<RunStreamCommand, StreamRunResult>
{
    public Task<StreamRunResult> Handle(RunStreamCommand request, CancellationToken ct) => engine.RunStreamAsync(request.CompanyId, request.ConnectionId, request.Stream, ct);
}

public sealed record RetrySyncItemCommand(Guid CompanyId, Guid ItemId) : ICommand<string>, IRequirePermission
{
    public string[] RequiredPermissions => new[] { "integration_hub.sync.trigger" };
}

public sealed class RetrySyncItemCommandHandler(IConnectorSyncEngine engine) : IRequestHandler<RetrySyncItemCommand, string>
{
    public async Task<string> Handle(RetrySyncItemCommand request, CancellationToken ct) => (await engine.RetryItemAsync(request.CompanyId, request.ItemId, ct)).ToString();
}

public sealed record ListSyncItemsQuery(Guid CompanyId, Guid ConnectionId, string? Status = null, int Page = 1, int PageSize = 50)
    : IQuery<PagedResult<SyncItemDto>>, IRequirePermission
{
    public string[] RequiredPermissions => new[] { "integration_hub.sync.read" };
}

public sealed class ListSyncItemsQueryHandler(IConnectorRuntimeRepository runtime) : IRequestHandler<ListSyncItemsQuery, PagedResult<SyncItemDto>>
{
    public async Task<PagedResult<SyncItemDto>> Handle(ListSyncItemsQuery request, CancellationToken ct)
    {
        SyncItemStatus? status = Enum.TryParse<SyncItemStatus>(request.Status, true, out var s) ? s : null;
        var page = Math.Max(1, request.Page);
        var size = Math.Clamp(request.PageSize, 1, 500);
        var (items, total) = await runtime.ListItemsAsync(request.CompanyId, request.ConnectionId, status, page, size, ct);
        return new PagedResult<SyncItemDto>(items.Select(i => i.ToDto()).ToList(), page, size, total);
    }
}
