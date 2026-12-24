using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime;

/// <summary>Exception whose message is shown to the user on the sync log as-is (no stack, no secrets).</summary>
public sealed class RecordRejectedException(string message) : Exception(message);

/// <summary>
/// Books a connector order in FusionOS: raw payload → canonical order (connector's
/// <see cref="IOrderMapper"/>) → channel SKUs → products (Inventory's
/// <see cref="IChannelCatalogService"/>) → sales order (Sales' <see cref="IChannelOrderIntake"/>).
/// Returns the note shown on the sync log. Unmapped SKUs fail the record with a
/// message telling the user exactly which SKUs to map; after mapping, Retry books it.
/// </summary>
public sealed class ChannelOrderDelivery(IChannelCatalogService catalog, IChannelOrderIntake intake)
{
    public async Task<string> DeliverAsync(ConnectorContext context, IOrderMapper mapper, StreamRecord record, bool createByDefault, CancellationToken ct)
    {
        var mapped = mapper.Map(context, record);
        if (mapped.Order is null) return $"Skipped: {mapped.SkipReason}";

        if (!SellSettings.IsYes(context.Optional(SellSettings.CreateSalesOrders), createByDefault))
            return "Received (creating sales orders is off)";

        var order = mapped.Order;
        var channel = mapper.Channel(context);
        if (order.Lines.Count == 0) throw new RecordRejectedException($"Order {order.ChannelOrderId} has no item lines.");
        var missingSku = order.Lines.Where(l => string.IsNullOrWhiteSpace(l.Sku)).Select(l => l.Title ?? "an item").ToList();
        if (missingSku.Count > 0)
            throw new RecordRejectedException($"{string.Join(", ", missingSku)} has no SKU on {channel}. Add a SKU to the item on {channel}, then retry.");

        var skus = order.Lines.Select(l => l.Sku.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var matches = await catalog.ResolveSkusAsync(context.CompanyId, channel, skus, ct);
        var unmapped = skus.Where(s => !matches.ContainsKey(s)).ToList();
        if (unmapped.Count > 0)
        {
            var list = string.Join(", ", unmapped.Take(5)) + (unmapped.Count > 5 ? $" and {unmapped.Count - 5} more" : "");
            throw new RecordRejectedException($"SKU {list} is not mapped to a product for {channel}. Map it in Inventory → Channel SKU mapping, then retry.");
        }

        var submission = new ChannelOrderSubmission(
            channel,
            order.ChannelOrderId,
            order.Lines.Select(l => new ChannelOrderLine(matches[l.Sku.Trim()].ProductId, l.Quantity, Math.Max(0, l.UnitPrice))).ToList(),
            order.OrderDate,
            order.BuyerName,
            order.ShipToState,
            order.Status,
            SellSettings.IsYes(context.Optional(SellSettings.ConfirmOrders), false));
        var result = await intake.SubmitAsync(context.CompanyId, submission, ct);
        return result.Outcome == "Created" ? "Sales order created" : "Already in Sales";
    }
}
