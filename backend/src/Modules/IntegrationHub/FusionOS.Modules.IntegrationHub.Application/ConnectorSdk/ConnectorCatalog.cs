using FusionOS.Modules.IntegrationHub.Domain.IntegrationConnectors;
using static FusionOS.Modules.IntegrationHub.Application.ConnectorSdk.Capability;

namespace FusionOS.Modules.IntegrationHub.Application.ConnectorSdk;

/// <summary>
/// The connector library: every connector FusionOS ships or plans, as code.
/// Runnable connectors (Beta/GA) have capability classes in Infrastructure;
/// Planned ones are listed so the library shows the roadmap (wave = build
/// wave in docs/connectors/CONNECTOR_LIBRARY_PLAN.md).
/// </summary>
public static class ConnectorCatalog
{
    private static ConnectorManifest Planned(string code, string name, ConnectorCategory cat, string vendor, string description, AuthScheme auth, ApiAccess access, int wave, params Capability[] caps) =>
        new(code, name, cat, vendor, description, auth, access, ConnectorMaturity.Planned, wave, caps, [], [], [], RateLimit.Default);

    private static readonly ConfigField WebhookSecret = new("webhook_secret", "Webhook signing secret", IsSecret: true, Required: false, "Used to verify webhooks sent to FusionOS.");
    private static readonly ConfigField CreateOrders = new(SellSettings.CreateSalesOrders, "Create sales orders", IsSecret: false, Required: false, "yes (default): every order becomes a FusionOS sales order. no: only record it in the sync log.", "yes");
    private static readonly ConfigField ConfirmOrders = new(SellSettings.ConfirmOrders, "Confirm orders automatically", IsSecret: false, Required: false, "no (default): sales orders are created as Draft for review. yes: created as Confirmed.", "no");
    private static StreamDefinition OrdersStream(int minutes = 15) => new(SellSettings.OrdersStream, "Orders", minutes, "New and updated orders become sales orders (SKUs matched via Channel SKU mapping).");
    private static StreamDefinition StockStream(string channel, int minutes = 15) => new(SellSettings.StockStream, $"Stock → {channel}", minutes, $"Sets {channel} stock to FusionOS available stock (on hand − reserved) for every SKU mapped to {channel}; only changed SKUs are sent. Overwrites stock on {channel}.", Outbound: true);

