using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;
using static FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.ConnectorHttp;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.Connectors;

// =====================================================================================
// Amazon Selling Partner API (Orders v0) — https://developer-docs.amazon.com/sp-api/
// Login with Amazon (LWA) refresh token → access token (x-amz-access-token). Amazon.in is
// served from the EU endpoint. Each record = order + its items (one extra call per
// bookable order), so the mapper needs no network access.
// =====================================================================================

internal static class Amazon
{
    public const string Code = "amazon-sp-api";
    public const string Channel = "Amazon";
    public const string IndiaMarketplace = "A21TJRUUN4KGV";
    public const string TokenUrl = "https://api.amazon.com/auth/o2/token";

    public static string Host(ConnectorContext context) =>
        string.Equals(context.Optional("environment")?.Trim(), "sandbox", StringComparison.OrdinalIgnoreCase)
            ? "https://sandbox.sellingpartnerapi-eu.amazon.com"
            : "https://sellingpartnerapi-eu.amazon.com";

    public static string Marketplace(ConnectorContext context) => context.Optional("marketplace_id")?.Trim() is { Length: > 0 } m ? m : IndiaMarketplace;

    public static Task<string> TokenAsync(HttpClient http, ConnectorContext context, CancellationToken ct)
    {
        var clientId = context.Require("client_id").Trim();
        var secret = context.Require("client_secret").Trim();
        var refresh = context.Require("refresh_token").Trim();
        return TokenCache.GetAsync(context, $"{clientId}|{secret}|{refresh}", async () =>
        {
            using var form = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "refresh_token",
                ["refresh_token"] = refresh,
                ["client_id"] = clientId,
                ["client_secret"] = secret,
            });
            using var response = await http.PostAsync(TokenUrl, form, ct);
            if ((int)response.StatusCode is 400 or 401)
                throw new ConnectorAuthException("Amazon (Login with Amazon) rejected the client ID, secret or refresh token. Re-authorise the app in Seller Central.");
            await EnsureOkAsync(response, "Login with Amazon", "client ID / secret / refresh token", ct);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            return (doc.RootElement.GetProperty("access_token").GetString()!, doc.RootElement.TryGetProperty("expires_in", out var e) ? e.GetInt32() : 3600);
        });
    }

    public static async Task<JsonDocument> GetAsync(HttpClient http, ConnectorContext context, string pathAndQuery, CancellationToken ct)
    {
        var token = await TokenAsync(http, context, ct);
        using var request = new HttpRequestMessage(HttpMethod.Get, Host(context) + pathAndQuery);
        request.Headers.Add("x-amz-access-token", token);
        request.Headers.UserAgent.ParseAdd("FusionOS/1.0 (Language=.NET)");
        using var response = await http.SendAsync(request, ct);
        await EnsureOkAsync(response, "Amazon SP-API", "the app may lack the Orders role or the authorisation was revoked", ct);
        return JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
    }
}

public sealed class AmazonConnectionTester(HttpClient http) : IConnectionTester
{
    public string ConnectorCode => Amazon.Code;

    public async Task<ConnectionTestResult> TestAsync(ConnectorContext context, CancellationToken cancellationToken)
    {
        using var doc = await Amazon.GetAsync(http, context, "/sellers/v1/marketplaceParticipations", cancellationToken);
        var marketplace = Amazon.Marketplace(context);
        var participations = doc.RootElement.TryGetProperty("payload", out var p) && p.ValueKind == JsonValueKind.Array ? p.EnumerateArray().ToList() : [];
        var match = participations.FirstOrDefault(x => x.TryGetProperty("marketplace", out var m) && Str(m, "id") == marketplace);
        if (participations.Count > 0 && match.ValueKind != JsonValueKind.Object)
            return new ConnectionTestResult(false, $"Connected, but this seller account does not sell on marketplace {marketplace}.");
        var name = match.ValueKind == JsonValueKind.Object && match.TryGetProperty("marketplace", out var mk) ? Str(mk, "name") : null;
        return new ConnectionTestResult(true, $"Connected to Amazon Seller Central{(name is null ? "" : $" ({name})")}.");
    }
}

