using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using FusionOS.BuildingBlocks.Application.Abstractions;
using FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;
using FusionOS.Modules.IntegrationHub.Infrastructure.ConnectorRuntime;
using FusionOS.Modules.IntegrationHub.Infrastructure.Connectors;
using Xunit;

namespace FusionOS.Modules.IntegrationHub.Tests.ConnectorLibrary;

internal sealed class FakeHttp(Func<HttpRequestMessage, string?, HttpResponseMessage> respond) : HttpMessageHandler
{
    public List<(HttpRequestMessage Request, string? Body)> Calls { get; } = new();

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var body = request.Content is null ? null : await request.Content.ReadAsStringAsync(cancellationToken);
        Calls.Add((request, body));
        return respond(request, body);
    }

    public static HttpResponseMessage Json(string json, HttpStatusCode code = HttpStatusCode.OK) =>
        new(code) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
}

internal static class SellCtx
{
    public static ConnectorContext For(string code, params (string Key, string Value)[] settings) =>
        new(Guid.NewGuid(), Guid.NewGuid(), ConnectorCatalog.Find(code)!, settings.ToDictionary(s => s.Key, s => s.Value));
}

public class ChannelOrderDeliveryTests
{
    private sealed class FakeCatalog(Dictionary<string, Guid> skus) : IChannelCatalogService
    {
        public string? LastChannel;
        public Task<IReadOnlyDictionary<string, ChannelSkuMatch>> ResolveSkusAsync(Guid companyId, string channel, IReadOnlyCollection<string> channelSkus, CancellationToken cancellationToken = default)
        {
            LastChannel = channel;
            IReadOnlyDictionary<string, ChannelSkuMatch> r = channelSkus.Where(skus.ContainsKey)
                .ToDictionary(s => s, s => new ChannelSkuMatch(s, skus[s], null), StringComparer.OrdinalIgnoreCase);
            return Task.FromResult(r);
        }

        public Task<IReadOnlyList<ChannelStockLevel>> GetStockLevelsAsync(Guid companyId, string channel, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<ChannelStockLevel>>([]);
    }

    private sealed class FakeIntake : IChannelOrderIntake
    {
        public List<ChannelOrderSubmission> Submitted { get; } = new();
        public Task<ChannelOrderSubmissionResult> SubmitAsync(Guid companyId, ChannelOrderSubmission order, CancellationToken cancellationToken = default)
        {
            Submitted.Add(order);
            return Task.FromResult(new ChannelOrderSubmissionResult(Submitted.Count == 1 ? "Created" : "Duplicate", Guid.NewGuid()));
        }
    }

    private const string ShopifyOrder = """
        {"id":5001,"name":"#1001","created_at":"2026-12-20T10:00:00+05:30","financial_status":"pending","fulfillment_status":null,
         "shipping_address":{"name":"Asha Rao","province":"Maharashtra"},
         "line_items":[{"sku":"TSHIRT-M","title":"T-shirt","quantity":2,"price":"500.00","total_discount":"100.00"},
                       {"sku":"mug-01","title":"Mug","quantity":1,"price":"250.00","total_discount":"0.00"}]}
        """;

    [Fact]
    public async Task MappedSkus_BookOneSalesOrder_NetOfDiscounts()
    {
        var tshirt = Guid.NewGuid();
        var mug = Guid.NewGuid();
        var catalog = new FakeCatalog(new(StringComparer.OrdinalIgnoreCase) { ["TSHIRT-M"] = tshirt, ["MUG-01"] = mug });
        var intake = new FakeIntake();
        var delivery = new ChannelOrderDelivery(catalog, intake);
        var ctx = SellCtx.For("shopify", ("shop_domain", "acme"), ("access_token", "x"), ("confirm_orders", "yes"));

        var note = await delivery.DeliverAsync(ctx, new ShopifyOrderMapper(), new StreamRecord("5001", ShopifyOrder, null), true, default);

        note.Should().Be("Sales order created");
        catalog.LastChannel.Should().Be("Shopify");
        var order = intake.Submitted.Single();
        order.ChannelOrderId.Should().Be("#1001");
        order.Confirm.Should().BeTrue();
        order.ShipToState.Should().Be("Maharashtra");
        order.Lines.Should().BeEquivalentTo(new[] { new ChannelOrderLine(tshirt, 2, 450m), new ChannelOrderLine(mug, 1, 250m) });

        (await delivery.DeliverAsync(ctx, new ShopifyOrderMapper(), new StreamRecord("5001", ShopifyOrder, null), true, default))
            .Should().Be("Already in Sales");
    }

