using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;
using static FusionOS.Modules.IntegrationHub.Infrastructure.Connectors.ConnectorHttp;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.Connectors;

/// <summary>
/// WooCommerce REST API v3 (https://woocommerce.github.io/woocommerce-rest-api-docs/).
/// Auth: consumer key/secret as HTTP Basic over HTTPS. Orders are read by
/// modified_after (GMT) with page numbers (X-WP-TotalPages); webhooks are verified with
/// X-WC-Webhook-Signature = base64(HMAC-SHA256(secret, body)).
/// </summary>
internal static class Woo
{
    public const string Code = "woocommerce";
    public const string Channel = "WooCommerce";

    public static Uri BaseUri(ConnectorContext context)
    {
        var raw = context.Require("store_url").Trim().TrimEnd('/');
        if (!raw.Contains("://")) raw = "https://" + raw;
        if (!Uri.TryCreate(raw, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps)
            throw new ConnectorConfigurationException("Store URL must be an https:// address (WooCommerce only accepts keys over HTTPS).");
        return new Uri(uri.GetLeftPart(UriPartial.Path).TrimEnd('/') + "/wp-json/wc/v3/");
    }

    public static async Task<HttpResponseMessage> SendAsync(HttpClient http, ConnectorContext context, HttpMethod method, string path, object? body, CancellationToken ct)
    {
        var request = new HttpRequestMessage(method, new Uri(BaseUri(context), path));
        var basic = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{context.Require("consumer_key").Trim()}:{context.Require("consumer_secret").Trim()}"));
        request.Headers.Authorization = new AuthenticationHeaderValue("Basic", basic);
        if (body is not null) request.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        var response = await http.SendAsync(request, ct);
        try
        {
            await EnsureOkAsync(response, "WooCommerce", "check the consumer key/secret and that the key has Read/Write permission", ct);
        }
        catch
        {
            response.Dispose();
            throw;
        }
        return response;
    }
}

public sealed class WooCommerceConnectionTester(HttpClient http) : IConnectionTester
{
    public string ConnectorCode => Woo.Code;

    public async Task<ConnectionTestResult> TestAsync(ConnectorContext context, CancellationToken cancellationToken)
    {
        using var response = await Woo.SendAsync(http, context, HttpMethod.Get, "orders?per_page=1", null, cancellationToken);
        var total = response.Headers.TryGetValues("X-WP-Total", out var t) ? t.FirstOrDefault() : null;
        return new ConnectionTestResult(true, $"Connected to WooCommerce at {Woo.BaseUri(context).Host}{(total is null ? "" : $" ({total} orders)")}.");
    }
}

/// <summary>Cursor: "since:{ISO GMT}" between runs; "page:{n}|{since}" while paging. First run looks back 30 days.</summary>
public sealed class WooCommerceOrdersReader(HttpClient http) : IStreamReader
{
    public string ConnectorCode => Woo.Code;
    public string Stream => SellSettings.OrdersStream;

    public async Task<StreamBatch> ReadAsync(ConnectorContext context, string? cursor, CancellationToken cancellationToken)
    {
        var page = 1;
        string since;
        if (cursor is not null && cursor.StartsWith("page:", StringComparison.Ordinal))
        {
            var parts = cursor[5..].Split('|', 2);
            page = int.TryParse(parts[0], out var p) ? p : 1;
            since = parts.Length > 1 ? parts[1] : Default();
        }
        else since = cursor is not null && cursor.StartsWith("since:", StringComparison.Ordinal) ? cursor[6..] : Default();

        var path = $"orders?per_page=50&page={page}&orderby=modified&order=asc&dates_are_gmt=true&modified_after={Uri.EscapeDataString(since)}";
        using var response = await Woo.SendAsync(http, context, HttpMethod.Get, path, null, cancellationToken);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));

        var records = new List<StreamRecord>();
        var maxModified = since;
        foreach (var o in doc.RootElement.EnumerateArray())
        {
            var id = o.GetProperty("id").GetRawText();
            if (Str(o, "date_modified_gmt") is { } m && string.CompareOrdinal(m, maxModified) > 0) maxModified = m;
            records.Add(new StreamRecord(id, o.GetRawText(), $"#{Str(o, "number") ?? id} · {Str(o, "status")} · {Str(o, "total")} {Str(o, "currency")}"));
        }

        var totalPages = response.Headers.TryGetValues("X-WP-TotalPages", out var tp) && int.TryParse(tp.FirstOrDefault(), out var n) ? n : page;
        return page < totalPages
            ? new StreamBatch(records, $"page:{page + 1}|{since}", HasMore: true)
            : new StreamBatch(records, $"since:{maxModified}", HasMore: false);
    }

    private static string Default() => DateTime.UtcNow.AddDays(-30).ToString("yyyy-MM-ddTHH:mm:ss");
}

