using FusionOS.BuildingBlocks.Application.Abstractions;

namespace FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;

// ---- Wave 1 "Sell" capabilities --------------------------------------------------

public sealed record CanonicalOrderLine(string Sku, decimal Quantity, decimal UnitPrice, string? Title = null);

/// <summary>A storefront/marketplace order in one shape for every channel, before SKU mapping.</summary>
public sealed record CanonicalOrder(
    string ChannelOrderId,
    IReadOnlyList<CanonicalOrderLine> Lines,
    DateTimeOffset? OrderDate,
    string? BuyerName,
    string? ShipToState,
    string? Status);

/// <summary>Result of mapping a raw record: an order to book, or a reason it is skipped (e.g. cancelled, pending payment).</summary>
public sealed record OrderMapResult(CanonicalOrder? Order, string? SkipReason)
{
    public static OrderMapResult Book(CanonicalOrder order) => new(order, null);
    public static OrderMapResult Skip(string reason) => new(null, reason);
}

/// <summary>
/// Turns a connector's raw order payload (from a pull stream or a webhook) into a
/// <see cref="CanonicalOrder"/>. The sync engine then maps SKUs (Inventory) and books
/// the sales order (Sales) through <see cref="IChannelCatalogService"/> / <see cref="IChannelOrderIntake"/>.
/// </summary>
public interface IOrderMapper
{
    string ConnectorCode { get; }
    /// <summary>Channel name used in Channel SKU mapping and on sales orders ("Shopify", "Amazon" …).</summary>
    string Channel(ConnectorContext context);
    OrderMapResult Map(ConnectorContext context, StreamRecord record);
    /// <summary>Used when the connection has no "create_sales_orders" setting (the sandbox defaults to off).</summary>
    bool CreatesSalesOrdersByDefault => true;
}

/// <summary>
/// Pushes FusionOS stock for one mapped listing to the channel. Throw
/// ConnectorTransientException / ConnectorAuthException / any exception on failure.
/// Instances are scoped to one sync run, so they may cache lookups (location ids …).
/// </summary>
public interface IStockPublisher
{
    string ConnectorCode { get; }
    string Channel(ConnectorContext context);
    Task PublishAsync(ConnectorContext context, ChannelStockLevel level, CancellationToken cancellationToken);
}

public static class SellSettings
{
    public const string CreateSalesOrders = "create_sales_orders";
    public const string ConfirmOrders = "confirm_orders";
    public const string OrdersStream = "orders";
    public const string StockStream = "stock";

    public static bool IsYes(string? value, bool @default) => value?.Trim().ToLowerInvariant() switch
    {
        "yes" or "y" or "true" or "1" or "on" => true,
        "no" or "n" or "false" or "0" or "off" => false,
        _ => @default,
    };

    /// <summary>Order streams and order webhooks ("webhook:orders/create", "webhook:order.created") go to the order mapper.</summary>
    public static bool IsOrderStream(string stream) =>
        string.Equals(stream, OrdersStream, StringComparison.OrdinalIgnoreCase)
        || (stream.StartsWith("webhook:", StringComparison.OrdinalIgnoreCase) && stream.Contains("order", StringComparison.OrdinalIgnoreCase));
}