/// <summary>Cursor: "since:{ISO}" (LastUpdatedAfter) between runs; "next:{NextToken}|{since}" while paging. First run looks back 7 days.</summary>
public sealed class AmazonOrdersReader(HttpClient http) : IStreamReader
{
    private static readonly HashSet<string> NeedsItems = new(StringComparer.OrdinalIgnoreCase) { "Unshipped", "PartiallyShipped", "Shipped", "InvoiceUnconfirmed" };

    public string ConnectorCode => Amazon.Code;
    public string Stream => SellSettings.OrdersStream;

    public async Task<StreamBatch> ReadAsync(ConnectorContext context, string? cursor, CancellationToken cancellationToken)
    {
        var marketplace = Uri.EscapeDataString(Amazon.Marketplace(context));
        string since;
        string path;
        if (cursor is not null && cursor.StartsWith("next:", StringComparison.Ordinal))
        {
            var parts = cursor[5..].Split('|', 2);
            since = parts.Length > 1 ? parts[1] : Default();
            path = $"/orders/v0/orders?MarketplaceIds={marketplace}&NextToken={Uri.EscapeDataString(parts[0])}";
        }
        else
        {
            since = cursor is not null && cursor.StartsWith("since:", StringComparison.Ordinal) ? cursor[6..] : Default();
            path = $"/orders/v0/orders?MarketplaceIds={marketplace}&MaxResultsPerPage=50&LastUpdatedAfter={Uri.EscapeDataString(since)}";
        }

        using var doc = await Amazon.GetAsync(http, context, path, cancellationToken);
        var payload = doc.RootElement.GetProperty("payload");
        var records = new List<StreamRecord>();
        var maxUpdated = since;
        if (payload.TryGetProperty("Orders", out var orders))
            foreach (var order in orders.EnumerateArray())
            {
                var id = Str(order, "AmazonOrderId")!;
                var status = Str(order, "OrderStatus") ?? "";
                if (Str(order, "LastUpdateDate") is { } u && string.CompareOrdinal(u, maxUpdated) > 0) maxUpdated = u;
                var items = NeedsItems.Contains(status) ? await ItemsAsync(context, id, cancellationToken) : "[]";
                var json = $"{{\"order\":{order.GetRawText()},\"items\":{items}}}";
                records.Add(new StreamRecord(id, json, $"{id} · {status}"));
            }

        var next = Str(payload, "NextToken");
        return next is not null
            ? new StreamBatch(records, $"next:{next}|{since}", HasMore: true)
            : new StreamBatch(records, $"since:{maxUpdated}", HasMore: false);
    }

    private async Task<string> ItemsAsync(ConnectorContext context, string orderId, CancellationToken ct)
    {
        var all = new List<string>();
        string? next = null;
        do
        {
            var path = $"/orders/v0/orders/{Uri.EscapeDataString(orderId)}/orderItems" + (next is null ? "" : $"?NextToken={Uri.EscapeDataString(next)}");
            using var doc = await Amazon.GetAsync(http, context, path, ct);
            var payload = doc.RootElement.GetProperty("payload");
            all.AddRange(payload.GetProperty("OrderItems").EnumerateArray().Select(i => i.GetRawText()));
            next = Str(payload, "NextToken");
        } while (next is not null && all.Count < 500);
        return "[" + string.Join(",", all) + "]";
    }

    private static string Default() => DateTimeOffset.UtcNow.AddDays(-7).ToString("yyyy-MM-ddTHH:mm:ssZ");
}

/// <summary>Books Unshipped/Shipped orders; Pending (payment not confirmed), Canceled and Unfulfillable are skipped.</summary>
public sealed class AmazonOrderMapper : IOrderMapper
{
    public string ConnectorCode => Amazon.Code;
    public string Channel(ConnectorContext context) => Amazon.Channel;