    [Fact]
    public async Task UnmappedSku_FailsWithInstructions_AndBooksNothing()
    {
        var intake = new FakeIntake();
        var delivery = new ChannelOrderDelivery(new FakeCatalog(new() { ["TSHIRT-M"] = Guid.NewGuid() }), intake);
        var ctx = SellCtx.For("shopify", ("shop_domain", "acme"), ("access_token", "x"));

        var act = () => delivery.DeliverAsync(ctx, new ShopifyOrderMapper(), new StreamRecord("5001", ShopifyOrder, null), true, default);

        (await act.Should().ThrowAsync<RecordRejectedException>()).Which.Message
            .Should().Contain("mug-01").And.Contain("Channel SKU mapping");
        intake.Submitted.Should().BeEmpty();
    }

    [Fact]
    public async Task CreateSalesOrdersOff_OnlyRecords_AndSkippedOrdersAreExplained()
    {
        var intake = new FakeIntake();
        var delivery = new ChannelOrderDelivery(new FakeCatalog(new()), intake);
        var off = SellCtx.For("shopify", ("shop_domain", "acme"), ("access_token", "x"), ("create_sales_orders", "no"));
        (await delivery.DeliverAsync(off, new ShopifyOrderMapper(), new StreamRecord("1", ShopifyOrder, null), true, default))
            .Should().StartWith("Received");

        var cancelled = ShopifyOrder.Replace("\"financial_status\"", "\"cancelled_at\":\"2026-12-21T00:00:00Z\",\"financial_status\"");
        (await delivery.DeliverAsync(SellCtx.For("shopify"), new ShopifyOrderMapper(), new StreamRecord("1", cancelled, null), true, default))
            .Should().Be("Skipped: cancelled on Shopify");
        intake.Submitted.Should().BeEmpty();
    }

    [Fact]
    public async Task Sandbox_DoesNotBookUnlessEnabled()
    {
        var intake = new FakeIntake();
        var delivery = new ChannelOrderDelivery(new FakeCatalog(new() { ["DEMO-001"] = Guid.NewGuid(), ["DEMO-002"] = Guid.NewGuid(), ["DEMO-003"] = Guid.NewGuid() }), intake);
        var reader = new SandboxOrdersReader();
        var mapper = new SandboxOrderMapper();
        var page = await reader.ReadAsync(SellCtx.For("fusionos-sandbox", ("api_key", "k")), null, default);

        (await delivery.DeliverAsync(SellCtx.For("fusionos-sandbox", ("api_key", "k")), mapper, page.Records[0], mapper.CreatesSalesOrdersByDefault, default))
            .Should().StartWith("Received");
        var on = SellCtx.For("fusionos-sandbox", ("api_key", "k"), ("create_sales_orders", "yes"));
        (await delivery.DeliverAsync(on, mapper, page.Records[0], mapper.CreatesSalesOrdersByDefault, default)).Should().Be("Sales order created");
        intake.Submitted.Single().Channel.Should().Be("Custom");
    }

