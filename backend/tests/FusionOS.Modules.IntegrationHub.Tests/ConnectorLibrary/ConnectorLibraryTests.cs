using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;
using FusionOS.Modules.IntegrationHub.Domain.ConnectorRuntime;
using FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime;
using FusionOS.Modules.IntegrationHub.Infrastructure.Connectors;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace FusionOS.Modules.IntegrationHub.Tests.ConnectorLibrary;

public class ConnectorCatalogTests
{
    [Fact]
    public void Codes_AreUnique_AndRunnableConnectorsDeclareStreams()
    {
        ConnectorCatalog.All.Select(m => m.Code).Should().OnlyHaveUniqueItems();
        ConnectorCatalog.All.Where(m => m.IsRunnable).Should().OnlyContain(m => m.Capabilities.Contains(Capability.TestConnection));
        ConnectorCatalog.Find("SHOPIFY")!.Streams.Should().ContainSingle(s => s.Code == "orders");
        ConnectorCatalog.All.Should().HaveCountGreaterThan(40);
    }
}

public class SettingProtectorTests
{
    private static AesGcmSettingProtector Protector(string? key = null)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["IntegrationHub:VaultKey"] = key ?? Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)),
        }).Build();
        return new AesGcmSettingProtector(config, new Env("Production"), NullLogger<AesGcmSettingProtector>.Instance);
    }

    [Fact]
    public void RoundTrips_AndCiphertextIsBoundToItsRow()
    {
        var p = Protector();
        var company = Guid.NewGuid();
        var connection = Guid.NewGuid();
        var cipher = p.Protect("shpat_secret", company, connection, "access_token");

        cipher.Should().NotContain("shpat_secret");
        p.Unprotect(cipher, 1, company, connection, "access_token").Should().Be("shpat_secret");
        p.Protect("shpat_secret", company, connection, "access_token").Should().NotBe(cipher, "a fresh nonce is used every time");

        var copiedToOtherRow = () => p.Unprotect(cipher, 1, company, Guid.NewGuid(), "access_token");
        copiedToOtherRow.Should().Throw<CryptographicException>();
    }

    [Fact]
    public void Production_WithoutKey_Refuses()
    {
        var config = new ConfigurationBuilder().Build();
        var p = new AesGcmSettingProtector(config, new Env("Production"), NullLogger<AesGcmSettingProtector>.Instance);
        var act = () => p.Protect("x", Guid.NewGuid(), Guid.NewGuid(), "k");
        act.Should().Throw<InvalidOperationException>().WithMessage("*VaultKey*");
    }

    private sealed class Env(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;
        public string ApplicationName { get; set; } = "tests";
        public string ContentRootPath { get; set; } = ".";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}

public class StreamStateTests
{
    [Fact]
    public void RecordRun_BacksOffAfterFailures_AndResetsOnSuccess()
    {
        var now = DateTimeOffset.UtcNow;
        var s = ConnectorStreamState.Create(Guid.NewGuid(), Guid.NewGuid(), "orders", 10);
        s.Configure(true, 10, now);
        s.NextRunAt.Should().Be(now);

        s.RecordRun(now, "c1", 0, 0, "boom");
        s.NextRunAt.Should().Be(now.AddMinutes(10));
        s.RecordRun(now, "c1", 0, 0, "boom");
        s.NextRunAt.Should().Be(now.AddMinutes(20));
        s.RecordRun(now, "c1", 0, 0, "boom");
        s.NextRunAt.Should().Be(now.AddMinutes(40));
        s.ConsecutiveFailures.Should().Be(3);

        s.RecordRun(now, "c2", 5, 1, null);
        s.LastStatus.Should().Be(StreamRunStatus.PartiallyFailed);
        s.ConsecutiveFailures.Should().Be(0);
        s.NextRunAt.Should().Be(now.AddMinutes(10));
        s.Cursor.Should().Be("c2");
    }

