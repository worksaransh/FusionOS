# FusionOS — Project Status (deep check, 24 Dec 2026)

**Scope measured against:** an SAP alternative for Indian manufacturers and marketplace sellers
(the README positioning), benchmarked on SAP S/4HANA, Odoo, Tally and Unicommerce feature sets.

**Method:** source scan of every module (domain aggregates, API endpoints, frontend screens,
tests, migrations), feature-by-feature checks for ~60 key ERP capabilities, plus what was
verified running locally. Percentages are judgement-based estimates, not measured coverage.

> `docs/PROJECT_TRACKER.md` (last updated 5 Aug 2026, "~37%, never compiled") is out of date —
> the system now builds, migrates and runs, and much has been added since.

## Headline

| Measure | Estimate |
|---|---|
| **Feature completeness (weighted, all modules)** | **≈ 60%** (58% before the event-delivery fix) |
| Production readiness | ≈ 45% |
| Codebase size | 16 backend modules · ~610 API endpoints · 99 screens · 30 migrations |
| Automated tests | ~1,510 backend + 80 frontend, all passing on the modules touched recently |

### ✅ Fixed 24 Dec: cross-module automation now runs without Kafka

The 20 event flows between modules (goods receipt → stock/QC/AP, dispatch → stock/QC/demand,
invoice/credit note → AR + GL, payroll → GL, work order → stock/QC, approvals, etc.) only ran
through Kafka, which a single install does not run. They are now delivered **in-process by
default** (`EventBus:Transport`, set to `Kafka` in docker-compose.yml for scaled-out setups).
Failing events are retried and parked after 5 attempts instead of blocking the queue.

Also fixed: the duplicate-protection ledger (ProcessedIntegrationEvents) was silently not
working in any module (last-registered module's store won), so a retried event could post twice.

Still needed for GL postings: set the default AR / revenue / AP accounts in Finance settings —
without them invoices post to the AR subledger but not the journal.

## Module-by-module

| Area | % | Done | Main gaps |
|---|---|---|---|
| **Core platform** (auth, RBAC, companies, users, approvals, audit, notifications, settings) | 75% | JWT auth + refresh, RBAC + permission gating, SoD rules, generic approval engine, audit log, comments/documents, feature flags, email (SendGrid), dark mode, Ctrl+K palette, SAP-style tcode bar, grouped sidebar | 2FA flag only (no TOTP flow), no SSO, no i18n/Hindi, no real-time (SignalR), branches/departments thin |
| **Finance** (FI/CO) | 70% | CoA, journal entries, recurring JEs, AP/AR, bank accounts + statement matching, budgets, cost centres, fixed assets + depreciation, multi-currency, periods/close, intercompany rules, TDS/withholding, P&L, balance sheet, cash flow, trial balance, AR/AP aging | GL auto-posting blocked by Kafka issue; no vendor invoice entry (MIRO), no multi-book, no consolidation |
| **Sales** (SD) | 80% | Customers, quotations, sales orders (VA01), invoices (VF01), dispatch, credit notes, returns, price lists, discount tiers, commissions, ATP check, customer portal users, channel-order import, e-way bill | Stock/GL effects need event fix; no pricing condition technique, no rebates |
| **Procurement** (MM-Purchasing) | 65% | Suppliers, POs (ME21N), RFQs, contracts, supplier ratings, vendor returns, price history, PO approvals | **No purchase requisitions**, no vendor invoice/MIRO screen, 3-way match only via events |
| **Inventory** | 80% | Products, variants/attributes, stock ledger, FIFO + weighted-average costing, batches, serial numbers, reservations/ATP, transfers, barcodes, channel SKU mapping, stock valuation | **No reorder point / auto-replenishment**, stock movements from other modules need event fix |
| **Warehouse** (WM) | 70% | Warehouses/zones/racks/shelves/bins, goods receipt (MIGO), putaway, pick lists, packing, cycle counts | No wave picking, no LPN/handling units, no mobile scanning app |
| **Manufacturing** (PP) | 35% | BOMs, routings, work centres, machines, work orders with material issue/return, scrap/yield | **No MRP run, no capacity planning, no production costing/variance, no job cards/shop-floor confirmation** |
| **Quality** (QM) | 60% | Inspection plans, inspections, NCRs, CAPA, deviations, quality holds, audits, calibrations, certificates | Auto-inspection triggers need event fix; no SPC charts |
| **Maintenance** (PM) | 50% | Assets, requests, schedules (preventive), checklists, meter readings, technician/downtime | Spare-parts stock link needs event fix; no MTBF/MTTR analytics |
| **HRMS / Payroll** | 30% | Employees, attendance, leave + balances, onboarding, basic payroll (gross only) | **No PF/ESI/PT/TDS on salary, no payslips, no recruitment, no appraisals** |
| **CRM** | 55% | Leads, opportunities, pipeline, accounts, contacts, activities, campaigns, tasks, tags | No forecasting, no email/WhatsApp integration |
| **Reports / BI / Dashboard** | 30% | Canned reports, KPI definitions + snapshots, dashboard cards, CSV/XLSX export on tables | **No charts on dashboards, no custom report builder** |
| **India compliance** | 65% | GST tax rates, GSTR-1 export, GSTR-3B summary, e-invoice IRN client, e-way bill, TDS, HSN codes | No GSP connector live, no GSTR-2B reconciliation, no payroll statutory |
| **Integrations / Connector library** | 55% | Connector SDK (vault, sync engine, retries, dead-letter, webhooks), library UI + wizard, **Shopify, WooCommerce, Amazon, Flipkart orders → sales orders**, stock push to Shopify/WooCommerce, SAP data import, marketplace file import | Amazon/Flipkart untested with real keys; stock push for Amazon/Flipkart; ~50 planned connectors (Razorpay, Shiprocket, Tally, GSP, WhatsApp, banks) |
| **AI** | 25% | Copilot, OCR jobs, demand history, recommendations, AI search | Forecasting models not real ML yet |
| **Mobile** | 15% | Installable PWA (manifest + service worker), responsive layouts | No native/offline scanning app |
| **SaaS billing / plugins** | 30% | Plans, subscriptions, usage, plan-module entitlements; plugin catalogue | No payment gateway for subscriptions, no plugin runtime |

## Production readiness (≈ 40%)

| Item | Status |
|---|---|
| Builds, migrations run on start, runs locally + over Wi‑Fi | ✅ |
| Docker (backend, frontend, compose, on-prem compose) | ✅ files exist |
| CI/CD + CodeQL + security scan workflows | ✅ files exist (not checked recently) |
| Secrets: encrypted connector vault, git-ignored local credentials | ✅ |
| Event delivery without Kafka | ✅ in-process by default (fixed 24 Dec) |
| Database backups / restore tooling | ❌ none in repo (DR doc only) |
| Monitoring / alerting | ⚠️ partial |
| Load / performance testing | ❌ |
| Frontend type-check clean | ⚠️ unused-import errors in older pages |
| Pushed to GitHub (luxor remote) | ❌ waiting on collaborator access |

## Recommended order of next work

1. ~~In-process event delivery~~ ✅ done — next: configure Finance default accounts so invoices also post journals.
2. **Purchase requisition + vendor invoice (MIRO)** → completes procure-to-pay.
3. **MRP run + reorder points** → core manufacturing planning.
4. **Payroll statutory (PF/ESI/PT/TDS) + payslips** → usable HR for Indian companies.
5. **Dashboard charts + report builder**.
6. Wave 2 connectors: Razorpay, Shiprocket/Delhivery, Tally export, GSP e-invoice live.
7. Backups, monitoring, i18n (Hindi), 2FA.