    [Theory]
    [InlineData("orders", true)]
    [InlineData("webhook:orders/create", true)]
    [InlineData("webhook:order.updated", true)]
    [InlineData("webhook:products/update", false)]
    [InlineData("stock", false)]
    public void OrderStreams_AreRecognised(string stream, bool expected) => SellSettings.IsOrderStream(stream).Should().Be(expected);
}

public class WooCommerceConnectorTests
{
    private static ConnectorContext Ctx(params (string, string)[] extra) =>
        SellCtx.For("woocommerce", [("store_url", "shop.example.in"), ("consumer_key", "ck_1"), ("consumer_secret", "cs_1"), ("webhook_secret", "whs"), .. extra]);

    [Fact]
    public async Task Reader_PagesWithTotalPages_UsesBasicAuth()
    {
        var fake = new FakeHttp((req, _) =>
        {
            var r = FakeHttp.Json(req.RequestUri!.Query.Contains("page=1")
                ? """[{"id":11,"number":"11","status":"processing","total":"999.00","currency":"INR","date_modified_gmt":"2026-12-20T10:00:00"}]"""
                : """[{"id":12,"number":"12","status":"completed","total":"10.00","currency":"INR","date_modified_gmt":"2026-12-21T09:00:00"}]""");
            r.Headers.Add("X-WP-TotalPages", "2");
            return r;
        });
        var reader = new WooCommerceOrdersReader(new HttpClient(fake));

        var p1 = await reader.ReadAsync(Ctx(), "since:2026-12-01T00:00:00", default);
        p1.HasMore.Should().BeTrue();
        p1.NextCursor.Should().Be("page:2|2026-12-01T00:00:00");
        var req1 = fake.Calls[0].Request;
        req1.RequestUri!.GetLeftPart(UriPartial.Path).Should().Be("https://shop.example.in/wp-json/wc/v3/orders");
        req1.Headers.Authorization!.Scheme.Should().Be("Basic");
        Encoding.UTF8.GetString(Convert.FromBase64String(req1.Headers.Authorization.Parameter!)).Should().Be("ck_1:cs_1");

        var p2 = await reader.ReadAsync(Ctx(), p1.NextCursor, default);
        p2.HasMore.Should().BeFalse();
        p2.NextCursor.Should().Be("since:2026-12-21T09:00:00");
    }

    [Fact]
    public void HttpStoreUrl_IsRejected()
    {
        var act = () => new WooCommerceConnectionTester(new HttpClient(new FakeHttp((_, _) => FakeHttp.Json("[]"))))
            .TestAsync(SellCtx.For("woocommerce", ("store_url", "http://shop.example.in"), ("consumer_key", "a"), ("consumer_secret", "b")), default);
        act.Should().ThrowAsync<ConnectorConfigurationException>();
    }

    [Fact]
    public void Mapper_BooksProcessing_SkipsPendingPayment_MapsStateCode()
    {
        const string order = """
            {"id":11,"number":"WC-11","status":"processing","date_created_gmt":"2026-12-20T04:30:00",
             "shipping":{"first_name":"Ravi","last_name":"K","state":"MH","country":"IN"},
             "line_items":[{"sku":"MUG-01","name":"Mug","quantity":2,"total":"400.00","total_tax":"72.00"}]}
            """;
        var mapped = new WooCommerceOrderMapper().Map(Ctx(), new StreamRecord("11", order, null));
        mapped.Order!.ChannelOrderId.Should().Be("WC-11");
        mapped.Order.ShipToState.Should().Be("Maharashtra");
        mapped.Order.BuyerName.Should().Be("Ravi K");
        mapped.Order.OrderDate.Should().Be(DateTimeOffset.Parse("2026-12-20T04:30:00Z"));
        mapped.Order.Lines.Single().Should().Be(new CanonicalOrderLine("MUG-01", 2, 236m, "Mug"));

        new WooCommerceOrderMapper().Map(Ctx(), new StreamRecord("11", order.Replace("processing", "pending"), null)).SkipReason.Should().Contain("pending");
        new WooCommerceOrderMapper().Map(Ctx(), new StreamRecord("ping", "{\"webhook_id\":3}", null)).Order.Should().BeNull();
    }