    [Fact]
    public void SyncItem_DeadLettersAfterMaxAttempts_AndCanBeRequeued()
    {
        var item = ConnectorSyncItem.Create(Guid.NewGuid(), Guid.NewGuid(), "orders", "O-1", "h", "{}", null, DateTimeOffset.UtcNow);
        item.Fail("bad", DateTimeOffset.UtcNow);
        item.Status.Should().Be(SyncItemStatus.Failed);
        item.Fail("bad", DateTimeOffset.UtcNow);
        item.Fail("bad", DateTimeOffset.UtcNow);
        item.Status.Should().Be(SyncItemStatus.DeadLetter);

        item.Requeue();
        item.Status.Should().Be(SyncItemStatus.Failed);
        item.Attempts.Should().Be(0);
        item.Succeed(DateTimeOffset.UtcNow);
        item.Status.Should().Be(SyncItemStatus.Succeeded);
    }
}

public class SandboxConnectorTests
{
    private static ConnectorContext Ctx(params (string, string)[] settings) =>
        new(Guid.NewGuid(), Guid.NewGuid(), ConnectorCatalog.Find("fusionos-sandbox")!, settings.ToDictionary(s => s.Item1, s => s.Item2));

    [Fact]
    public async Task Reader_PagesTwicePerRun_AndAdvancesCursor()
    {
        var reader = new SandboxOrdersReader();
        var ctx = Ctx(("api_key", "k"), ("orders_per_page", "3"));
        var p1 = await reader.ReadAsync(ctx, null, default);
        p1.Records.Select(r => r.ExternalId).Should().Equal("SBX-000001", "SBX-000002", "SBX-000003");
        p1.HasMore.Should().BeTrue();
        var p2 = await reader.ReadAsync(ctx, p1.NextCursor, default);
        p2.Records.First().ExternalId.Should().Be("SBX-000004");
        p2.HasMore.Should().BeFalse();
        p2.NextCursor.Should().Be("6");
    }

    [Fact]
    public async Task InvalidKey_IsAnAuthError_AndBadRecordsFailOnlyWhileSimulated()
    {
        var bad = () => new SandboxConnectionTester().TestAsync(Ctx(("api_key", "invalid")), default);
        await bad.Should().ThrowAsync<ConnectorAuthException>();

        var reader = new SandboxOrdersReader();
        var failing = Ctx(("api_key", "k"), ("orders_per_page", "4"), ("fail_every", "2"));
        var page = await reader.ReadAsync(failing, null, default);
        var invalid = page.Records.Where(r => r.PayloadJson.Contains("\"invalid\":true")).ToList();
        invalid.Should().HaveCount(2);

        var mapper = new SandboxOrderMapper();
        var act = () => mapper.Map(failing, invalid[0]);
        act.Should().Throw<InvalidOperationException>();
        var ok = mapper.Map(Ctx(("api_key", "k")), invalid[0]); // simulation off → bookable
        ok.Order.Should().NotBeNull();
        ok.Order!.Lines.Should().OnlyContain(l => l.UnitPrice >= 0);
    }

    [Fact]
    public void WebhookVerifier_AcceptsValidSignature_RejectsTampered()
    {
        var ctx = Ctx(("api_key", "k"), ("webhook_secret", "whsec"));
        const string body = "{\"id\":1}";
        var sig = Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes("whsec"), Encoding.UTF8.GetBytes(body))).ToLowerInvariant();
        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) { ["X-Sandbox-Signature"] = sig, ["X-Sandbox-Topic"] = "orders/create" };
        var v = new SandboxWebhookVerifier();
        v.Verify(ctx, headers, body).Should().Be("orders/create");
        v.Verify(ctx, headers, body + " ").Should().BeNull();
    }
}

public class ShopifyConnectorTests
{
    private static ConnectorContext Ctx() =>
        new(Guid.NewGuid(), Guid.NewGuid(), ConnectorCatalog.Find("shopify")!,
            new Dictionary<string, string> { ["shop_domain"] = "https://Acme-Store.myshopify.com/", ["access_token"] = "shpat_x", ["webhook_secret"] = "s3cret" });