    public OrderMapResult Map(ConnectorContext context, StreamRecord record)
    {
        using var doc = JsonDocument.Parse(record.PayloadJson);
        var root = doc.RootElement;
        if (!root.TryGetProperty("order", out var order)) return OrderMapResult.Skip("not an order payload");
        var status = Str(order, "OrderStatus") ?? "";
        switch (status)
        {
            case "Pending" or "PendingAvailability": return OrderMapResult.Skip("payment pending on Amazon — books when Unshipped");
            case "Canceled": return OrderMapResult.Skip("cancelled on Amazon");
            case "Unfulfillable": return OrderMapResult.Skip("unfulfillable");
        }

        var lines = new List<CanonicalOrderLine>();
        if (root.TryGetProperty("items", out var items))
            foreach (var i in items.EnumerateArray())
            {
                var qty = Num(i, "QuantityOrdered");
                if (qty <= 0) continue;
                var gross = i.TryGetProperty("ItemPrice", out var ip) ? Num(ip, "Amount") : 0;
                var promo = i.TryGetProperty("PromotionDiscount", out var pd) ? Num(pd, "Amount") : 0;
                lines.Add(new CanonicalOrderLine(Str(i, "SellerSKU") ?? "", qty, Math.Round(Math.Max(0, (gross - promo) / qty), 2), Str(i, "Title")));
            }
        if (lines.Count == 0) throw new InvalidOperationException($"Amazon order {Str(order, "AmazonOrderId")} came without items — retry to fetch them again.");

        var ship = order.TryGetProperty("ShippingAddress", out var sa) ? sa : default;
        var fba = Str(order, "FulfillmentChannel") == "AFN";
        return OrderMapResult.Book(new CanonicalOrder(
            Str(order, "AmazonOrderId")!,
            lines,
            Date(Str(order, "PurchaseDate")),
            ship.ValueKind == JsonValueKind.Object ? Str(ship, "Name") : null,
            ship.ValueKind == JsonValueKind.Object ? Str(ship, "StateOrRegion") : null,
            fba ? $"{status} (FBA)" : status));
    }
}

// =====================================================================================
// Flipkart Marketplace Seller API v3 — https://seller.flipkart.com/api-docs/FMSAPI.html
// Client-credentials token (Basic app id/secret). Orders are read as pre-dispatch
// shipments; each shipment becomes one sales order "OD…/shipmentId" so split shipments
// of the same order never lose lines.
// =====================================================================================

internal static class Flipkart
{
    public const string Code = "flipkart";
    public const string Channel = "Flipkart";

    public static string Host(ConnectorContext context) =>
        string.Equals(context.Optional("environment")?.Trim(), "sandbox", StringComparison.OrdinalIgnoreCase)
            ? "https://sandbox-api.flipkart.net"
            : "https://api.flipkart.net";

    public static Task<string> TokenAsync(HttpClient http, ConnectorContext context, CancellationToken ct)
    {
        var appId = context.Require("app_id").Trim();
        var secret = context.Require("app_secret").Trim();
        return TokenCache.GetAsync(context, $"{Host(context)}|{appId}|{secret}", async () =>
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, $"{Host(context)}/oauth-service/oauth/token?grant_type=client_credentials&scope=Seller_Api");
            request.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{appId}:{secret}")));
            using var response = await http.SendAsync(request, ct);
            if ((int)response.StatusCode is 400 or 401)
                throw new ConnectorAuthException("Flipkart rejected the application ID or secret.");
            await EnsureOkAsync(response, "Flipkart", "application ID / secret", ct);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            return (doc.RootElement.GetProperty("access_token").GetString()!, doc.RootElement.TryGetProperty("expires_in", out var e) ? e.GetInt32() : 3600);
        });
    }

    public static async Task<JsonDocument> SendAsync(HttpClient http, ConnectorContext context, HttpMethod method, string pathAndQuery, object? body, CancellationToken ct)
    {
        var token = await TokenAsync(http, context, ct);
        using var request = new HttpRequestMessage(method, Host(context) + pathAndQuery);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body is not null) request.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        using var response = await http.SendAsync(request, ct);
        await EnsureOkAsync(response, "Flipkart", "the application may not have Seller API access", ct);
        return JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
    }

    public static object Filter(int days, int pageSize) => new
    {
        filter = new
        {
            type = "preDispatch",
            states = new[] { "APPROVED", "PACKING_IN_PROGRESS", "PACKED", "FORM_FAILED", "READY_TO_DISPATCH" },
            orderDate = new
            {
                from = DateTimeOffset.UtcNow.AddDays(-days).ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'"),
                to = DateTimeOffset.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'"),
            },
        },
        pagination = new { pageSize },
    };
}

public sealed class FlipkartConnectionTester(HttpClient http) : IConnectionTester
{
    public string ConnectorCode => Flipkart.Code;