    [Fact]
    public async Task StockPublisher_UpdatesVariationBySku()
    {
        var fake = new FakeHttp((req, _) => req.Method == HttpMethod.Get
            ? FakeHttp.Json("""[{"id":77,"sku":"TSHIRT-M","type":"variation","parent_id":70}]""")
            : FakeHttp.Json("{}"));
        await new WooCommerceStockPublisher(new HttpClient(fake)).PublishAsync(Ctx(), new ChannelStockLevel("TSHIRT-M", null, Guid.NewGuid(), 12.7m), default);

        var put = fake.Calls.Single(c => c.Request.Method == HttpMethod.Put);
        put.Request.RequestUri!.AbsolutePath.Should().Be("/wp-json/wc/v3/products/70/variations/77");
        JsonDocument.Parse(put.Body!).RootElement.GetProperty("stock_quantity").GetInt32().Should().Be(12);
    }

    [Fact]
    public void Webhook_VerifiesBase64Hmac()
    {
        const string body = "{\"id\":11}";
        var sig = Convert.ToBase64String(HMACSHA256.HashData(Encoding.UTF8.GetBytes("whs"), Encoding.UTF8.GetBytes(body)));
        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) { ["X-WC-Webhook-Signature"] = sig, ["X-WC-Webhook-Topic"] = "order.created" };
        new WooCommerceWebhookVerifier().Verify(Ctx(), headers, body).Should().Be("order.created");
        new WooCommerceWebhookVerifier().Verify(Ctx(), headers, body + "x").Should().BeNull();
    }
}

public class ShopifyStockTests
{
    [Fact]
    public async Task Publisher_FindsLocationAndVariant_ThenSetsAvailable()
    {
        var fake = new FakeHttp((_, body) => body!.Contains("locations")
            ? FakeHttp.Json("""{"data":{"locations":{"nodes":[{"id":"gid://shopify/Location/1","name":"Shop"}]}}}""")
            : body.Contains("productVariants")
                ? FakeHttp.Json("""{"data":{"productVariants":{"nodes":[{"sku":"MUG-01","inventoryItem":{"id":"gid://shopify/InventoryItem/9"}}]}}}""")
                : FakeHttp.Json("""{"data":{"inventorySetQuantities":{"userErrors":[]}}}"""));
        var publisher = new ShopifyStockPublisher(new HttpClient(fake));
        var ctx = SellCtx.For("shopify", ("shop_domain", "acme"), ("access_token", "shpat_x"));

        await publisher.PublishAsync(ctx, new ChannelStockLevel("MUG-01", null, Guid.NewGuid(), 5), default);
        await publisher.PublishAsync(ctx, new ChannelStockLevel("MUG-01", null, Guid.NewGuid(), 4), default);

        fake.Calls.Count(c => c.Body!.Contains("locations")).Should().Be(1); // cached per run
        fake.Calls.Count(c => c.Body!.Contains("productVariants")).Should().Be(1);
        var set = JsonDocument.Parse(fake.Calls.Last().Body!).RootElement.GetProperty("variables").GetProperty("input");
        set.GetProperty("name").GetString().Should().Be("available");
        set.GetProperty("quantities")[0].GetProperty("quantity").GetInt32().Should().Be(4);
        set.GetProperty("quantities")[0].GetProperty("locationId").GetString().Should().Be("gid://shopify/Location/1");
    }

