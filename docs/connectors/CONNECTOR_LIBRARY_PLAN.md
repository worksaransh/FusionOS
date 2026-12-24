# FusionOS Connector Library — Build Plan

**Goal:** one connector library through which FusionOS talks to every app an Indian manufacturer / trader / marketplace seller uses — marketplaces, shipping, payments, banks, GST portals, accounting, ERP (including SAP during migration), CRM, messaging, storage and devices — built on one SDK so each new connector is days, not weeks.

Status: **plan** (22 Dec 2026). Builds on the existing Integration Hub module.

---

## 1. Where we are today

| Exists (Integration Hub) | Limitation for a full library |
|---|---|
| `IntegrationConnector` catalogue rows, created per company by hand | No code-defined manifest; every company re-creates the same catalogue |
| `ConnectorConnection` + `CredentialReference` (name of an env var) | Secrets only in server env vars — a tenant cannot connect an app from the UI; no OAuth; no per-tenant encryption |
| `IConnectorSyncAdapter.SyncAsync()` → `ConnectorSyncResult` | Pull-only, one generic "sync"; no push (stock, price, listing, fulfilment), no streams |
| `ConnectorSyncRun` (status, records, error) | No cursor / incremental state, no retry, no rate limiting, no per-record log |
| Adapters: Shopify, Razorpay, Stripe, Shiprocket, Delhivery, ONDC | Only Shopify raises a domain event (`ShopifyOrderSynced` — provider-specific) |
| Webhooks: Razorpay (hex HMAC), Stripe (timestamped signature) | Per-provider controller actions; no generic gateway |
| Already built elsewhere: channel SKU mapping, channel order import, GST setup, GSTR-1/e-way bill JSON, SAP file import | File-based today — connectors make them live |

---

## 2. Target architecture

```
                    Connector Library UI (catalogue → connect wizard → health dashboard → logs)
                                             │
 ┌───────────────────────────────────────────┼──────────────────────────────────────────────┐
 │ Integration Hub                           ▼                                              │
 │  Connector Registry (code manifests) ── Connection (tenant) ── Credential Vault (encrypted)│
 │        │                                     │                    └─ OAuth2 / API key / basic / cert
 │        ▼                                     ▼                                           │
 │  Capability adapters ◄── Sync Engine (jobs, streams, cursors, retry, rate limit, DLQ)    │
 │        │                     ▲                                                           │
 │        │              Webhook Gateway (/webhooks/{provider}/{connectionId}, verifiers)   │
 │        ▼                                                                                 │
 │  Canonical models (Order, StockLevel, Listing, Shipment, Settlement, Invoice, Voucher…)   │
 └────────┬──────────────────────────────────────────────────────────────────────────────────┘
          │ MediatR commands / Kafka integration events (existing outbox)
          ▼
 Sales · Inventory · Warehouse · Finance · GST · CRM · HRMS  (existing modules)
```

### 2.1 Connector manifest (code, one per connector)
```csharp
public sealed record ConnectorManifest(
    string Code,                    // "shopify", "amazon-sp-api", "gsp-cleartax"
    string Name, ConnectorCategory Category, string Vendor,
    AuthScheme Auth,                // OAuth2, ApiKey, Basic, ClientCredentials, Certificate, None(file)
    IReadOnlyList<ConfigField> Config,      // shop domain, marketplace id, GSTIN, warehouse map…
    IReadOnlyList<Capability> Capabilities, // what it can do (below)
    IReadOnlyList<string> WebhookTopics,
    RateLimit RateLimit,            // e.g. Shopify GraphQL cost bucket, SP-API per-operation
    string DocsUrl, ConnectorMaturity Maturity); // Planned / Beta / GA
```
Registry seeds the catalogue for every company automatically (replaces hand-created rows; existing rows map by `Provider`).

### 2.2 Capability interfaces (replace the single `SyncAsync`)

