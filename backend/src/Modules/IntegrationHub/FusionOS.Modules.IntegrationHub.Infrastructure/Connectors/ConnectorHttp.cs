using System.Collections.Concurrent;
using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.Connectors;

/// <summary>Shared HTTP plumbing for connectors: status → SDK exceptions, JSON helpers, token cache.</summary>
internal static class ConnectorHttp
{
    /// <summary>Maps provider HTTP status codes to the SDK's error kinds (auth / config / transient).</summary>
    public static async Task EnsureOkAsync(HttpResponseMessage response, string provider, string authHint, CancellationToken ct)
    {
        if (response.IsSuccessStatusCode) return;
        var status = (int)response.StatusCode;
        if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
            throw new ConnectorAuthException($"{provider} rejected the credentials ({authHint}).");
        if (status == 429 || status >= 500)
        {
            var retryAfter = response.Headers.RetryAfter?.Delta
                ?? (response.Headers.TryGetValues("Retry-After", out var v) && double.TryParse(v.FirstOrDefault(), NumberStyles.Float, CultureInfo.InvariantCulture, out var s) ? TimeSpan.FromSeconds(s) : null);
            throw new ConnectorTransientException($"{provider} returned {status}.", retryAfter);
        }
        var body = await SafeBodyAsync(response, ct);
        if (response.StatusCode == HttpStatusCode.NotFound)
            throw new ConnectorConfigurationException($"{provider} returned 404 — check the store/endpoint address.{body}");
        throw new InvalidOperationException($"{provider} returned {status}.{body}");
    }

    /// <summary>A short, secret-free excerpt of an error body (provider error messages help users fix settings).</summary>
    private static async Task<string> SafeBodyAsync(HttpResponseMessage response, CancellationToken ct)
    {
        try
        {
            var text = await response.Content.ReadAsStringAsync(ct);
            if (string.IsNullOrWhiteSpace(text)) return "";
            using var doc = JsonDocument.Parse(text);
            var r = doc.RootElement;
            string? msg = r.ValueKind == JsonValueKind.Object
                ? (Str(r, "message") ?? Str(r, "error_description") ?? (r.TryGetProperty("errors", out var e) && e.ValueKind == JsonValueKind.Array && e.GetArrayLength() > 0 ? Str(e[0], "message") : null))
                : null;
            return msg is null ? "" : " " + (msg.Length > 200 ? msg[..200] : msg);
        }
        catch (JsonException)
        {
            return "";
        }
    }

    public static string? Str(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { Length: > 0 } s ? s.Trim() : null;

    public static decimal Num(JsonElement e, string name) =>
        e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(name, out var v) ? 0
        : v.ValueKind == JsonValueKind.Number ? v.GetDecimal()
        : v.ValueKind == JsonValueKind.String && decimal.TryParse(v.GetString(), NumberStyles.Number, CultureInfo.InvariantCulture, out var d) ? d
        : 0;

    public static DateTimeOffset? Date(string? iso, bool assumeUtc = false) =>
        DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, assumeUtc ? DateTimeStyles.AssumeUniversal : DateTimeStyles.RoundtripKind, out var d) ? d : null;

    /// <summary>
    /// In-memory OAuth access-token cache. Keyed by connection and a hash of the credentials,
    /// so changing a secret immediately stops using the old token. Tokens never touch the DB or logs.
    /// </summary>
    public static class TokenCache
    {
        private static readonly ConcurrentDictionary<string, (string Token, DateTimeOffset Expires)> Tokens = new();

        public static async Task<string> GetAsync(ConnectorContext context, string credentialsFingerprint, Func<Task<(string Token, int ExpiresInSeconds)>> fetch)
        {
            var key = $"{context.ConnectionId:N}:{Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(credentialsFingerprint)))[..16]}";
            if (Tokens.TryGetValue(key, out var hit) && hit.Expires > DateTimeOffset.UtcNow.AddMinutes(2)) return hit.Token;
            var (token, expiresIn) = await fetch();
            Tokens[key] = (token, DateTimeOffset.UtcNow.AddSeconds(Math.Max(60, expiresIn)));
            return token;
        }
    }

    /// <summary>Indian state/UT codes used by WooCommerce and others → names (as on GST place of supply).</summary>
    public static string? IndianState(string? code, string? country)
    {
        if (string.IsNullOrWhiteSpace(code)) return null;
        if (!string.IsNullOrEmpty(country) && !string.Equals(country, "IN", StringComparison.OrdinalIgnoreCase)) return code;
        return States.TryGetValue(code.Trim().ToUpperInvariant(), out var name) ? name : code;
    }

    private static readonly Dictionary<string, string> States = new()
    {
        ["AP"] = "Andhra Pradesh", ["AR"] = "Arunachal Pradesh", ["AS"] = "Assam", ["BR"] = "Bihar", ["CT"] = "Chhattisgarh", ["CG"] = "Chhattisgarh",
        ["GA"] = "Goa", ["GJ"] = "Gujarat", ["HR"] = "Haryana", ["HP"] = "Himachal Pradesh", ["JK"] = "Jammu and Kashmir", ["JH"] = "Jharkhand",
        ["KA"] = "Karnataka", ["KL"] = "Kerala", ["LA"] = "Ladakh", ["MP"] = "Madhya Pradesh", ["MH"] = "Maharashtra", ["MN"] = "Manipur",
        ["ML"] = "Meghalaya", ["MZ"] = "Mizoram", ["NL"] = "Nagaland", ["OR"] = "Odisha", ["OD"] = "Odisha", ["PB"] = "Punjab", ["RJ"] = "Rajasthan",
        ["SK"] = "Sikkim", ["TN"] = "Tamil Nadu", ["TS"] = "Telangana", ["TG"] = "Telangana", ["TR"] = "Tripura", ["UK"] = "Uttarakhand", ["UT"] = "Uttarakhand",
        ["UP"] = "Uttar Pradesh", ["WB"] = "West Bengal", ["AN"] = "Andaman and Nicobar Islands", ["CH"] = "Chandigarh",
        ["DN"] = "Dadra and Nagar Haveli and Daman and Diu", ["DD"] = "Dadra and Nagar Haveli and Daman and Diu", ["DH"] = "Dadra and Nagar Haveli and Daman and Diu",
        ["DL"] = "Delhi", ["LD"] = "Lakshadweep", ["PY"] = "Puducherry",
    };
}
