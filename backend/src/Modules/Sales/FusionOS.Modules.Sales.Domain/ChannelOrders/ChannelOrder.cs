using FusionOS.SharedKernel;

namespace FusionOS.Modules.Sales.Domain.ChannelOrders;

/// <summary>
/// Links a marketplace order (Shopify, Amazon, Flipkart, Meesho, Unicommerce
/// …) to the FusionOS sales order created from it. One row per
/// (company, channel, channel order id) — the unique key is what makes order
/// import idempotent: importing the same report twice never creates a second
/// sales order. Also keeps the channel's own order date, buyer and ship-to
/// state, which SalesOrder itself does not carry (its OrderDate is the date
/// it was created in FusionOS).
/// </summary>
public sealed class ChannelOrder : TenantAggregateRoot
{
    public string Channel { get; private set; } = default!;
    public string ChannelOrderId { get; private set; } = default!;
    public Guid SalesOrderId { get; private set; }
    public DateTimeOffset? ChannelOrderDate { get; private set; }
    public string? BuyerName { get; private set; }
    public string? ShipToState { get; private set; }
    public string? ChannelStatus { get; private set; }
    public decimal OrderTotal { get; private set; }

    private ChannelOrder() { }

    public static ChannelOrder Create(Guid companyId, string channel, string channelOrderId, Guid salesOrderId,
        DateTimeOffset? channelOrderDate, string? buyerName, string? shipToState, string? channelStatus, decimal orderTotal)
    {
        if (string.IsNullOrWhiteSpace(channel)) throw new ArgumentException("Channel is required.", nameof(channel));
        if (string.IsNullOrWhiteSpace(channelOrderId)) throw new ArgumentException("Channel order id is required.", nameof(channelOrderId));
        if (salesOrderId == Guid.Empty) throw new ArgumentException("Sales order is required.", nameof(salesOrderId));

        return new ChannelOrder
        {
            CompanyId = companyId,
            Channel = channel.Trim(),
            ChannelOrderId = channelOrderId.Trim(),
            SalesOrderId = salesOrderId,
            ChannelOrderDate = channelOrderDate?.ToUniversalTime(),
            BuyerName = Clean(buyerName, 200),
            ShipToState = Clean(shipToState, 100),
            ChannelStatus = Clean(channelStatus, 50),
            OrderTotal = orderTotal,
        };
    }

    private static string? Clean(string? value, int max) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim()[..Math.Min(value.Trim().Length, max)];
}