| Capability | Interface (sketch) | FusionOS target |
|---|---|---|
| Orders in | `IOrderSource.PullOrdersAsync(cursor)` | `ImportChannelOrdersCommand` (already idempotent) |
| Order status out | `IOrderStatusTarget.AcknowledgeAsync / CancelAsync` | marketplace order states |
| Stock out | `IInventoryTarget.PushStockAsync(levels)` | stock on hand − reservations, per mapped SKU & location |
| Catalogue / price out | `ICatalogTarget.UpsertListingsAsync / PushPricesAsync` | channel listings (SKU mapping) |
| Fulfilment | `IFulfilmentProvider.CreateShipment / Label / Track / Cancel` | Dispatches, pick lists |
| Settlements in | `ISettlementSource.PullSettlementsAsync` | payment reconciliation (new) |
| Payments in | `IPaymentSource.PullPayments / Refunds` | Receivables |
| Bank | `IBankFeed.PullStatement / InitiatePayout` | bank statement lines |
| GST | `IEInvoiceProvider (IRN gen/cancel)`, `IEwayBillProvider`, `IGstReturnProvider (GSTR-1 save/file, 2B/IMS fetch)` , `IGstinLookup` | GST screens |
| Accounting | `IVoucherTarget.PushVouchers`, `ILedgerSource` | Finance (Tally/Zoho/QuickBooks) |
| Master data | `IMasterDataSource/Target` (items, parties, plants) | SAP coexistence, migrations |
| Leads | `ILeadSource.PullLeads` | CRM leads |
| Messaging | `IMessageSender.Send(template, to, vars)` | notifications, order updates |
| Files | `IFileStore`, `IFileDrop (SFTP/CSV)` | documents, scheduled exports |
| Webhooks | `IWebhookVerifier`, `IWebhookHandler(topic)` | push instead of polling |

Connectors implement only the capabilities they support; the UI and the sync engine read them from the manifest.

### 2.3 Canonical models
Reuse what exists (`ChannelOrderInput`, `ChannelListingInput`) and add `CanonicalStockLevel`, `CanonicalShipment`, `CanonicalSettlement` (payout, commission, fees, TCS/TDS, returns), `CanonicalVoucher`, `CanonicalLead`, `CanonicalParty`, `CanonicalItem`. Provider-specific raw payload kept (compressed JSON) on the sync log for audits.

### 2.4 Sync engine
- **Streams per connection** (orders, stock, prices, settlements…) each with a **cursor** (`updated_at`, page token, report id) stored in a new `connector_stream_state` table.
- **Scheduling**: per stream interval (e.g. orders 5 min, settlements daily) + on-demand + webhook-triggered.
- **Reliability**: exponential back-off retries, **token-bucket rate limiter per connection** honouring provider limits/headers, **idempotency keys** (channel order id, shipment AWB, IRN), **dead-letter** queue with "retry" in the UI.
- **Per-record sync log** (`connector_sync_items`: entity, external id, FusionOS id, status, error, payload ref) — powers the health dashboard and support.
- Outbound pushes triggered by existing domain events (e.g. `StockAdjusted`, `GoodsReceived`, `InvoiceIssued`) via the outbox → Kafka.

### 2.5 Credential vault & auth
- New `connector_credentials` table: secret values **encrypted at rest (AES-256-GCM)** with a master key from KMS / environment, per tenant; never returned by any API, never logged.
- **OAuth2 framework**: authorize redirect, state/PKCE, token exchange, **automatic refresh**, revoke on disconnect. Needed for Shopify (public app), Amazon (Login with Amazon), Zoho, Google, Microsoft, HubSpot, Salesforce, QuickBooks, Xero.
- Keep `CredentialReference` (env var) as a fallback for on-prem installs.
- Least-privilege scopes per capability; **Amazon Restricted Data Token** for buyer PII; PII minimisation for India's **DPDP Act 2023**.

### 2.6 Webhook gateway
Single route `POST /api/v1/integration-hub/webhooks/{provider}/{connectionId}` → provider `IWebhookVerifier` (Shopify base64 HMAC-SHA256, Razorpay hex HMAC, Stripe timestamp scheme, Amazon SQS/EventBridge notifications) → enqueue → handler. Existing Razorpay/Stripe endpoints move behind it.

### 2.7 Connector Library UI
1. **Catalogue**: cards by category, search, "Installed", maturity badge (GA/Beta/Planned).
2. **Connect wizard**: auth (OAuth button or keys) → config (shop, GSTIN, warehouse/location mapping) → **Test connection** → choose streams & schedule.
3. **Connection dashboard**: last run per stream, records in/out, errors, retry DLQ, pause/resume, disconnect.
4. **Logs**: per record with link to the FusionOS document (sales order, shipment, IRN…).
5. Mapping screens reused: SKU mapping, warehouse ↔ location, ledger ↔ GL account, status mapping.

