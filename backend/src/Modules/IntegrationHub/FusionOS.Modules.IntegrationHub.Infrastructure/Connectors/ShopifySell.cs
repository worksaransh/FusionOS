using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.Connectors;

/// <summary>
/// Shopify order → canonical order. Cancelled and voided/refunded orders are skipped;
/// unpaid ("pending") orders are booked because Indian stores take most orders as COD.
/// Unit price is the line price net of line-level discounts.
/// </summary>
public sealed class ShopifyOrderMapper : IOrderMapper
{
    public string ConnectorCode => Shopify.Code;
    public string Channel(ConnectorContext context) => "Shopify";

    public OrderMapResult Map(ConnectorContext context, StreamRecord record)
    {
        using var doc = JsonDocument.Parse(record.PayloadJson);
        var o = doc.RootElement;
        if (o.TryGetProperty("order", out var wrapped)) o = wrapped;
        if (!o.TryGetProperty("id", out var idEl)) return OrderMapResult.Skip("not an order payload");

        if (o.TryGetProperty("cancelled_at", out var ca) && ca.ValueKind == JsonValueKind.String) return OrderMapResult.Skip("cancelled on Shopify");
        var financial = Str(o, "financial_status");
        if (financial is "voided" or "refunded") return OrderMapResult.Skip($"payment {financial}");
        if (o.TryGetProperty("test", out var t) && t.ValueKind == JsonValueKind.True && !SellSettings.IsYes(context.Optional("book_test_orders"), false))
            return OrderMapResult.Skip("Shopify test order");

        var lines = new List<CanonicalOrderLine>();
        if (o.TryGetProperty("line_items", out var items))
            foreach (var li in items.EnumerateArray())
            {
                var qty = Num(li, "quantity");
                if (qty <= 0) continue;
                if (li.TryGetProperty("gift_card", out var gc) && gc.ValueKind == JsonValueKind.True) continue;
                var price = Num(li, "price");
                var discount = Num(li, "total_discount");
                lines.Add(new CanonicalOrderLine(Str(li, "sku") ?? "", qty, Math.Round(Math.Max(0, price - discount / qty), 2), Str(li, "title")));
            }
        if (lines.Count == 0) return OrderMapResult.Skip("no shippable lines");

        var ship = o.TryGetProperty("shipping_address", out var sa) && sa.ValueKind == JsonValueKind.Object ? sa : default;
        string? buyer = ship.ValueKind == JsonValueKind.Object ? Str(ship, "name") : null;
        if (buyer is null && o.TryGetProperty("customer", out var cu) && cu.ValueKind == JsonValueKind.Object)
            buyer = $"{Str(cu, "first_name")} {Str(cu, "last_name")}".Trim() is { Length: > 0 } n ? n : null;

        var id = Str(o, "name") ?? idEl.GetRawText(); // "#1001" is what sellers search for
        return OrderMapResult.Book(new CanonicalOrder(
            id,
            lines,
            DateTimeOffset.TryParse(Str(o, "created_at"), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var d) ? d : null,
            buyer,
            ship.ValueKind == JsonValueKind.Object ? Str(ship, "province") : null,
            string.Join(" / ", new[] { financial, Str(o, "fulfillment_status") }.Where(s => !string.IsNullOrEmpty(s)))));
    }

    internal static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { Length: > 0 } s ? s.Trim() : null;

    internal static decimal Num(JsonElement e, string name) =>
        !e.TryGetProperty(name, out var v) ? 0
        : v.ValueKind == JsonValueKind.Number ? v.GetDecimal()
        : v.ValueKind == JsonValueKind.String && decimal.TryParse(v.GetString(), NumberStyles.Number, CultureInfo.InvariantCulture, out var d) ? d
        : 0;
}

/// <summary>
/// Sets Shopify "available" stock for a SKU at one location through the GraphQL Admin
/// API (inventorySetQuantities). Variant and location ids are looked up once per run.
/// Scopes: read_products, read_inventory, write_inventory, read_locations.
/// </summary>
public sealed class ShopifyStockPublisher(HttpClient http) : IStockPublisher
{
    private string? _locationId;
    private readonly Dictionary<string, string?> _inventoryItems = new(StringComparer.OrdinalIgnoreCase);

    public string ConnectorCode => Shopify.Code;
    public string Channel(ConnectorContext context) => "Shopify";