    private sealed class Fake(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public List<HttpRequestMessage> Requests { get; } = new();
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add(request);
            return Task.FromResult(respond(request));
        }
    }

    private static HttpResponseMessage Json(string json, HttpStatusCode code = HttpStatusCode.OK) =>
        new(code) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    [Fact]
    public async Task Reader_FollowsLinkPagination_ThenSwitchesToUpdatedAtCursor()
    {
        var fake = new Fake(req => req.RequestUri!.Query.Contains("page_info")
            ? Json("""{"orders":[{"id":3,"name":"#1003","total_price":"30.00","currency":"INR","updated_at":"2026-12-02T10:00:00+05:30"}]}""")
            : WithLink(Json("""{"orders":[{"id":1,"name":"#1001","total_price":"10.00","currency":"INR","updated_at":"2026-12-01T10:00:00+05:30"}]}"""),
                "<https://acme-store.myshopify.com/admin/api/2024-10/orders.json?limit=250&page_info=abc123>; rel=\"next\""));
        var reader = new ShopifyOrdersReader(new HttpClient(fake));

        var p1 = await reader.ReadAsync(Ctx(), "since:2026-11-01T00:00:00Z", default);
        p1.HasMore.Should().BeTrue();
        p1.NextCursor.Should().StartWith("page:abc123|");
        p1.Records.Single().Summary.Should().Be("#1001 · 10.00 INR");
        fake.Requests[0].RequestUri!.Host.Should().Be("acme-store.myshopify.com");
        fake.Requests[0].Headers.GetValues("X-Shopify-Access-Token").Single().Should().Be("shpat_x");

        var p2 = await reader.ReadAsync(Ctx(), p1.NextCursor, default);
        p2.HasMore.Should().BeFalse();
        p2.NextCursor.Should().Be("since:2026-12-02T10:00:00+05:30");
    }

    [Fact]
    public async Task Errors_MapToAuthAndTransient()
    {
        var unauthorized = new ShopifyConnectionTester(new HttpClient(new Fake(_ => Json("{}", HttpStatusCode.Unauthorized))));
        await unauthorized.Invoking(t => t.TestAsync(Ctx(), default)).Should().ThrowAsync<ConnectorAuthException>();

        var throttled = new Fake(_ =>
        {
            var r = Json("{}", (HttpStatusCode)429);
            r.Headers.TryAddWithoutValidation("Retry-After", "2.0"); // as Shopify sends it
            return r;
        });
        var ex = await new ShopifyConnectionTester(new HttpClient(throttled)).Invoking(t => t.TestAsync(Ctx(), default)).Should().ThrowAsync<ConnectorTransientException>();
        ex.Which.RetryAfter.Should().Be(TimeSpan.FromSeconds(2));
    }

    [Fact]
    public void WebhookVerifier_UsesBase64Hmac()
    {
        const string body = "{\"id\":42}";
        var sig = Convert.ToBase64String(HMACSHA256.HashData(Encoding.UTF8.GetBytes("s3cret"), Encoding.UTF8.GetBytes(body)));
        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) { ["X-Shopify-Hmac-Sha256"] = sig, ["X-Shopify-Topic"] = "orders/create", ["X-Shopify-Webhook-Id"] = "w-1" };
        var v = new ShopifyWebhookVerifier();
        v.Verify(Ctx(), headers, body).Should().Be("orders/create");
        v.EventId(headers, body).Should().Be("w-1");
        headers["X-Shopify-Hmac-Sha256"] = "AAAA";
        v.Verify(Ctx(), headers, body).Should().BeNull();
    }

    private static HttpResponseMessage WithLink(HttpResponseMessage r, string link)
    {
        r.Headers.Add("Link", link);
        return r;
    }
}