### 2.8 Testing & quality
- Contract tests per connector against **recorded fixtures** (WireMock.Net) + provider sandboxes (Shopify dev store, Amazon SP-API sandbox, Razorpay test mode, NIC e-invoice sandbox, GSP sandboxes).
- A shared conformance test suite every capability adapter must pass (pagination, cursor resume, rate-limit back-off, idempotency, error mapping).
- Synthetic monitoring of GA connectors (daily "test connection").

---

## 3. Connector catalogue (India-first)

Legend — **Wave**: 1 (next), 2, 3, 4 · **API**: ✅ public API · 🔒 partner/approval required · 📄 file/report based · ⚙️ local/device · **Exists**: adapter already in repo.

### 3.1 Marketplaces & storefronts
| Connector | API | Capabilities | Wave | Notes |
|---|---|---|---|---|
| Shopify | ✅ GraphQL Admin + webhooks | orders, stock, prices, listings, fulfilment, refunds | 1 | **Exists** (orders REST) → upgrade to GraphQL, OAuth app |
| Amazon (SP-API, India) | ✅ (developer registration) | orders, stock, prices, listings feed, settlement reports, returns | 1 | LWA OAuth; RDT for PII |
| Flipkart Seller API | ✅ (seller registration) | orders, stock, prices, shipments/labels, returns | 1 | |
| WooCommerce | ✅ REST keys | orders, stock, prices, products | 1 | |
| Meesho | 🔒/📄 | orders, stock, prices | 2 | Supplier-panel files today (already supported by order import) |
| Myntra, Ajio, JioMart, Nykaa, Tata CLiQ | 🔒 | orders, stock | 3 | Partner onboarding; file import as fallback |
| ONDC | ✅ (Beckn) | catalogue, orders | 2 | **Exists** (adapter) |
| Magento / Adobe Commerce, BigCommerce, Wix, Dukaan | ✅ | orders, stock, products | 3 | |
| Unicommerce, EasyEcom, Vinculum | ✅ | orders, inventory, items | 2 | For sellers keeping their OMS during migration |

### 3.2 Shipping & logistics
| Connector | API | Capabilities | Wave | Notes |
|---|---|---|---|---|
| Shiprocket | ✅ | rates, create shipment, AWB/label, pickup, tracking, NDR | 1 | **Exists** (tracking) → full fulfilment |
| Delhivery | ✅ | as above | 1 | **Exists** |
| Blue Dart, DTDC, Xpressbees, Ecom Express, Shadowfax, Ekart | ✅/🔒 | create shipment, label, tracking | 2 | |
| NimbusPost, ClickPost (aggregators) | ✅ | multi-carrier | 2 | |
| Porter / Dunzo-type hyperlocal | ✅ | on-demand pickup | 3 | |

### 3.3 Payments & settlements
| Connector | API | Capabilities | Wave | Notes |
|---|---|---|---|---|
| Razorpay | ✅ + webhooks | payments, refunds, **settlements**, payment links | 1 | **Exists** (payments) → settlements & links |
| Amazon / Flipkart settlement reports | ✅ reports | payouts, commission, fees, TCS/TDS, returns | 1 | Feeds **marketplace payment reconciliation** |
| Cashfree, PayU, PhonePe PG, Paytm PG, CCAvenue | ✅ | payments, refunds, settlements | 2 | |
| Stripe | ✅ + webhooks | payments (exports) | 2 | **Exists** |

### 3.4 Banking
| Connector | API | Capabilities | Wave |
|---|---|---|---|
| Bank statement import (CSV, Excel, MT940, CAMT.053) | 📄 | statement lines | 1 |
| Account Aggregator (via Setu / Finvu / OneMoney) | ✅ (FIU licence/partner) | consented statement fetch | 3 |
| Corporate banking APIs (ICICI CIB, HDFC, Axis, Kotak), RazorpayX | 🔒 | balances, statements, payouts | 3 |

### 3.5 GST & compliance
| Connector | API | Capabilities | Wave | Notes |
|---|---|---|---|---|
| E-invoice IRP via GSP (e.g. ClearTax, Masters India, IRIS, Cygnet) | ✅ (GSP contract) | IRN generate/cancel, signed QR | 1 | Mandatory > ₹5 cr; 30-day limit ≥ ₹10 cr |
| NIC e-invoice direct API | ✅ (large taxpayers) | same | 2 | |
| E-way bill API (NIC via GSP) | ✅ | generate, update Part-B, cancel, extend | 1 | Today: JSON download |
| GST returns via GSP/ASP | ✅ | GSTR-1 save/file, GSTR-2B fetch, **IMS** accept/reject, GSTR-3B | 2 | Today: GSTR-1 JSON download |
| GSTIN verification | ✅ | name, status, address | 1 | Validates customers/suppliers |
| TDS/TCS (marketplace TCS credit) | 📄 | reconciliation from settlement + 26AS | 3 | |

