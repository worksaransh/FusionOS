"""Create job roles with scoped permissions, plus one login per role, in a local FusionOS company.

Usage (backend must be running):
    python scripts/seed-role-accounts.py [--company <companyId>] [--api http://localhost:5000]

Signs in as the admin in .local-admin-credentials.txt, then for every role below:
  1. creates the role if it is missing and sets its permissions (re-running updates them),
  2. registers <slug>@fusionos.local with a random password (kept if already issued),
  3. assigns the user to the role.
Passwords are written ONLY to .local-role-accounts.txt (git-ignored) and never printed.
Registration is limited to 10 per hour per IP; if a run reports 429, restart the backend
(limits are in memory) or wait, then run again - finished accounts are kept.
"""
import argparse
import json
import secrets
import string
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ADMIN_FILE = ROOT / ".local-admin-credentials.txt"
OUT_FILE = ROOT / ".local-role-accounts.txt"
DEFAULT_COMPANY = "96cd418e-fdef-4dc8-bd87-78877ead0ce7"  # FusionOS Local
DOMAIN = "fusionos.local"


def api(base, method, path, body=None, token=None):
    time.sleep(0.15)  # stay under the API's 10 requests/second limit
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, method=method, data=data, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            text = r.read().decode()
            return r.status, (json.loads(text) if text else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]


def items(payload):
    if isinstance(payload, dict):
        for key in ("data", "items", "users", "roles"):
            if isinstance(payload.get(key), list):
                return payload[key]
    return payload if isinstance(payload, list) else []