    [Fact]
    public async Task Publisher_UnknownSkuAndThrottling_AreReported()
    {
        var missing = new ShopifyStockPublisher(new HttpClient(new FakeHttp((_, body) => body!.Contains("productVariants")
            ? FakeHttp.Json("""{"data":{"productVariants":{"nodes":[]}}}""")
            : FakeHttp.Json("""{"data":{"locations":{"nodes":[{"id":"gid://shopify/Location/1"}]}}}"""))));
        var ctx = SellCtx.For("shopify", ("shop_domain", "acme"), ("access_token", "x"), ("location_id", "42"));
        (await missing.Invoking(p => p.PublishAsync(ctx, new ChannelStockLevel("NOPE", null, Guid.NewGuid(), 1), default))
            .Should().ThrowAsync<InvalidOperationException>()).Which.Message.Should().Contain("NOPE");

        var throttled = new ShopifyStockPublisher(new HttpClient(new FakeHttp((_, _) => FakeHttp.Json("""{"errors":[{"message":"Throttled","extensions":{"code":"THROTTLED"}}]}"""))));
        await throttled.Invoking(p => p.PublishAsync(ctx, new ChannelStockLevel("A", null, Guid.NewGuid(), 1), default))
            .Should().ThrowAsync<ConnectorTransientException>();
    }
}

public class AmazonConnectorTests
{
    private static ConnectorContext Ctx() =>
        SellCtx.For("amazon-sp-api", ("client_id", "amzn1.app"), ("client_secret", "sec"), ("refresh_token", "Atzr|r"));

    [Fact]
    public async Task Reader_GetsLwaTokenOnce_FetchesItemsOnlyForBookableOrders()
    {
        var fake = new FakeHttp((req, body) =>
        {
            var url = req.RequestUri!.ToString();
            if (url.StartsWith(Amazon_TokenUrl)) return FakeHttp.Json("""{"access_token":"Atza|tok","expires_in":3600}""");
            if (url.Contains("/orderItems"))
                return FakeHttp.Json("""{"payload":{"OrderItems":[{"SellerSKU":"MUG-01","Title":"Mug","QuantityOrdered":2,"ItemPrice":{"Amount":"500.00"},"PromotionDiscount":{"Amount":"50.00"}}]}}""");
            return FakeHttp.Json("""
                {"payload":{"Orders":[
                  {"AmazonOrderId":"402-1","OrderStatus":"Unshipped","PurchaseDate":"2026-12-20T05:00:00Z","LastUpdateDate":"2026-12-20T06:00:00Z","FulfillmentChannel":"MFN","ShippingAddress":{"StateOrRegion":"KARNATAKA"}},
                  {"AmazonOrderId":"402-2","OrderStatus":"Pending","PurchaseDate":"2026-12-20T07:00:00Z","LastUpdateDate":"2026-12-20T07:00:00Z"}]}}
                """);
        });
        var reader = new AmazonOrdersReader(new HttpClient(fake));
        var ctx = Ctx();

        var batch = await reader.ReadAsync(ctx, "since:2026-12-19T00:00:00Z", default);

        batch.NextCursor.Should().Be("since:2026-12-20T07:00:00Z");
        fake.Calls.Count(c => c.Request.RequestUri!.ToString().StartsWith(Amazon_TokenUrl)).Should().Be(1);
        fake.Calls.Count(c => c.Request.RequestUri!.AbsolutePath.EndsWith("/orderItems")).Should().Be(1);
        var ordersCall = fake.Calls.First(c => c.Request.RequestUri!.AbsolutePath == "/orders/v0/orders").Request;
        ordersCall.RequestUri!.Host.Should().Be("sellingpartnerapi-eu.amazon.com");
        ordersCall.RequestUri.Query.Should().Contain("MarketplaceIds=A21TJRUUN4KGV");
        ordersCall.Headers.GetValues("x-amz-access-token").Single().Should().Be("Atza|tok");

        var mapper = new AmazonOrderMapper();
        var booked = mapper.Map(ctx, batch.Records[0]);
        booked.Order!.ChannelOrderId.Should().Be("402-1");
        booked.Order.ShipToState.Should().Be("KARNATAKA");
        booked.Order.Lines.Single().Should().Be(new CanonicalOrderLine("MUG-01", 2, 225m, "Mug"));
        mapper.Map(ctx, batch.Records[1]).SkipReason.Should().Contain("pending");
    }