    public async Task<ConnectionTestResult> TestAsync(ConnectorContext context, CancellationToken cancellationToken)
    {
        using var doc = await Flipkart.SendAsync(http, context, HttpMethod.Post, "/sellers/v3/shipments/filter", Flipkart.Filter(7, 1), cancellationToken);
        var count = doc.RootElement.TryGetProperty("shipments", out var s) ? s.GetArrayLength() : 0;
        return new ConnectionTestResult(true, $"Connected to Flipkart Seller API{(count > 0 ? " — orders waiting for dispatch found" : "")}.");
    }
}

/// <summary>
/// Reads shipments awaiting dispatch from the last 7 days (re-read every run; unchanged
/// ones are skipped by content hash). Cursor: "next:{nextPageUrl}" while paging, "window" otherwise.
/// </summary>
public sealed class FlipkartOrdersReader(HttpClient http) : IStreamReader
{
    public string ConnectorCode => Flipkart.Code;
    public string Stream => SellSettings.OrdersStream;

    public async Task<StreamBatch> ReadAsync(ConnectorContext context, string? cursor, CancellationToken cancellationToken)
    {
        using var doc = cursor is not null && cursor.StartsWith("next:", StringComparison.Ordinal) && cursor[5..].StartsWith('/')
            ? await Flipkart.SendAsync(http, context, HttpMethod.Get, cursor[5..], null, cancellationToken)
            : await Flipkart.SendAsync(http, context, HttpMethod.Post, "/sellers/v3/shipments/filter", Flipkart.Filter(7, 20), cancellationToken);

        var records = new List<StreamRecord>();
        if (doc.RootElement.TryGetProperty("shipments", out var shipments))
            foreach (var s in shipments.EnumerateArray())
            {
                var id = Str(s, "shipmentId") ?? Guid.NewGuid().ToString("N");
                var order = s.TryGetProperty("orderItems", out var oi) && oi.GetArrayLength() > 0 ? Str(oi[0], "orderId") : null;
                records.Add(new StreamRecord(id, s.GetRawText(), $"{order ?? id} · shipment {id}"));
            }

        var hasMore = doc.RootElement.TryGetProperty("hasMore", out var hm) && hm.ValueKind == JsonValueKind.True;
        var next = Str(doc.RootElement, "nextPageUrl");
        return hasMore && next is not null
            ? new StreamBatch(records, $"next:{next}", HasMore: true)
            : new StreamBatch(records, "window", HasMore: false);
    }
}

public sealed class FlipkartOrderMapper : IOrderMapper
{
    public string ConnectorCode => Flipkart.Code;
    public string Channel(ConnectorContext context) => Flipkart.Channel;

    public OrderMapResult Map(ConnectorContext context, StreamRecord record)
    {
        using var doc = JsonDocument.Parse(record.PayloadJson);
        var s = doc.RootElement;
        if (!s.TryGetProperty("orderItems", out var items) || items.GetArrayLength() == 0) return OrderMapResult.Skip("shipment without items");

        var lines = new List<CanonicalOrderLine>();
        string? orderId = null, status = null;
        DateTimeOffset? date = null;
        foreach (var i in items.EnumerateArray())
        {
            if (Str(i, "status") is "CANCELLED" or "RETURNED") continue;
            orderId ??= Str(i, "orderId");
            status ??= Str(i, "status");
            date ??= Date(Str(i, "orderDate"));
            var qty = Num(i, "quantity");
            if (qty <= 0) continue;
            var price = i.TryGetProperty("priceComponents", out var pc) ? (Num(pc, "sellingPrice") is var sp and > 0 ? sp : Num(pc, "totalPrice")) : 0;
            lines.Add(new CanonicalOrderLine(Str(i, "sku") ?? "", qty, Math.Round(Math.Max(0, price / qty), 2), Str(i, "title")));
        }
        if (lines.Count == 0) return OrderMapResult.Skip("all items cancelled");

        var shipmentId = Str(s, "shipmentId");
        var channelOrderId = orderId is null ? shipmentId! : shipmentId is null ? orderId : $"{orderId}/{shipmentId}";
        return OrderMapResult.Book(new CanonicalOrder(channelOrderId, lines, date, null, null, status));
    }
}
