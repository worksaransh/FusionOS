using FusionOS.Modules.IntegrationHub.Domain.IntegrationConnectors;

namespace FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;

// ---------------------------------------------------------------------------
// Connector SDK (Wave 0). A connector is a code-defined ConnectorManifest plus
// any of the capability interfaces below. The library UI, the sync engine and
// the webhook gateway are all driven by the manifest; adding a connector means
// adding one manifest + the capability classes it supports.
// See docs/connectors/CONNECTOR_LIBRARY_PLAN.md.
// ---------------------------------------------------------------------------

public enum AuthScheme { None, ApiKey, Basic, OAuth2, ClientCredentials, Certificate, File, Device }

public enum ConnectorMaturity { Planned, Beta, GA }

public enum Capability
{
    TestConnection,
    OrdersIn,
    OrderStatusOut,
    StockOut,
    CatalogOut,
    PricesOut,
    Fulfilment,
    SettlementsIn,
    PaymentsIn,
    BankFeed,
    EInvoice,
    EWayBill,
    GstReturns,
    GstinLookup,
    VouchersOut,
    MasterData,
    LeadsIn,
    Messaging,
    Files,
    Webhooks,
}

public enum ApiAccess { PublicApi, PartnerApproval, FileBased, LocalDevice }

/// <summary>A configuration value the connect wizard asks for. Secrets are write-only.</summary>
public sealed record ConfigField(string Name, string Label, bool IsSecret, bool Required, string? Help = null, string? Placeholder = null);

/// <summary>A pull stream the sync engine can schedule, with its default interval.</summary>
/// <param name="Outbound">FusionOS writes to the provider (e.g. stock). Off until the user turns it on, because it overwrites data there.</param>
public sealed record StreamDefinition(string Code, string Label, int DefaultIntervalMinutes, string Description, bool Outbound = false);

/// <summary>Provider throughput: steady requests/second and burst size, enforced per connection.</summary>
public sealed record RateLimit(double RequestsPerSecond, int Burst)
{
    public static readonly RateLimit Default = new(2, 4);
}

public sealed record ConnectorManifest(
    string Code,
    string Name,
    ConnectorCategory Category,
    string Vendor,
    string Description,
    AuthScheme Auth,
    ApiAccess Access,
    ConnectorMaturity Maturity,
    int Wave,
    IReadOnlyList<Capability> Capabilities,
    IReadOnlyList<ConfigField> Config,
    IReadOnlyList<StreamDefinition> Streams,
    IReadOnlyList<string> WebhookTopics,
    RateLimit RateLimit,
    string? DocsUrl = null,
    /// <summary>IntegrationConnector.Provider value of the legacy adapter this connector supersedes (e.g. "Shopify").</summary>
    string? LegacyProvider = null)
{
    public bool IsRunnable => Maturity != ConnectorMaturity.Planned;
}

/// <summary>Everything a connector gets at run time: who, which connection, and its decrypted settings.</summary>
public sealed record ConnectorContext(
    Guid CompanyId,
    Guid ConnectionId,
    ConnectorManifest Manifest,
    IReadOnlyDictionary<string, string> Settings)
{
    public string Require(string name) =>
        Settings.TryGetValue(name, out var v) && !string.IsNullOrWhiteSpace(v)
            ? v
            : throw new ConnectorConfigurationException($"'{Manifest.Config.FirstOrDefault(f => f.Name == name)?.Label ?? name}' is not configured.");

    public string? Optional(string name) => Settings.TryGetValue(name, out var v) && !string.IsNullOrWhiteSpace(v) ? v : null;
}

/// <summary>One record read from a stream: the provider's id, its raw payload and a one-line summary for the log.</summary>
public sealed record StreamRecord(string ExternalId, string PayloadJson, string? Summary = null);

/// <summary>One page of a stream: records, the cursor to resume from, and whether more pages follow now.</summary>
public sealed record StreamBatch(IReadOnlyList<StreamRecord> Records, string? NextCursor, bool HasMore);

public sealed record ConnectionTestResult(bool Succeeded, string Message);

// ---- Capability interfaces -------------------------------------------------

/// <summary>Implemented by every runnable connector: checks the settings work against the provider.</summary>
public interface IConnectionTester
{
    string ConnectorCode { get; }
    Task<ConnectionTestResult> TestAsync(ConnectorContext context, CancellationToken cancellationToken);
}

/// <summary>Reads one page of a stream starting at <paramref name="cursor"/> (null = from the beginning / default look-back).</summary>
public interface IStreamReader
{
    string ConnectorCode { get; }
    string Stream { get; }
    Task<StreamBatch> ReadAsync(ConnectorContext context, string? cursor, CancellationToken cancellationToken);
}

/// <summary>
/// Processes one record into FusionOS. Wave 0 records and validates records
/// (the default handler accepts them); Wave 1 handlers hand them to Sales /
/// Inventory / Finance through integration events.
/// </summary>
public interface IRecordHandler
{
    string ConnectorCode { get; }
    string Stream { get; }
    Task HandleAsync(ConnectorContext context, StreamRecord record, CancellationToken cancellationToken);
}

/// <summary>Verifies a webhook request really came from the provider.</summary>
public interface IWebhookVerifier
{
    string ConnectorCode { get; }
    /// <summary>Returns the topic (e.g. "orders/create") when valid, null when the signature does not match.</summary>
    string? Verify(ConnectorContext context, IReadOnlyDictionary<string, string> headers, string rawBody);
    /// <summary>The provider's id for the event (for idempotency); falls back to a body hash.</summary>
    string? EventId(IReadOnlyDictionary<string, string> headers, string rawBody);
}

// ---- Errors ----------------------------------------------------------------

/// <summary>Missing or invalid settings — not retried; shown to the user.</summary>
public class ConnectorConfigurationException(string message) : Exception(message);

/// <summary>Provider rejected the credentials (401/403) — not retried; the connection is flagged.</summary>
public sealed class ConnectorAuthException(string message) : ConnectorConfigurationException(message);

/// <summary>Temporary provider problem (timeouts, 429, 5xx) — retried with back-off.</summary>
public sealed class ConnectorTransientException(string message, TimeSpan? retryAfter = null) : Exception(message)
{
    public TimeSpan? RetryAfter { get; } = retryAfter;
}