# ---------------------------------------------------------------- role design
def build_roles(all_codes):
    codes = set(all_codes)

    def action(c):
        return c.rsplit(".", 1)[1]

    def module(m):
        return {c for c in codes if c.startswith(m + ".")}

    def reads(*mods):
        mods = mods or tuple({c.split(".")[0] for c in codes})
        return {c for c in codes if c.split(".")[0] in mods and action(c) == "read"}

    def pick(m, *names):
        """pick('sales', 'invoice.read', 'quotation.*') -> matching codes in module m."""
        out = set()
        for n in names:
            if n.endswith(".*"):
                out |= {c for c in module(m) if c[len(m) + 1:].startswith(n[:-1])}
            elif f"{m}.{n}" in codes:
                out.add(f"{m}.{n}")
        return out

    base = (
        pick("core", "company.read", "branch.read", "department.read", "notification.read", "comment.read",
             "comment.create", "document.read", "document.create", "search.read", "activity.read",
             "settings.read", "approval-request.read", "approval-request.create")
    )
    # Only roles that work with products, or with KPIs / AI, get these menus.
    product = pick("inventory", "product.read")
    insight = reads("bi") | pick("ai", "copilot.chat", "copilot.read", "search.query")
    approver = pick("core", "approval-request.decide")
    everything = codes - {c for c in module("billing") if action(c) != "read"} - {"core.company.deactivate"}

    roles = [
        ("Admin", "admin.ops", "Company administrator: everything except subscription billing and closing the company.",
         everything),
        ("Finance Manager", "finance.manager", "Full finance incl. posting journals, closing periods, payroll payout.",
         base | product | insight | approver | module("finance") | reads("finance", "sales", "procurement", "billing")
         | pick("hrms", "payroll.read", "payroll.approve", "payroll.mark-paid") | module("bi")
         | pick("ai", "report.*", "forecast.read") | pick("core", "audit.read")),
        ("Accountant", "accountant", "Day-to-day bookkeeping. Drafts journals; the Finance Manager posts them.",
         base | product | reads("finance") | pick("finance", "journal-entry.create", "receivable.record-payment",
                                         "payable.record-payment", "payable.record-charge",
                                         "bank-statement-line.create", "bank-statement-line.import",
                                         "bank-statement-line.reconcile", "withholding-tax-transaction.record")
         | pick("sales", "invoice.read", "credit-note.read", "customer.read")
         | pick("procurement", "purchase-order.read", "supplier.read")),
        ("Sales Manager", "sales.manager", "All of sales and CRM, pricing, discounts, commissions, approvals.",
         base | product | insight | approver | module("sales") | module("crm")
         | pick("inventory", "stock.read", "reservation.*") | pick("warehouse", "pick-list.read")
         | pick("ai", "forecast.*", "recommendation.*")),
        ("Sales Executive", "sales.exec", "Quotes, sales orders, customers and leads. Cannot issue invoices or set prices.",
         base | product | pick("sales", "customer.create", "customer.read", "customer.update", "quotation.*",
                     "sales-order.create", "sales-order.read", "dispatch.read", "invoice.read", "return.create",
                     "return.read", "price-list.read", "discount-rule.read", "commission-rate.read")
         | {c for c in module("crm") if action(c) in
            ("read", "create", "update", "qualify", "change-stage", "win", "lose", "complete")}
         | pick("inventory", "stock.read")),
        ("Purchase Manager", "purchase.manager", "All procurement incl. PO approval, RFQ award, contracts.",
         base | product | insight | approver | module("procurement") | pick("inventory", "stock.read", "costing.read")
         | pick("warehouse", "goods-receipt.read") | pick("finance", "payable.read")
         | pick("ai", "recommendation.read", "forecast.read")),
        ("Purchase Executive", "purchase.exec", "Raises RFQs and POs and submits them for approval.",
         base | product | reads("procurement") | pick("procurement", "purchase-order.create",
                                             "purchase-order.submit-for-approval", "rfq.create", "rfq.send",
                                             "rfq.submit-quote", "supplier.create", "supplier.update",
                                             "vendor-return.create")
         | pick("inventory", "stock.read")),
        ("Store Manager", "store.manager", "Inventory + warehouse in full, dispatch, vendor returns.",
         base | product | insight | approver | module("inventory") | module("warehouse") | pick("sales", "dispatch.*", "sales-order.read")
         | pick("procurement", "purchase-order.read", "vendor-return.*") | pick("quality", "quality-hold.read")),
        ("Warehouse Operator", "warehouse.operator", "Receive, put away, pick, pack, count and dispatch.",
         base | product | reads("warehouse") | pick("warehouse", "goods-receipt.create", "goods-receipt.confirm-putaway",
                                           "goods-receipt.suggest-putaway", "pick-list.record", "pick-list.pack",
                                           "package.create", "cycle-count.record")
         | pick("inventory", "stock.read", "batch.read", "serial.read", "reservation.read", "transfer.read")
         | pick("sales", "dispatch.read", "dispatch.create") | pick("procurement", "purchase-order.read")),
        ("Production Manager", "production.manager", "BOMs, routings, work orders, MRP, capacity.",
         base | product | insight | approver | module("manufacturing") | reads("inventory")
         | pick("quality", "inspection.read", "quality-hold.read") | pick("maintenance", "asset.read",
                                                                          "request.create", "request.read")),
        ("Production Supervisor", "production.supervisor", "Shop floor: runs operations, issues and returns material.",
         base | product | reads("manufacturing") | pick("manufacturing", "work-order.complete-operation",
                                               "work-order.issue-material", "work-order.return-material")
         | pick("inventory", "stock.read") | pick("maintenance", "request.create", "request.read")),
        ("Quality Manager", "quality.manager", "All quality incl. deviations, holds, CAPA closure.",
         base | product | insight | approver | module("quality") | reads("inventory") | pick("manufacturing", "work-order.read")
         | pick("procurement", "purchase-order.read", "supplier.read")),
        ("Quality Inspector", "quality.inspector", "Records inspections, NCRs, calibrations and audit findings.",
         base | product | reads("quality") | pick("quality", "inspection.create", "inspection.record",
                                         "non-conformance-report.create", "deviation.create",
                                         "calibration.record", "audit.record-finding", "coa.generate",
                                         "corrective-action.start")
         | pick("inventory", "stock.read")),
        ("Maintenance Manager", "maintenance.manager", "Assets, schedules, checklists, work requests.",
         base | product | insight | approver | module("maintenance") | pick("inventory", "stock.read")
         | pick("manufacturing", "machine.read", "work-center.read")),
        ("Maintenance Technician", "maintenance.tech", "Works maintenance requests, logs meters and spares.",
         base | product | reads("maintenance") | pick("maintenance", "request.create", "request.start", "request.complete",
                                             "meter-reading.record", "spare-part-usage.record")
         | pick("inventory", "stock.read")),
        ("HR Manager", "hr.manager", "Employees, attendance, leave approval, payroll preparation.",
         base | insight | approver | module("hrms") - pick("hrms", "payroll.mark-paid")
         | pick("core", "department.*")),
        ("HR Executive", "hr.exec", "Maintains employee records, attendance and leave requests.",
         base | reads("hrms") - pick("hrms", "payroll.read")
         | pick("hrms", "employee.create", "employee.update", "attendance.record", "attendance.update",
                "leave-request.create", "onboarding.complete-task", "offboarding.complete-task")),
        ("CRM Executive", "crm.exec", "Leads, contacts, opportunities and campaigns.",
         base | product | module("crm") - {c for c in module("crm") if action(c) == "deactivate"}
         | pick("sales", "customer.read", "quotation.read")),
        ("IT Admin", "it.admin", "Users, roles, settings, integrations and plugins. No business data entry.",
         base | module("integration_hub") | module("marketplace")
         | pick("core", "settings.*", "feature-flag.*", "user.*", "role.manage", "audit.read", "sod-rule.*",
                "branch.*", "department.*") | reads("billing")),
        ("Auditor (Read-only)", "auditor", "Read access to every module plus the audit log. Cannot change anything.",
         base | insight | reads() | pick("core", "audit.read")),
        ("Employee (Self-service)", "employee", "Own leave and attendance only.",
         base | pick("hrms", "leave-request.create", "leave-request.read", "leave-balance.read",
                     "attendance.read")),
    ]
    return [(name, slug, desc, sorted(p & codes)) for name, slug, desc, p in roles]