### 3.6 Accounting & ERP (coexistence and migration)
| Connector | API | Capabilities | Wave | Notes |
|---|---|---|---|---|
| Tally Prime | ⚙️ XML over HTTP (port 9000) / TDL | push vouchers, ledgers, items; pull masters | 2 | Huge India install base — run Tally alongside |
| SAP S/4HANA | ✅ OData / SOAP | masters, POs, SOs, stock, deliveries | 3 | Live coexistence during phased migration |
| SAP ECC | ⚙️ RFC/BAPI/IDoc (SAP .NET Connector) | same | 3 | Licence/connector per customer |
| SAP file import (LSMW-style) | 📄 | materials, vendors, customers, plants, GL, stock, open POs/SOs | — | **Done** |
| Zoho Books, QuickBooks Online, Xero | ✅ OAuth | vouchers, parties, items | 3 | |
| Odoo, ERPNext, Dynamics 365 BC, NetSuite | ✅ | masters, transactions | 3 | Migration-in + coexistence |
| Busy, Marg | 📄 | masters & vouchers via export files | 3 | |

### 3.7 CRM, leads & marketing
| Connector | API | Capabilities | Wave |
|---|---|---|---|
| IndiaMART lead manager, TradeIndia, JustDial | ✅ | pull leads | 2 |
| Meta Lead Ads, Google Ads lead forms | ✅ OAuth | pull leads | 2 |
| HubSpot, Salesforce, Zoho CRM, LeadSquared | ✅ OAuth | contacts, deals, activities sync | 3 |

### 3.8 Messaging & email
| Connector | API | Capabilities | Wave | Notes |
|---|---|---|---|---|
| WhatsApp Business Cloud API (Meta) | ✅ | template messages (order, dispatch, payment reminders), inbound | 2 | Or BSPs: Gupshup, Interakt, AiSensy |
| SMS (MSG91, Twilio, Gupshup) | ✅ | transactional SMS | 2 | DLT template registration (TRAI) |
| Email (SMTP, Amazon SES, SendGrid, Gmail / Microsoft Graph) | ✅ | send invoices, POs, statements | 1 | |
| Slack, Microsoft Teams | ✅ | alerts, approvals | 3 | |

### 3.9 Files, data & productivity
| Connector | API | Capabilities | Wave |
|---|---|---|---|
| SFTP / FTP scheduled CSV-Excel import/export | ⚙️ | any entity | 1 |
| Google Drive, OneDrive/SharePoint, Dropbox, S3 | ✅ | document storage, report drops | 2 |
| Google Sheets | ✅ | live import/export | 2 |
| Power BI, Metabase, BigQuery/Snowflake export | ✅ | analytics feed | 3 |

### 3.10 HR, payroll & devices
| Connector | API | Capabilities | Wave |
|---|---|---|---|
| Biometric attendance (ZKTeco, eSSL, Matrix) | ⚙️ SDK / push | punches → attendance | 3 |
| EPFO ECR, ESIC, PT challan files | 📄 | statutory return files | 3 |
| greytHR, Keka, Darwinbox | ✅/🔒 | employees, attendance, payroll journals | 3 |
| Label printers (Zebra ZPL, TSC), weighing scales, barcode scanners | ⚙️ | print labels, read weight/scans | 2 |
| CCTV / packing-station video (VMS) | ⚙️ | order-tagged clips for claims | 3 |

### 3.11 Platform / generic
| Connector | Capabilities | Wave |
|---|---|---|
| Outgoing webhooks (subscribe to FusionOS events) | push any domain event to any URL, signed | 2 |
| Zapier / Make / n8n app | triggers & actions for no-code automation | 3 |
| Generic REST connector builder (no-code: auth, endpoint, mapping) | long-tail apps without a native connector | 4 |
| EDI (X12 / EDIFACT) | big-box retail & export customers | 4 |
| Public API + developer SDK, third-party connectors listed in Marketplace module | partners build connectors | 4 |