    [Fact]
    public async Task BadRefreshToken_IsAuthError()
    {
        var tester = new AmazonConnectionTester(new HttpClient(new FakeHttp((_, _) => FakeHttp.Json("""{"error":"invalid_grant"}""", HttpStatusCode.BadRequest))));
        await tester.Invoking(t => t.TestAsync(Ctx(), default)).Should().ThrowAsync<ConnectorAuthException>();
    }

    private const string Amazon_TokenUrl = "https://api.amazon.com/auth/o2/token";
}

public class FlipkartConnectorTests
{
    private static ConnectorContext Ctx() => SellCtx.For("flipkart", ("app_id", "app"), ("app_secret", "sec"), ("environment", "sandbox"));

    [Fact]
    public async Task Reader_UsesClientCredentials_AndFollowsNextPage()
    {
        var fake = new FakeHttp((req, _) =>
        {
            var url = req.RequestUri!.ToString();
            if (url.Contains("/oauth-service/oauth/token")) return FakeHttp.Json("""{"access_token":"fk-tok","expires_in":3600}""");
            if (req.Method == HttpMethod.Post)
                return FakeHttp.Json("""{"hasMore":true,"nextPageUrl":"/sellers/v3/shipments/filter?pageId=2","shipments":[{"shipmentId":"S1","orderItems":[{"orderId":"OD1","sku":"MUG-01","quantity":2,"status":"APPROVED","orderDate":"2026-12-20T10:00:00+05:30","priceComponents":{"sellingPrice":600}}]}]}""");
            return FakeHttp.Json("""{"hasMore":false,"shipments":[{"shipmentId":"S2","orderItems":[{"orderId":"OD1","sku":"CUP-02","quantity":1,"status":"CANCELLED"}]}]}""");
        });
        var reader = new FlipkartOrdersReader(new HttpClient(fake));
        var ctx = Ctx();

        var p1 = await reader.ReadAsync(ctx, null, default);
        p1.NextCursor.Should().Be("next:/sellers/v3/shipments/filter?pageId=2");
        var tokenCall = fake.Calls[0].Request;
        tokenCall.RequestUri!.Host.Should().Be("sandbox-api.flipkart.net");
        tokenCall.Headers.Authorization!.Scheme.Should().Be("Basic");
        fake.Calls[1].Request.Headers.Authorization!.Parameter.Should().Be("fk-tok");
        JsonDocument.Parse(fake.Calls[1].Body!).RootElement.GetProperty("filter").GetProperty("type").GetString().Should().Be("preDispatch");

        var p2 = await reader.ReadAsync(ctx, p1.NextCursor, default);
        p2.HasMore.Should().BeFalse();
        p2.NextCursor.Should().Be("window");

        var mapper = new FlipkartOrderMapper();
        var booked = mapper.Map(ctx, p1.Records[0]).Order!;
        booked.ChannelOrderId.Should().Be("OD1/S1");
        booked.Lines.Single().Should().Be(new CanonicalOrderLine("MUG-01", 2, 300m, null));
        mapper.Map(ctx, p2.Records[0]).SkipReason.Should().Be("all items cancelled");
    }
}

public class SellCatalogTests
{
    [Theory]
    [InlineData("shopify")]
    [InlineData("woocommerce")]
    [InlineData("amazon-sp-api")]
    [InlineData("flipkart")]
    public void SellConnectors_AreRunnable_WithOrdersStream(string code)
    {
        var m = ConnectorCatalog.Find(code)!;
        m.IsRunnable.Should().BeTrue();
        m.Streams.Should().Contain(s => s.Code == "orders" && !s.Outbound);
        m.Streams.Where(s => s.Code == "stock").All(s => s.Outbound).Should().BeTrue();
        m.Config.Should().Contain(f => f.Name == SellSettings.ConfirmOrders);
    }
}
