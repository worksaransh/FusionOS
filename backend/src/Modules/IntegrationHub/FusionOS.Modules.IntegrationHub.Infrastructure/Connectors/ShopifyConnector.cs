using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.Connectors;

/// <summary>
/// Shopify on the connector SDK (pilot). Settings come from the encrypted
/// vault: shop_domain, access_token (Admin API token, scope read_orders) and
/// optional webhook_secret. Reads orders by updated_at with cursor-based
/// pagination (Link header page_info); webhooks are verified with
/// X-Shopify-Hmac-Sha256 = base64(HMAC-SHA256(secret, body)).
/// API: https://shopify.dev/docs/api/admin-rest/latest/resources/order
/// </summary>
internal static partial class Shopify
{
    public const string Code = "shopify";
    public const string ApiVersion = "2024-10";

    public static string ShopHost(ConnectorContext context)
    {
        var raw = context.Require("shop_domain").Trim().ToLowerInvariant();
        raw = raw.Replace("https://", "").Replace("http://", "").TrimEnd('/');
        if (!raw.Contains('.')) raw += ".myshopify.com";
        if (!ShopRegex().IsMatch(raw))
            throw new ConnectorConfigurationException("Shop domain must look like your-store.myshopify.com.");
        return raw;
    }

    public static async Task<HttpResponseMessage> SendAsync(HttpClient http, ConnectorContext context, string pathAndQuery, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, $"https://{ShopHost(context)}/admin/api/{ApiVersion}/{pathAndQuery}");
        request.Headers.Add("X-Shopify-Access-Token", context.Require("access_token"));
        var response = await http.SendAsync(request, ct);
        if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
            throw new ConnectorAuthException("Shopify rejected the access token (check the token and its read_orders scope).");
        if (response.StatusCode == HttpStatusCode.NotFound)
            throw new ConnectorConfigurationException("Shop not found — check the shop domain.");
        if ((int)response.StatusCode == 429 || (int)response.StatusCode >= 500)
        {
            var retryAfter = response.Headers.RetryAfter?.Delta ??
                (double.TryParse(response.Headers.TryGetValues("Retry-After", out var v) ? v.FirstOrDefault() : null, NumberStyles.Float, CultureInfo.InvariantCulture, out var s) ? TimeSpan.FromSeconds(s) : null);
            throw new ConnectorTransientException($"Shopify returned {(int)response.StatusCode}.", retryAfter);
        }
        response.EnsureSuccessStatusCode();
        return response;
    }

    [GeneratedRegex(@"^[a-z0-9][a-z0-9-]*\.myshopify\.com$")]
    private static partial Regex ShopRegex();

    [GeneratedRegex(@"<([^>]+)>;\s*rel=""next""")]
    public static partial Regex NextLinkRegex();
}

public sealed class ShopifyConnectionTester(HttpClient http) : IConnectionTester
{
    public string ConnectorCode => Shopify.Code;

    public async Task<ConnectionTestResult> TestAsync(ConnectorContext context, CancellationToken cancellationToken)
    {
        using var response = await Shopify.SendAsync(http, context, "shop.json", cancellationToken);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
        var name = doc.RootElement.GetProperty("shop").TryGetProperty("name", out var n) ? n.GetString() : Shopify.ShopHost(context);
        return new ConnectionTestResult(true, $"Connected to Shopify store \"{name}\".");
    }
}

/// <summary>
/// Cursor: "since:{ISO updated_at}" between runs, or "page:{page_info}|{since}" while paging.
/// First run looks back 30 days.
/// </summary>
public sealed class ShopifyOrdersReader(HttpClient http) : IStreamReader
{
    public string ConnectorCode => Shopify.Code;
    public string Stream => "orders";

    public async Task<StreamBatch> ReadAsync(ConnectorContext context, string? cursor, CancellationToken cancellationToken)
    {
        string since;
        string path;
        if (cursor is not null && cursor.StartsWith("page:", StringComparison.Ordinal))
        {
            var parts = cursor[5..].Split('|', 2);
            since = parts.Length > 1 ? parts[1] : DateTimeOffset.UtcNow.AddDays(-30).ToString("O");
            path = $"orders.json?limit=250&page_info={Uri.EscapeDataString(parts[0])}";
        }
        else
        {
            since = cursor is not null && cursor.StartsWith("since:", StringComparison.Ordinal) ? cursor[6..] : DateTimeOffset.UtcNow.AddDays(-30).ToString("O");
            path = $"orders.json?status=any&limit=250&order=updated_at+asc&updated_at_min={Uri.EscapeDataString(since)}";
        }

        using var response = await Shopify.SendAsync(http, context, path, cancellationToken);
        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        using var doc = JsonDocument.Parse(body);

        var records = new List<StreamRecord>();
        var maxUpdated = since;
        foreach (var order in doc.RootElement.GetProperty("orders").EnumerateArray())
        {
            var id = order.GetProperty("id").GetRawText();
            var name = order.TryGetProperty("name", out var nm) ? nm.GetString() : id;
            var total = order.TryGetProperty("total_price", out var tp) ? tp.GetString() : null;
            var currency = order.TryGetProperty("currency", out var cur) ? cur.GetString() : null;
            if (order.TryGetProperty("updated_at", out var up) && up.GetString() is { } u && string.CompareOrdinal(Normalize(u), Normalize(maxUpdated)) > 0)
                maxUpdated = u;
            records.Add(new StreamRecord(id, order.GetRawText(), $"{name} · {total} {currency}".Trim()));
        }

        var link = response.Headers.TryGetValues("Link", out var links) ? string.Join(",", links) : null;
        var next = link is null ? null : Shopify.NextLinkRegex().Match(link) is { Success: true } m ? PageInfo(m.Groups[1].Value) : null;
        return next is not null
            ? new StreamBatch(records, $"page:{next}|{since}", HasMore: true)
            : new StreamBatch(records, $"since:{maxUpdated}", HasMore: false);
    }

    private static string? PageInfo(string url)
    {
        var q = new Uri(url).Query.TrimStart('?').Split('&').Select(p => p.Split('=', 2)).FirstOrDefault(p => p[0] == "page_info");
        return q is { Length: 2 } ? Uri.UnescapeDataString(q[1]) : null;
    }

    private static string Normalize(string iso) =>
        DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var d) ? d.UtcDateTime.ToString("O") : iso;
}

public sealed class ShopifyWebhookVerifier : IWebhookVerifier
{
    public string ConnectorCode => Shopify.Code;

    public string? Verify(ConnectorContext context, IReadOnlyDictionary<string, string> headers, string rawBody)
    {
        var secret = context.Optional("webhook_secret");
        if (secret is null || !headers.TryGetValue("X-Shopify-Hmac-Sha256", out var signature)) return null;
        var expected = Convert.ToBase64String(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(rawBody)));
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(expected), Encoding.ASCII.GetBytes(signature.Trim()))) return null;
        return headers.TryGetValue("X-Shopify-Topic", out var topic) && !string.IsNullOrWhiteSpace(topic) ? topic : "event";
    }

    public string? EventId(IReadOnlyDictionary<string, string> headers, string rawBody) =>
        headers.TryGetValue("X-Shopify-Webhook-Id", out var id) ? id : null;
}