---

## 4. Build waves

| Wave | Scope | Outcome | Rough effort* |
|---|---|---|---|
| **0 — Foundation** | Manifest registry; capability interfaces; credential vault (AES-GCM) + OAuth2 framework; sync engine (streams, cursors, retry, rate limit, DLQ, item log); webhook gateway; Connector Library UI (catalogue, wizard, dashboard, logs); conformance test kit; migrate the 6 existing adapters | Any connector can be added on the SDK | 4–5 weeks |
| **1 — Sell & comply** | Shopify (full), Amazon SP-API, Flipkart, WooCommerce; Shiprocket + Delhivery full fulfilment; Razorpay settlements + Amazon/Flipkart settlement reports → **payment reconciliation**; GSP e-invoice (IRN) + e-way bill API + GSTIN lookup; email; SFTP/CSV; bank statement import | Live omnichannel selling, live GST documents, reconciled payouts | 6–8 weeks |
| **2 — Run the business** | Tally sync; GST returns via GSP (GSTR-1 file, 2B/IMS, 3B); WhatsApp + SMS; IndiaMART/Meta leads; more couriers & PGs; Unicommerce/EasyEcom/ONDC; outgoing webhooks; Google Drive/Sheets; label printers | Replaces Tally-side work, automates customer comms | 6–8 weeks |
| **3 — Enterprise & migration** | SAP S/4 OData + ECC RFC coexistence; Zoho/QuickBooks/Xero/Odoo/ERPNext/BC/NetSuite; CRM sync; Myntra/Ajio/JioMart/Nykaa (as access is granted); Account Aggregator & bank APIs; biometric & statutory HR files; BI export | Phased SAP replacement with zero big-bang cut-over | 8–10 weeks |
| **4 — Ecosystem** | No-code REST connector builder; Zapier/Make/n8n app; EDI; public developer SDK + third-party connectors in Marketplace | Long tail covered by partners/customers | ongoing |

\*Effort for one experienced full-stack developer per wave stream; waves 1–3 parallelise well once Wave 0 is done.

### Definition of done for every connector
1. Manifest with capabilities, config schema, rate limits and docs link.
2. Auth via vault/OAuth — no secret in env vars for SaaS tenants.
3. Passes the shared conformance suite + its own fixture tests; sandbox-verified.
4. Idempotent writes; cursor resume after crash; DLQ retry works.
5. Health dashboard shows per-stream status; errors are human-readable (no secrets).
6. Mapping screens covered (SKU, location, ledger, status).
7. Admin guide page: how to get keys/approval, scopes, limits.

---

## 5. Risks & decisions needed

| Topic | Risk / decision |
|---|---|
| Partner-only marketplaces (Myntra, Ajio, Nykaa, Meesho) | API access needs commercial approval — keep file-based import as fallback (already built). |
| GSP choice | E-invoice/e-way bill/returns need a GSP contract (cost per IRN/return). Decide one GSP first, abstract behind `IEInvoiceProvider` so it can be swapped. |
| SAP ECC live link | RFC needs SAP .NET Connector and customer SAP licence terms; prefer OData (S/4) or file/IDoc where possible. |
| Buyer PII | Marketplace PII rules (Amazon RDT, retention limits) + DPDP Act: store only what fulfilment needs, purge on schedule. |
| Secrets | Master key management (KMS vs env) for on-prem vs SaaS. |
| Plan gating | Integration Hub is a plan-gated module (`PlanEntitlementBehavior`) — decide which connectors are in which billing tier. |

---

## 6. First steps (Wave 0, in order)
1. `ConnectorManifest` + registry; seed catalogue from manifests; map existing `IntegrationConnector` rows.
2. Capability interfaces + canonical models; adapt the 6 existing adapters (no behaviour change).
3. `connector_credentials` (encrypted) + OAuth2 service; UI "Connect" wizard.
4. Sync engine tables (`connector_stream_state`, `connector_sync_items`) + scheduler + retry/rate-limit/DLQ.
5. Generic webhook gateway; move Razorpay/Stripe verifiers behind it; add Shopify verifier.
6. Connector Library UI (catalogue → wizard → dashboard → logs).
7. Conformance test kit with WireMock fixtures.
8. Pilot end-to-end on **Shopify** (orders in → sales orders, stock out, fulfilment back) to prove the SDK before Wave 1.
