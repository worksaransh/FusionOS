# SAP & alternatives — market research (India)

Collected **22 Dec 2026** in Chrome from vendor pricing pages, SAP's support portal and Indian partner/tax sources. Every figure, its source URL and its screenshot are in [`erp-market-data.csv`](erp-market-data.csv); screenshots are in [`screenshots/`](screenshots/).

**Source types:** *Official* = the vendor's own page. *Third-party* = partner, reseller or tax-advisor pages / search summaries — treat as estimates and verify before quoting.

## 1. SAP

| Item | Figure | Source | Screenshot |
|---|---|---|---|
| SAP ECC 6.0 mainstream maintenance | Ends **31 Dec 2027** | Official (support.sap.com) | [03](screenshots/03-sap-support-strategy-2027.jpg), [04](screenshots/04-sap-maintenance-2027-2030-2040.jpg) |
| Extended maintenance | 2028–2030, **+2 percentage points** on maintenance basis | Official | [04](screenshots/04-sap-maintenance-2027-2030-2040.jpg) |
| S/4HANA innovation commitment | Until **2040** | Official | [04](screenshots/04-sap-maintenance-2027-2030-2040.jpg) |
| S/4HANA Cloud / Business One price | Quote only (not published) | Official | [02](screenshots/02-sap-s4hana-cloud.jpg), [01](screenshots/01-sap-business-one.jpg) |
| Business One — Professional user | ≈ ₹1,59,905 one-time | Third-party (partner) | [05](screenshots/05-sap-business-one-price-india.jpg) |
| Business One — Limited / Starter user | ≈ ₹82,914 / ₹67,515 one-time | Third-party (partner) | [05](screenshots/05-sap-business-one-price-india.jpg) |
| Business One — subscription | ≈ ₹7,500–7,999 per user/month | Third-party (partner) | [05](screenshots/05-sap-business-one-price-india.jpg) |

## 2. ERP alternatives

| Product | Price (India) | Source | Screenshot |
|---|---|---|---|
| **Dynamics 365 Business Central** | Essentials ₹6,655 · Premium ₹9,150 · Team Members ₹665 per user/month (yearly, + GST) | Official | [06](screenshots/06-microsoft-business-central-pricing.jpg) |
| **Odoo** | Yearly: Standard ₹725 (₹580 yr-1) · Custom ₹1,350 (₹1,080 yr-1). Monthly: ₹950 (₹760) · ₹1,690 (₹1,350). One app free. Light user ₹195 | Official | [07](screenshots/07-odoo-pricing-yearly.jpg), [08](screenshots/08-odoo-pricing-monthly.jpg) |
| **ERPNext (Frappe Cloud)** | Open source; hosting from ₹820/month (site) or ₹3,600/month (server) | Official | [09](screenshots/09-frappe-erpnext-cloud-pricing.jpg) |
| **Oracle NetSuite** | ≈ $999–5,000/month platform + $99–199/user/month; India implementation ≈ ₹20–25 lakh+ | Third-party estimate | [17](screenshots/17-netsuite-pricing-estimates.jpg) |
| **Zoho Books** | Standard ₹749 · Professional ₹1,499 · Premium ₹2,999 · **Elite ₹4,999** (warehouses, batches, serials, Amazon/Etsy, 2 Shopify stores) · Ultimate ₹7,999 per org/month (yearly) | Official | [10](screenshots/10-zoho-books-pricing.jpg), [11](screenshots/11-zoho-books-elite-ultimate.jpg) |
| **TallyPrime** | Silver ₹750/month · ₹8,100/year · ₹22,500 lifetime. Gold ₹2,250/month · ₹24,300/year · ₹67,500 lifetime (+18% GST) | Official | [12](screenshots/12-tallyprime-silver.jpg), [13](screenshots/13-tallyprime-gold.jpg) |

## 3. Marketplace / order management (Unicommerce-type)

| Product | Plans | Notable features | Screenshot |
|---|---|---|---|
| **Unicommerce** | Standard / Professional / Enterprise — quote only | Payment reconciliation, packing video (VMS), barcoding, inward logistics, ERP integration (Enterprise) | [14](screenshots/14-unicommerce-plans.jpg) |
| **EasyEcom** | Starter / Growth / Enterprise — priced by order volume | Unlimited channels, inventory sync, Tally sync; add-ons **EasyReco** (payout reconciliation, "1–4% revenue leak") and **EasyVMS** (order-linked video) | [15](screenshots/15-easyecom-plans.jpg), [16](screenshots/16-easyecom-addons-reco-vms.jpg) |

## 4. GST rules that buyers will test (third-party summaries — verify on CBIC/GSTN)

- E-invoicing mandatory above **₹5 crore** AATO (any year since 2017-18).
- **30-day** IRP reporting limit for AATO **≥ ₹10 crore** (since 1 Apr 2025).
- RCM self-invoices to be e-invoiced from **1 Jan 2027** (the notification number differs between summaries — check CBIC).
- **GSTR-3B** output tax is auto-filled from GSTR-1 and locked; corrections go through **GSTR-1A**.
- **IMS** (Invoice Management System): accept / reject / pending on supplier invoices decides GSTR-2B ITC.

Screenshot: [18](screenshots/18-gst-einvoice-gstr3b-ims-rules.jpg)

## 5. What this means for FusionOS

| Priority | Build | Why (evidence above) |
|---|---|---|
| 1 | GSTR-3B + IMS + GSTR-2B reconciliation | Every Indian competitor (Tally, Zoho, ERPNext) has it; 3B is now locked to GSTR-1 |
| 2 | Live e-invoice (IRN) through an IRP/GSP API | Mandatory > ₹5 cr; 30-day limit ≥ ₹10 cr |
| 3 | Marketplace payment reconciliation | Unicommerce & EasyEcom sell it; "1–4% revenue leak" |
| 4 | Live Shopify/Amazon sync | Business Central (Shopify connector) and Zoho Elite have it |
| 5 | Invoice numbering series, CDNR / GSTR-1A | Basic GST hygiene |
| 6 | Barcode scanning, packing video, handheld picking | Unicommerce / EasyEcom warehouse features |
| 7 | Indian payroll statutory (PF/ESI/PT/TDS) | Frappe HR, Zoho, Tally |

**Price positioning:** between Odoo (₹725/user) and Business Central (₹6,655/user) — e.g. ₹1,500–2,500 per user/month or a self-hosted licence — versus SAP Business One at ≈ ₹1.6 lakh per user up front.