    public static readonly IReadOnlyList<ConnectorManifest> All =
    [
        // ---- Runnable in Wave 0 ----------------------------------------------------------
        new("fusionos-sandbox", "Sandbox (test data)", ConnectorCategory.Platform, "FusionOS",
            "Generates realistic test orders so you can try connections, schedules, retries, the dead-letter queue and order booking without an external account.",
            AuthScheme.ApiKey, ApiAccess.PublicApi, ConnectorMaturity.Beta, 0,
            [TestConnection, OrdersIn, Webhooks],
            [
                new("api_key", "Sandbox key", IsSecret: true, Required: true, "Any value. Use 'invalid' to simulate a rejected key.", "sandbox-123"),
                new("orders_per_page", "Orders per page", IsSecret: false, Required: false, "1–50 (default 5).", "5"),
                new("fail_every", "Fail every Nth order", IsSecret: false, Required: false, "Simulates bad records, e.g. 4. Leave empty for none.", ""),
                new(SellSettings.CreateSalesOrders, "Create sales orders", IsSecret: false, Required: false, "no (default): orders only appear in the sync log. yes: they become Draft sales orders on the channel below.", "no"),
                new("channel", "Book as channel", IsSecret: false, Required: false, "Channel used for SKU mapping and sales orders (default Custom = 'Other / B2B portal').", "Custom"),
                new("skus", "Sample SKUs", IsSecret: false, Required: false, "Comma-separated channel SKUs the sample orders use (default DEMO-001, DEMO-002, DEMO-003).", "DEMO-001,DEMO-002,DEMO-003"),
                WebhookSecret,
            ],
            [new("orders", "Orders", 5, "Sample orders; booked as sales orders when enabled.")],
            ["orders/create"],
            new RateLimit(5, 10)),

        new("shopify", "Shopify", ConnectorCategory.Ecommerce, "Shopify",
            "Orders become sales orders automatically and FusionOS stock is published to your store.",
            AuthScheme.ApiKey, ApiAccess.PublicApi, ConnectorMaturity.Beta, 1,
            [TestConnection, OrdersIn, StockOut, Webhooks],
            [
                new("shop_domain", "Shop domain", IsSecret: false, Required: true, "Your store's myshopify.com name.", "acme-store.myshopify.com"),
                new("access_token", "Admin API access token", IsSecret: true, Required: true, "Shopify Admin → Settings → Apps → Develop apps → API credentials. Scopes: read_orders, read_products, read_inventory, write_inventory, read_locations.", "shpat_…"),
                new("location_id", "Stock location ID", IsSecret: false, Required: false, "Shopify location to update (numeric id or gid). Default: your first active location.", ""),
                CreateOrders,
                ConfirmOrders,
                WebhookSecret,
            ],
            [OrdersStream(), StockStream("Shopify")],
            ["orders/create", "orders/updated"],
            new RateLimit(2, 40),
            "https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens/generate-app-access-tokens-admin",
            LegacyProvider: "Shopify"),

        new("woocommerce", "WooCommerce", ConnectorCategory.Ecommerce, "WooCommerce",
            "Orders from your WordPress store become sales orders; FusionOS stock is published back.",
            AuthScheme.ApiKey, ApiAccess.PublicApi, ConnectorMaturity.Beta, 1,
            [TestConnection, OrdersIn, StockOut, Webhooks],
            [
                new("store_url", "Store URL", IsSecret: false, Required: true, "Your shop's address (must be https).", "https://shop.example.in"),
                new("consumer_key", "Consumer key", IsSecret: true, Required: true, "WooCommerce → Settings → Advanced → REST API → Add key (Read/Write).", "ck_…"),
                new("consumer_secret", "Consumer secret", IsSecret: true, Required: true, "Shown once when the key is created.", "cs_…"),
                CreateOrders,
                ConfirmOrders,
                WebhookSecret,
            ],
            [OrdersStream(), StockStream("WooCommerce", 30)],
            ["order.created", "order.updated"],
            new RateLimit(4, 10),
            "https://woocommerce.github.io/woocommerce-rest-api-docs/"),

        new("amazon-sp-api", "Amazon Seller (SP-API)", ConnectorCategory.Marketplace, "Amazon",
            "Amazon.in orders become sales orders (pending and cancelled orders are skipped). Stock, prices and settlements follow.",
            AuthScheme.OAuth2, ApiAccess.PublicApi, ConnectorMaturity.Beta, 1,
            [TestConnection, OrdersIn],
            [
                new("client_id", "LWA client ID", IsSecret: false, Required: true, "Seller Central → Apps and Services → Develop Apps → your app → LWA credentials.", "amzn1.application-oa2-client…"),
                new("client_secret", "LWA client secret", IsSecret: true, Required: true, "From the same LWA credentials screen.", ""),
                new("refresh_token", "Refresh token", IsSecret: true, Required: true, "Created when you authorise the app for your seller account (Atzr|…).", "Atzr|…"),
                new("marketplace_id", "Marketplace ID", IsSecret: false, Required: false, "Default A21TJRUUN4KGV (Amazon.in).", "A21TJRUUN4KGV"),
                new("environment", "Environment", IsSecret: false, Required: false, "production (default) or sandbox.", "production"),
                CreateOrders,
                ConfirmOrders,
            ],
            [OrdersStream()],
            [],
            new RateLimit(0.5, 20),
            "https://developer-docs.amazon.com/sp-api/docs/orders-api-v0-reference"),

        new("flipkart", "Flipkart Seller", ConnectorCategory.Marketplace, "Flipkart",
            "Flipkart orders awaiting dispatch become sales orders. Stock, labels and settlements follow.",
            AuthScheme.ClientCredentials, ApiAccess.PublicApi, ConnectorMaturity.Beta, 1,
            [TestConnection, OrdersIn],
            [
                new("app_id", "Application ID", IsSecret: false, Required: true, "Flipkart Seller Hub → Developer Access → your self-access application.", ""),
                new("app_secret", "Application secret", IsSecret: true, Required: true, "Shown with the application ID.", ""),
                new("environment", "Environment", IsSecret: false, Required: false, "production (default) or sandbox.", "production"),
                CreateOrders,
                ConfirmOrders,
            ],
            [OrdersStream()],
            [],
            new RateLimit(2, 10),
            "https://seller.flipkart.com/api-docs/FMSAPI.html"),

        // ---- Marketplaces & storefronts -------------------------------------------------
        Planned("meesho", "Meesho", ConnectorCategory.Marketplace, "Meesho", "Orders, stock, prices (supplier files today).", AuthScheme.File, ApiAccess.PartnerApproval, 2, OrdersIn, StockOut, PricesOut),
        Planned("ondc", "ONDC", ConnectorCategory.Marketplace, "ONDC", "Open Network for Digital Commerce — catalogue and orders.", AuthScheme.Certificate, ApiAccess.PublicApi, 2, CatalogOut, OrdersIn),
        Planned("unicommerce", "Unicommerce", ConnectorCategory.Ecommerce, "Unicommerce", "Orders, inventory and items for sellers keeping Unicommerce.", AuthScheme.ApiKey, ApiAccess.PublicApi, 2, OrdersIn, StockOut, MasterData),
        Planned("easyecom", "EasyEcom", ConnectorCategory.Ecommerce, "EasyEcom", "Orders and inventory.", AuthScheme.ApiKey, ApiAccess.PublicApi, 2, OrdersIn, StockOut),
        Planned("myntra", "Myntra", ConnectorCategory.Marketplace, "Myntra", "Orders and stock (partner onboarding).", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 3, OrdersIn, StockOut),
        Planned("ajio", "Ajio", ConnectorCategory.Marketplace, "Reliance", "Orders and stock (partner onboarding).", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 3, OrdersIn, StockOut),
        Planned("jiomart", "JioMart", ConnectorCategory.Marketplace, "Reliance", "Orders and stock (partner onboarding).", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 3, OrdersIn, StockOut),
        Planned("nykaa", "Nykaa", ConnectorCategory.Marketplace, "Nykaa", "Orders and stock (partner onboarding).", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 3, OrdersIn, StockOut),
        Planned("magento", "Adobe Commerce (Magento)", ConnectorCategory.Ecommerce, "Adobe", "Orders, stock, products.", AuthScheme.OAuth2, ApiAccess.PublicApi, 3, OrdersIn, StockOut, CatalogOut),

        // ---- Shipping --------------------------------------------------------------------
        Planned("shiprocket", "Shiprocket", ConnectorCategory.Shipping, "Shiprocket", "Rates, shipments, AWB/labels, pickups, tracking, NDR.", AuthScheme.ApiKey, ApiAccess.PublicApi, 1, TestConnection, Fulfilment),
        Planned("delhivery", "Delhivery", ConnectorCategory.Shipping, "Delhivery", "Shipments, labels, pickups, tracking.", AuthScheme.ApiKey, ApiAccess.PublicApi, 1, TestConnection, Fulfilment),
        Planned("bluedart", "Blue Dart", ConnectorCategory.Shipping, "Blue Dart", "Shipments and tracking.", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 2, Fulfilment),
        Planned("dtdc", "DTDC", ConnectorCategory.Shipping, "DTDC", "Shipments and tracking.", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 2, Fulfilment),
        Planned("xpressbees", "Xpressbees", ConnectorCategory.Shipping, "Xpressbees", "Shipments and tracking.", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 2, Fulfilment),
        Planned("ecom-express", "Ecom Express", ConnectorCategory.Shipping, "Ecom Express", "Shipments and tracking.", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 2, Fulfilment),

        // ---- Payments & banking ---------------------------------------------------------
        Planned("razorpay", "Razorpay", ConnectorCategory.Payment, "Razorpay", "Payments, refunds, settlements, payment links.", AuthScheme.Basic, ApiAccess.PublicApi, 1, TestConnection, PaymentsIn, SettlementsIn, Webhooks),
        Planned("cashfree", "Cashfree", ConnectorCategory.Payment, "Cashfree", "Payments, refunds, settlements.", AuthScheme.ApiKey, ApiAccess.PublicApi, 2, PaymentsIn, SettlementsIn),
        Planned("payu", "PayU", ConnectorCategory.Payment, "PayU", "Payments, refunds, settlements.", AuthScheme.ApiKey, ApiAccess.PublicApi, 2, PaymentsIn, SettlementsIn),
        Planned("phonepe-pg", "PhonePe PG", ConnectorCategory.Payment, "PhonePe", "Payments and refunds.", AuthScheme.ApiKey, ApiAccess.PublicApi, 2, PaymentsIn),
        Planned("stripe", "Stripe", ConnectorCategory.Payment, "Stripe", "Payments (exports).", AuthScheme.ApiKey, ApiAccess.PublicApi, 2, PaymentsIn, Webhooks),
        Planned("bank-statement-file", "Bank statement import", ConnectorCategory.Banking, "Any bank", "CSV, Excel, MT940 and CAMT.053 statements.", AuthScheme.File, ApiAccess.FileBased, 1, BankFeed),
        Planned("account-aggregator", "Account Aggregator", ConnectorCategory.Banking, "Setu / Finvu / OneMoney", "Consent-based bank statement fetch.", AuthScheme.OAuth2, ApiAccess.PartnerApproval, 3, BankFeed),
        Planned("razorpayx", "RazorpayX", ConnectorCategory.Banking, "Razorpay", "Balances, statements and payouts.", AuthScheme.Basic, ApiAccess.PublicApi, 3, BankFeed),

        // ---- GST & compliance -----------------------------------------------------------
        Planned("gsp-einvoice", "E-invoice (IRP via GSP)", ConnectorCategory.Compliance, "GSP of your choice", "Generate and cancel IRN with signed QR.", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 1, TestConnection, EInvoice),
        Planned("nic-ewaybill", "E-way bill API", ConnectorCategory.Compliance, "NIC (via GSP)", "Generate, update Part-B, cancel, extend.", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 1, EWayBill),
        Planned("gstin-lookup", "GSTIN verification", ConnectorCategory.Compliance, "GSP of your choice", "Legal name, status and address for a GSTIN.", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 1, GstinLookup),
        Planned("gst-returns", "GST returns (GSTR-1, 2B, IMS, 3B)", ConnectorCategory.Compliance, "GSP / ASP", "Save and file GSTR-1, fetch GSTR-2B, IMS actions.", AuthScheme.ApiKey, ApiAccess.PartnerApproval, 2, GstReturns),

        // ---- Accounting & ERP -----------------------------------------------------------
        Planned("tally", "Tally Prime", ConnectorCategory.Accounting, "Tally Solutions", "Push vouchers, ledgers and items; pull masters (XML over HTTP).", AuthScheme.Device, ApiAccess.LocalDevice, 2, TestConnection, VouchersOut, MasterData),
        Planned("sap-s4hana", "SAP S/4HANA", ConnectorCategory.Erp, "SAP", "Masters, POs, SOs, stock (OData) during phased migration.", AuthScheme.OAuth2, ApiAccess.PublicApi, 3, MasterData, OrdersIn),
        Planned("sap-ecc", "SAP ECC (RFC/IDoc)", ConnectorCategory.Erp, "SAP", "Masters and documents via RFC/BAPI/IDoc.", AuthScheme.Basic, ApiAccess.PartnerApproval, 3, MasterData),
        Planned("zoho-books", "Zoho Books", ConnectorCategory.Accounting, "Zoho", "Vouchers, parties and items.", AuthScheme.OAuth2, ApiAccess.PublicApi, 3, VouchersOut, MasterData),
        Planned("quickbooks", "QuickBooks Online", ConnectorCategory.Accounting, "Intuit", "Vouchers, parties and items.", AuthScheme.OAuth2, ApiAccess.PublicApi, 3, VouchersOut, MasterData),
        Planned("odoo", "Odoo", ConnectorCategory.Erp, "Odoo", "Masters and transactions (migration and coexistence).", AuthScheme.ApiKey, ApiAccess.PublicApi, 3, MasterData),
        Planned("erpnext", "ERPNext", ConnectorCategory.Erp, "Frappe", "Masters and transactions (migration and coexistence).", AuthScheme.ApiKey, ApiAccess.PublicApi, 3, MasterData),
        Planned("dynamics-bc", "Dynamics 365 Business Central", ConnectorCategory.Erp, "Microsoft", "Masters and transactions.", AuthScheme.OAuth2, ApiAccess.PublicApi, 3, MasterData),
        Planned("netsuite", "Oracle NetSuite", ConnectorCategory.Erp, "Oracle", "Masters and transactions (SuiteTalk REST).", AuthScheme.OAuth2, ApiAccess.PublicApi, 3, MasterData),

        // ---- CRM & leads ----------------------------------------------------------------
        Planned("indiamart", "IndiaMART Lead Manager", ConnectorCategory.Crm, "IndiaMART", "Pull buyer enquiries as leads.", AuthScheme.ApiKey, ApiAccess.PublicApi, 2, LeadsIn),
        Planned("meta-leads", "Meta Lead Ads", ConnectorCategory.Crm, "Meta", "Facebook / Instagram lead forms.", AuthScheme.OAuth2, ApiAccess.PublicApi, 2, LeadsIn),
        Planned("hubspot", "HubSpot", ConnectorCategory.Crm, "HubSpot", "Contacts, deals and activities.", AuthScheme.OAuth2, ApiAccess.PublicApi, 3, LeadsIn, MasterData),
        Planned("salesforce", "Salesforce", ConnectorCategory.Crm, "Salesforce", "Accounts, contacts and opportunities.", AuthScheme.OAuth2, ApiAccess.PublicApi, 3, LeadsIn, MasterData),

        // ---- Messaging & email ----------------------------------------------------------
        Planned("whatsapp-cloud", "WhatsApp Business (Cloud API)", ConnectorCategory.Messaging, "Meta", "Order, dispatch and payment-reminder templates.", AuthScheme.ApiKey, ApiAccess.PublicApi, 2, TestConnection, Messaging, Webhooks),
        Planned("sms-msg91", "SMS (MSG91)", ConnectorCategory.Messaging, "MSG91", "Transactional SMS with DLT templates.", AuthScheme.ApiKey, ApiAccess.PublicApi, 2, Messaging),
        Planned("smtp", "Email (SMTP / SES / SendGrid)", ConnectorCategory.Email, "Any", "Send invoices, POs and statements.", AuthScheme.Basic, ApiAccess.PublicApi, 1, TestConnection, Messaging),
        Planned("slack", "Slack", ConnectorCategory.Messaging, "Slack", "Alerts and approvals.", AuthScheme.OAuth2, ApiAccess.PublicApi, 3, Messaging),

        // ---- Files, HR & devices --------------------------------------------------------
        Planned("sftp", "SFTP / CSV scheduled files", ConnectorCategory.Storage, "Any", "Scheduled import/export of any entity as CSV or Excel.", AuthScheme.Basic, ApiAccess.PublicApi, 1, TestConnection, Files),
        Planned("google-drive", "Google Drive & Sheets", ConnectorCategory.Storage, "Google", "Document storage and live sheets.", AuthScheme.OAuth2, ApiAccess.PublicApi, 2, Files),
        Planned("biometric", "Biometric attendance (ZKTeco / eSSL)", ConnectorCategory.Hr, "ZKTeco / eSSL", "Punches into attendance.", AuthScheme.Device, ApiAccess.LocalDevice, 3, MasterData),
        Planned("epfo-esic", "EPFO ECR / ESIC files", ConnectorCategory.Hr, "Government", "Statutory return files from payroll.", AuthScheme.File, ApiAccess.FileBased, 3, Files),
        Planned("label-printer", "Label printers (Zebra / TSC)", ConnectorCategory.Device, "Zebra / TSC", "Print shipping and barcode labels.", AuthScheme.Device, ApiAccess.LocalDevice, 2, Files),

        // ---- Platform -------------------------------------------------------------------
        Planned("outgoing-webhooks", "Outgoing webhooks", ConnectorCategory.Platform, "FusionOS", "Push FusionOS events to any URL, signed.", AuthScheme.None, ApiAccess.PublicApi, 2, Webhooks),
        Planned("zapier", "Zapier / Make / n8n", ConnectorCategory.Platform, "Zapier", "No-code triggers and actions.", AuthScheme.OAuth2, ApiAccess.PublicApi, 3, Webhooks),
        Planned("edi", "EDI (X12 / EDIFACT)", ConnectorCategory.Platform, "Any", "Orders and invoices with big-box retailers.", AuthScheme.Certificate, ApiAccess.PartnerApproval, 4, OrdersIn, Files),
    ];

    private static readonly Dictionary<string, ConnectorManifest> ByCode = All.ToDictionary(m => m.Code, StringComparer.OrdinalIgnoreCase);

    public static ConnectorManifest? Find(string code) => ByCode.GetValueOrDefault(code);
}