# ----------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--company", default=DEFAULT_COMPANY)
    ap.add_argument("--api", default="http://localhost:5000")
    args = ap.parse_args()
    base, company = args.api.rstrip("/") + "/api/v1", args.company
    sys.stdout.reconfigure(encoding="utf-8")

    admin = dict(l.split(":", 1) for l in ADMIN_FILE.read_text(encoding="utf-8").splitlines() if ":" in l)
    s, auth = api(base, "POST", "/core/auth/login", {"email": admin["email"].strip(),
                                                     "password": admin["password"].strip(), "companyId": company})
    if s != 200:
        sys.exit(f"admin login failed ({s}); is the backend running?")
    tok = auth["accessToken"]

    s, perms = api(base, "GET", f"/core/permissions?companyId={company}", token=tok)
    all_codes = [p["code"] if isinstance(p, dict) else p for p in items(perms)]

    previous = {}
    if OUT_FILE.exists():
        for line in OUT_FILE.read_text(encoding="utf-8").splitlines():
            parts = [p.strip() for p in line.split("|")]
            if len(parts) >= 4 and "@" in parts[2]:
                previous[parts[2]] = parts[3]

    s, existing_roles = api(base, "GET", f"/core/roles?companyId={company}", token=tok)
    role_ids = {r["name"]: r["id"] for r in items(existing_roles)}

    alphabet = string.ascii_letters + string.digits
    rows = []
    for name, slug, desc, codes in build_roles(all_codes):
        role_id = role_ids.get(name)
        if not role_id:
            s, r = api(base, "POST", "/core/roles", {"companyId": company, "name": name}, tok)
            if s not in (200, 201):
                print(f"  ! {name}: create role failed {s} {r}")
                continue
            role_id = r["id"]
        s, r = api(base, "PUT", f"/core/roles/{role_id}/permissions",
                   {"companyId": company, "permissionCodes": codes}, tok)
        if s != 200:
            print(f"  ! {name}: set permissions failed {s} {r}")
            continue

        email = f"{slug}@{DOMAIN}"
        password = previous.get(email)
        if password is None:
            password = "Fo-" + "".join(secrets.choice(alphabet) for _ in range(13))
            s, r = api(base, "POST", "/core/auth/register",
                       {"companyId": company, "email": email, "fullName": f"{name} (demo)", "password": password}, tok)
            if s not in (200, 201):
                if "already registered" in str(r):
                    password = "(set before; not in this file)"
                else:
                    print(f"  ! {name}: register failed {s} {r}")
                    continue

        s, users = api(base, "GET", f"/core/users?companyId={company}&search={email}", token=tok)
        user = next((u for u in items(users) if u.get("email", "").lower() == email), None)
        if not user:
            print(f"  ! {name}: user {email} not found in company after register")
            continue
        user_id = user.get("id") or user.get("userId")
        s, r = api(base, "POST", f"/core/users/{user_id}/role", {"companyId": company, "roleId": role_id}, tok)
        if s not in (200, 204):
            print(f"  ! {name}: assign role failed {s} {r}")
            continue
        rows.append((name, len(codes), email, password, desc))
        print(f"  ok  {name:<26} {len(codes):>3} permissions  {email}")

    lines = [
        "FusionOS role-wise demo accounts  (LOCAL ONLY - git-ignored, do not share)",
        f"Company: FusionOS Local   companyId: {company}",
        "Sign in at http://localhost:5173 (or http://<wifi-ip>:5173)",
        "",
        "Role | Permissions | Login ID | Password | What this role can do",
        "-----|-------------|----------|----------|----------------------",
    ]
    lines += [f"{n} | {c} | {e} | {p} | {d}" for n, c, e, p, d in rows]
    OUT_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"\n{len(rows)} accounts ready. Logins and passwords saved to {OUT_FILE.name}")


if __name__ == "__main__":
    main()
