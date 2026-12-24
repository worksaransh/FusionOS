using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;

namespace FusionOS.Modules.IntegrationHub.Infrastructure.Connectors;

/// <summary>
/// "Sandbox (test data)" connector: deterministic fake orders so the whole
/// library — settings vault, test connection, schedules, paging, cursors,
/// idempotency, failures, dead-letter retry and webhooks — can be exercised
/// without any external account.
///   api_key = "invalid"  → the provider rejects the key (auth error).
///   fail_every = N       → every Nth order is invalid and fails processing;
///                          clear it and retry the dead-lettered records to see them succeed.
/// Cursor = the last order sequence number. Two pages per run.
/// </summary>
internal static class Sandbox
{
    public const string Code = "fusionos-sandbox";

    public static void CheckKey(ConnectorContext context)
    {
        var key = context.Require("api_key");
        if (string.Equals(key, "invalid", StringComparison.OrdinalIgnoreCase))
            throw new ConnectorAuthException("The sandbox rejected the key (simulated 401). Enter any other value.");
    }

    public static string[] Skus(ConnectorContext context)
    {
        var list = (context.Optional("skus") ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        return list.Length > 0 ? list : ["DEMO-001", "DEMO-002", "DEMO-003"];
    }

    public static int FailEvery(ConnectorContext context) =>
        int.TryParse(context.Optional("fail_every"), out var n) && n > 1 ? n : 0;
}

public sealed class SandboxConnectionTester : IConnectionTester
{
    public string ConnectorCode => Sandbox.Code;

    public Task<ConnectionTestResult> TestAsync(ConnectorContext context, CancellationToken cancellationToken)
    {
        Sandbox.CheckKey(context);
        return Task.FromResult(new ConnectionTestResult(true, "Connected to the FusionOS sandbox."));
    }
}

public sealed class SandboxOrdersReader : IStreamReader
{
    private static readonly string[] Customers = ["Ravi Kumar", "Anita Sharma", "Mohit Verma", "Priya Nair", "Arjun Rao", "Neha Gupta"];
    private static readonly string[] States = ["Delhi", "Maharashtra", "Karnataka", "Haryana", "Tamil Nadu"];

    public string ConnectorCode => Sandbox.Code;
    public string Stream => "orders";

    public Task<StreamBatch> ReadAsync(ConnectorContext context, string? cursor, CancellationToken cancellationToken)
    {
        Sandbox.CheckKey(context);
        var perPage = int.TryParse(context.Optional("orders_per_page"), out var n) ? Math.Clamp(n, 1, 50) : 5;
        var failEvery = Sandbox.FailEvery(context);
        var last = long.TryParse(cursor, NumberStyles.Integer, CultureInfo.InvariantCulture, out var c) ? c : 0;
        var skus = Sandbox.Skus(context);

        var records = new List<StreamRecord>(perPage);
        for (var i = 1; i <= perPage; i++)
        {
            var seq = last + i;
            var invalid = failEvery > 0 && seq % failEvery == 0;
            var qty = (int)(seq % 4) + 1;
            var price = 49m + seq % 7 * 25;
            var order = new
            {
                id = $"SBX-{seq:D6}",
                created_at = DateTimeOffset.UtcNow.AddMinutes(-seq % 60).ToString("O"),
                customer = Customers[seq % Customers.Length],
                ship_state = States[seq % States.Length],
                lines = new[] { new { sku = skus[(int)(seq % skus.Length)], quantity = qty, unit_price = price } },
                total = invalid ? -1m : qty * price,
                invalid,
            };
            var json = JsonSerializer.Serialize(order);
            records.Add(new StreamRecord(order.id, json, $"{order.id} · {order.customer} · ₹{order.total:0.##}"));
        }

        var next = last + perPage;
        // Two pages per run: odd page numbers say "more follows".
        var hasMore = next / perPage % 2 == 1;
        return Task.FromResult(new StreamBatch(records, next.ToString(CultureInfo.InvariantCulture), hasMore));
    }
}

/// <summary>
/// Maps sample orders to canonical orders. While fail_every is set, invalid sample
/// orders fail (to exercise retries / dead-letter); clear it and retry to see them book.
/// </summary>
public sealed class SandboxOrderMapper : IOrderMapper
{
    public string ConnectorCode => Sandbox.Code;
    public bool CreatesSalesOrdersByDefault => false;
    public string Channel(ConnectorContext context) => context.Optional("channel")?.Trim() is { Length: > 0 } ch ? ch : "Custom";

    public OrderMapResult Map(ConnectorContext context, StreamRecord record)
    {
        using var doc = JsonDocument.Parse(record.PayloadJson);
        var root = doc.RootElement;
        var invalid = root.TryGetProperty("invalid", out var inv) && inv.GetBoolean();
        if (invalid && Sandbox.FailEvery(context) > 0)
            throw new InvalidOperationException("Order total is negative (simulated bad record).");

        var lines = new List<CanonicalOrderLine>();
        if (root.TryGetProperty("lines", out var ls))
            foreach (var l in ls.EnumerateArray())
                lines.Add(new CanonicalOrderLine(l.GetProperty("sku").GetString() ?? "", l.GetProperty("quantity").GetDecimal(), Math.Abs(l.GetProperty("unit_price").GetDecimal())));
        if (lines.Count == 0) return OrderMapResult.Skip("no lines (webhook test event)");

        return OrderMapResult.Book(new CanonicalOrder(
            root.GetProperty("id").GetString()!,
            lines,
            root.TryGetProperty("created_at", out var ca) && DateTimeOffset.TryParse(ca.GetString(), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var d) ? d : null,
            root.TryGetProperty("customer", out var cu) ? cu.GetString() : null,
            root.TryGetProperty("ship_state", out var stt) ? stt.GetString() : null,
            "paid"));
    }
}

/// <summary>Sandbox webhooks: X-Sandbox-Signature = hex(HMAC-SHA256(webhook_secret, body)), topic in X-Sandbox-Topic.</summary>
public sealed class SandboxWebhookVerifier : IWebhookVerifier
{
    public string ConnectorCode => Sandbox.Code;

    public string? Verify(ConnectorContext context, IReadOnlyDictionary<string, string> headers, string rawBody)
    {
        var secret = context.Optional("webhook_secret");
        if (secret is null || !headers.TryGetValue("X-Sandbox-Signature", out var signature)) return null;
        var expected = Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(rawBody)));
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(expected.ToLowerInvariant()), Encoding.ASCII.GetBytes(signature.Trim().ToLowerInvariant())))
            return null;
        return headers.TryGetValue("X-Sandbox-Topic", out var topic) && !string.IsNullOrWhiteSpace(topic) ? topic : "event";
    }

    public string? EventId(IReadOnlyDictionary<string, string> headers, string rawBody) =>
        headers.TryGetValue("X-Sandbox-Event-Id", out var id) ? id : null;
}
