namespace FusionOS.BuildingBlocks.Application.Abstractions;

// Cross-module contracts for sales-channel connectors (Integration Hub ↔ Inventory ↔ Sales).
// Same pattern as IPlanEntitlementService / ISalesInvoiceReadService: the interface
// lives here, the owning module implements it, and the caller never references that
// module. Calls are in-process, so connector orders arrive even where Kafka is not
// running (single-server / LAN installs). These services run without a signed-in user
// (background scheduler, webhooks), so they are NOT MediatR requests and do their own
// tenant scoping by the companyId they are given.

/// <summary>A channel SKU resolved to a FusionOS product via the channel SKU mapping.</summary>
public sealed record ChannelSkuMatch(string ChannelSku, Guid ProductId, string? ChannelProductId);

/// <summary>Stock to publish for one mapped channel listing: on hand minus active reservations, never negative.</summary>
public sealed record ChannelStockLevel(string ChannelSku, string? ChannelProductId, Guid ProductId, decimal Available);

/// <summary>Inventory-owned view of the channel catalogue (implemented by the Inventory module).</summary>
public interface IChannelCatalogService
{
    /// <summary>Case-insensitive SKU lookup for one channel; inactive mappings are ignored. Missing SKUs are simply absent.</summary>
    Task<IReadOnlyDictionary<string, ChannelSkuMatch>> ResolveSkusAsync(Guid companyId, string channel, IReadOnlyCollection<string> channelSkus, CancellationToken cancellationToken = default);

    /// <summary>Available stock for every active mapping of a channel.</summary>
    Task<IReadOnlyList<ChannelStockLevel>> GetStockLevelsAsync(Guid companyId, string channel, CancellationToken cancellationToken = default);
}

public sealed record ChannelOrderLine(Guid ProductId, decimal Quantity, decimal UnitPrice);

/// <summary>A marketplace/storefront order in FusionOS terms, after SKU mapping.</summary>
public sealed record ChannelOrderSubmission(
    string Channel,
    string ChannelOrderId,
    IReadOnlyList<ChannelOrderLine> Lines,
    DateTimeOffset? OrderDate,
    string? BuyerName,
    string? ShipToState,
    string? ChannelStatus,
    bool Confirm);

/// <summary>Outcome: "Created" or "Duplicate" (already imported — idempotent).</summary>
public sealed record ChannelOrderSubmissionResult(string Outcome, Guid SalesOrderId);

/// <summary>Sales-owned entry point that turns a channel order into a sales order (implemented by the Sales module).</summary>
public interface IChannelOrderIntake
{
    Task<ChannelOrderSubmissionResult> SubmitAsync(Guid companyId, ChannelOrderSubmission order, CancellationToken cancellationToken = default);
}