    public async Task PublishAsync(ConnectorContext context, ChannelStockLevel level, CancellationToken ct)
    {
        var location = await LocationAsync(context, ct);
        var item = await InventoryItemAsync(context, level.ChannelSku, ct)
            ?? throw new InvalidOperationException($"No Shopify variant has SKU {level.ChannelSku}. Fix the SKU on Shopify or in Channel SKU mapping.");

        const string mutation = "mutation Set($input: InventorySetQuantitiesInput!) { inventorySetQuantities(input: $input) { userErrors { field message } } }";
        var data = await GraphQlAsync(context, mutation, new
        {
            input = new
            {
                name = "available",
                reason = "correction",
                referenceDocumentUri = "fusionos://stock-sync",
                ignoreCompareQuantity = true,
                quantities = new[] { new { inventoryItemId = item, locationId = location, quantity = (int)Math.Max(0, Math.Floor(level.Available)) } },
            },
        }, ct);
        var errors = data.GetProperty("inventorySetQuantities").GetProperty("userErrors");
        if (errors.GetArrayLength() > 0)
            throw new InvalidOperationException("Shopify refused the stock update: " + string.Join("; ", errors.EnumerateArray().Select(e => e.GetProperty("message").GetString())));
    }

    private async Task<string> LocationAsync(ConnectorContext context, CancellationToken ct)
    {
        if (_locationId is not null) return _locationId;
        var configured = context.Optional("location_id")?.Trim();
        if (!string.IsNullOrEmpty(configured))
            return _locationId = configured.StartsWith("gid://", StringComparison.Ordinal) ? configured : $"gid://shopify/Location/{configured}";

        var data = await GraphQlAsync(context, "{ locations(first: 1, query: \"active:true\") { nodes { id name } } }", null, ct);
        var nodes = data.GetProperty("locations").GetProperty("nodes");
        if (nodes.GetArrayLength() == 0) throw new ConnectorConfigurationException("Your Shopify store has no active location to hold stock.");
        return _locationId = nodes[0].GetProperty("id").GetString()!;
    }

    private async Task<string?> InventoryItemAsync(ConnectorContext context, string sku, CancellationToken ct)
    {
        if (_inventoryItems.TryGetValue(sku, out var cached)) return cached;
        var escaped = sku.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("'", "\\'");
        var data = await GraphQlAsync(context,
            "query Find($q: String!) { productVariants(first: 5, query: $q) { nodes { sku inventoryItem { id } } } }",
            new { q = $"sku:'{escaped}'" }, ct);
        var match = data.GetProperty("productVariants").GetProperty("nodes").EnumerateArray()
            .FirstOrDefault(n => string.Equals(n.GetProperty("sku").GetString(), sku, StringComparison.OrdinalIgnoreCase));
        var id = match.ValueKind == JsonValueKind.Object ? match.GetProperty("inventoryItem").GetProperty("id").GetString() : null;
        _inventoryItems[sku] = id;
        return id;
    }

    private async Task<JsonElement> GraphQlAsync(ConnectorContext context, string query, object? variables, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"https://{Shopify.ShopHost(context)}/admin/api/{Shopify.ApiVersion}/graphql.json")
        {
            Content = new StringContent(JsonSerializer.Serialize(new { query, variables }), Encoding.UTF8, "application/json"),
        };
        request.Headers.Add("X-Shopify-Access-Token", context.Require("access_token"));
        using var response = await http.SendAsync(request, ct);
        if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
            throw new ConnectorAuthException("Shopify rejected the access token (stock sync needs read_products, read_inventory, write_inventory and read_locations).");
        if ((int)response.StatusCode == 429 || (int)response.StatusCode >= 500)
            throw new ConnectorTransientException($"Shopify returned {(int)response.StatusCode}.", response.Headers.RetryAfter?.Delta ?? TimeSpan.FromSeconds(2));
        if (response.StatusCode == HttpStatusCode.NotFound) throw new ConnectorConfigurationException("Shop not found — check the shop domain.");
        response.EnsureSuccessStatusCode();

        var body = await response.Content.ReadAsStringAsync(ct);
        using var doc = JsonDocument.Parse(body);
        if (doc.RootElement.TryGetProperty("errors", out var errors) && errors.ValueKind == JsonValueKind.Array && errors.GetArrayLength() > 0)
        {
            var first = errors[0];
            var code = first.TryGetProperty("extensions", out var ext) && ext.TryGetProperty("code", out var c) ? c.GetString() : null;
            if (code == "THROTTLED") throw new ConnectorTransientException("Shopify is throttling requests.", TimeSpan.FromSeconds(2));
            if (code == "ACCESS_DENIED") throw new ConnectorAuthException("The Shopify token is missing a scope needed for stock sync (read_products, read_inventory, write_inventory, read_locations).");
            throw new InvalidOperationException("Shopify error: " + (first.TryGetProperty("message", out var m) ? m.GetString() : "unknown"));
        }
        return doc.RootElement.GetProperty("data").Clone();
    }
}