/// <summary>Books processing / on-hold / completed orders; skips pending payment, cancelled, refunded, failed and drafts.</summary>
public sealed class WooCommerceOrderMapper : IOrderMapper
{
    private static readonly HashSet<string> Bookable = new(StringComparer.OrdinalIgnoreCase) { "processing", "on-hold", "completed" };

    public string ConnectorCode => Woo.Code;
    public string Channel(ConnectorContext context) => Woo.Channel;

    public OrderMapResult Map(ConnectorContext context, StreamRecord record)
    {
        using var doc = JsonDocument.Parse(record.PayloadJson);
        var o = doc.RootElement;
        if (o.ValueKind != JsonValueKind.Object || !o.TryGetProperty("id", out var idEl) || !o.TryGetProperty("line_items", out var items))
            return OrderMapResult.Skip("not an order payload (e.g. webhook ping)");
        var status = Str(o, "status") ?? "";
        if (!Bookable.Contains(status)) return OrderMapResult.Skip($"status {status} (books once processing)");

        var lines = new List<CanonicalOrderLine>();
        foreach (var li in items.EnumerateArray())
        {
            var qty = Num(li, "quantity");
            if (qty <= 0) continue;
            var total = Num(li, "total") + Num(li, "total_tax"); // after coupons, incl. GST like the marketplace reports
            lines.Add(new CanonicalOrderLine(Str(li, "sku") ?? "", qty, Math.Round(Math.Max(0, total / qty), 2), Str(li, "name")));
        }
        if (lines.Count == 0) return OrderMapResult.Skip("no item lines");

        var ship = o.TryGetProperty("shipping", out var s) ? s : default;
        var bill = o.TryGetProperty("billing", out var b) ? b : default;
        var addr = Str(ship, "state") is not null ? ship : bill;
        var buyer = $"{Str(addr, "first_name")} {Str(addr, "last_name")}".Trim();
        return OrderMapResult.Book(new CanonicalOrder(
            Str(o, "number") ?? idEl.GetRawText(),
            lines,
            Date(Str(o, "date_created_gmt"), assumeUtc: true),
            buyer.Length > 0 ? buyer : null,
            IndianState(Str(addr, "state"), Str(addr, "country")),
            status));
    }
}

/// <summary>Sets stock_quantity (and manage_stock) on the product or variation with the SKU.</summary>
public sealed class WooCommerceStockPublisher(HttpClient http) : IStockPublisher
{
    private readonly Dictionary<string, string?> _paths = new(StringComparer.OrdinalIgnoreCase);

    public string ConnectorCode => Woo.Code;
    public string Channel(ConnectorContext context) => Woo.Channel;

    public async Task PublishAsync(ConnectorContext context, ChannelStockLevel level, CancellationToken ct)
    {
        var path = await PathAsync(context, level.ChannelSku, ct)
            ?? throw new InvalidOperationException($"No WooCommerce product or variation has SKU {level.ChannelSku}. Fix the SKU in WooCommerce or in Channel SKU mapping.");
        using var _ = await Woo.SendAsync(http, context, HttpMethod.Put, path,
            new { manage_stock = true, stock_quantity = (int)Math.Max(0, Math.Floor(level.Available)) }, ct);
    }

    private async Task<string?> PathAsync(ConnectorContext context, string sku, CancellationToken ct)
    {
        if (_paths.TryGetValue(sku, out var cached)) return cached;
        using var response = await Woo.SendAsync(http, context, HttpMethod.Get, $"products?sku={Uri.EscapeDataString(sku)}&per_page=5", null, ct);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        string? path = null;
        foreach (var p in doc.RootElement.EnumerateArray())
        {
            if (!string.Equals(Str(p, "sku"), sku, StringComparison.OrdinalIgnoreCase)) continue;
            var id = p.GetProperty("id").GetRawText();
            var parent = p.TryGetProperty("parent_id", out var pid) && pid.ValueKind == JsonValueKind.Number ? pid.GetInt64() : 0;
            path = Str(p, "type") == "variation" && parent > 0 ? $"products/{parent}/variations/{id}" : $"products/{id}";
            break;
        }
        _paths[sku] = path;
        return path;
    }
}

public sealed class WooCommerceWebhookVerifier : IWebhookVerifier
{
    public string ConnectorCode => Woo.Code;

    public string? Verify(ConnectorContext context, IReadOnlyDictionary<string, string> headers, string rawBody)
    {
        var secret = context.Optional("webhook_secret");
        if (secret is null || !headers.TryGetValue("X-WC-Webhook-Signature", out var signature)) return null;
        var expected = Convert.ToBase64String(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(rawBody)));
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(expected), Encoding.ASCII.GetBytes(signature.Trim()))) return null;
        return headers.TryGetValue("X-WC-Webhook-Topic", out var topic) && !string.IsNullOrWhiteSpace(topic) ? topic : "event";
    }

    public string? EventId(IReadOnlyDictionary<string, string> headers, string rawBody) =>
        headers.TryGetValue("X-WC-Webhook-Delivery-ID", out var id) ? id : null;
}
