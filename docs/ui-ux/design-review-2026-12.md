# FusionOS UI/UX review and plan (December 2026)

Reviewed screens: login, app shell (sidebar and header), dashboard, Products, at desktop (about 1200px) and phone (375px).
Two reviews were run independently: the lead designer session (Opus) and a separate critique on another model (Sonnet).
The "before" screenshots are in `screenshots/before/`, and the "after" screenshots are in `screenshots/after/`.

## Findings

### Visual hierarchy
- **Clipped KPI figures.** The AR/AP KPI values are cut off ("₹1,58,79"). Five fixed columns and `overflow-hidden` leave too little width.
- **Duplicate total.** "Total AR Outstanding" repeats the KPI value at a size larger than its own section heading.
- **Alarming zero buckets.** Overdue ageing buckets show ₹0.00 in red or amber, so they look like problems.
- **No greeting or focus.** The dashboard opens on a date filter, not on what needs attention.

### Layout and density
- **Tall KPI cards.** Fewer than three fit on a phone screen.
- **Products order.** Search, barcode and the create form come before the list, and the page title is the third block down.
- **Header overflow.** At about 1200px, the company, brand and currency pill is cut off on the right.

### Navigation
- **Mismatched name.** The sidebar says "Executive Dashboard" and the page says "Dashboard".
- **Three search boxes.** Command search, the Tcode box and table search compete with each other.
- **No phone navigation.** There is no bottom navigation. The only way around is a hamburger drawer, and that drawer hides company, brand and currency.

### Mobile
- **Forms.** Some forms stay two-column on phones. Inputs are about 32px tall, and their 14px text makes iOS zoom in on focus.
- **Tables.** Tables set `min-w-[32rem]`, so they force sideways scrolling.
- **Small touch targets.** Header icon buttons are 34–36px, and the pagination buttons are smaller still.
- **Safe areas.** There are no safe-area insets for notched phones or the installed (standalone) app.

### Accessibility
- **Low border contrast.** Dark-theme borders are about 1.2:1 against their surface, so control outlines barely show.
- **Low primary contrast.** White text on the dark primary (#3b82f6) is about 3.7:1, below AA.
- **No focus ring.** Button has no `focus-visible` style, and table search removes its outline.
- **Sortable headers.** Sortable table headers only respond to clicks and have no `aria-sort`.
- **Unlabelled pagination.** The pagination chevrons have no labels.
- **Motion.** Nothing respects `prefers-reduced-motion`.

### Bugs found
- **Next page goes backwards.** DataTable's "Next page" button decremented the page (`p - 1`).
- **Mislabelled icons.** All three PWA icons were the same 512px file: `icon-192` was really 512px, and the maskable icon had no safe zone.
- **Service worker.** It cached only `/` and served stale HTML ahead of the network. It had no update flow and no install prompt.

### Copy
- **Login wording.** The login page repeats "Enterprise". The "SaaS Owner / Platform Developer?" link exposes internal terms.
- **Vague dashboard links.** "View GL" and "Inventory Catalog" do not describe where they lead.

## Plan and what changed

1. **Tokens** (`src/index.css`)
   - Consolidated colour (light and dark), radius, elevation, type scale, motion and safe-area tokens.
   - Raised contrast for borders, the dark primary and muted text.
   - Added a global `:focus-visible` ring.
   - Form controls are at least 44px tall on touch screens, and their text is 16px so iOS does not zoom.
   - Added a `prefers-reduced-motion` override.
2. **Shared UI** (`src/shared/ui`)
   - **Button:** sizes, variants (primary, secondary, ghost, danger), a loading state and press feedback.
   - **Smaller components:** Card has an interactive variant, StatsCard got a skeleton and tones, PageHeader stacks on phones, and Skeleton has a shimmer.
   - **New pieces:** a richer EmptyState and a new toast system (`toast.success/error/info`).
   - **DataTable:** a card layout on phones, sortable header buttons with `aria-sort`, labelled pagination, the Next-page fix, and an EmptyState for empty tables.
3. **Dashboard**
   - A time-of-day greeting with the user's role and today's date.
   - Compact KPI cards that link to the matching screens.
   - A "Needs your attention" list built from data the role may already see.
   - Quick actions shown only when the role holds the permission.
   - The ageing filter moved into the ageing section, and zero buckets are shown in neutral colours.
4. **PWA**
   - Manifest with real 192, 512 and maskable icons, an Apple touch icon, shortcuts, and `id` and `scope`.
   - Service worker:
     - Precaches the built app shell.
     - Fetches pages network-first, falling back to the cached shell.
     - Serves hashed assets cache-first.
     - Never caches `/api/*`: API calls are network-only, and when offline they get a JSON 503 response.
   - Install prompt (`beforeinstallprompt`, plus iOS "Add to Home Screen" steps) and an "update available" toast.
5. **Mobile shell**
   - Slide-in drawer that closes on Escape, keeps scroll locked, and holds the company, brand and currency switchers.
   - Bottom tab bar (Home, plus up to three of Sales, Purchase, Stock and Finance that the role can open, plus Menu).
   - Compact header, safe-area padding, and 44px touch targets.

## Follow-ups, built (25 Dec 2026, second pass)
- **Products is list-first.** Title, then "Scan barcode" and "New product" buttons, then search and brand filter, then the list. Create opens in a new shared `Sheet` (`shared/ui/Sheet.tsx`): a right-side panel on desktop and a bottom sheet on phones, with the submit button pinned in its footer. "New product" only shows for `inventory.product.create`. Edit uses the same Sheet. The barcode scanner is hidden by default; its open/closed state is remembered.
- **Customer and supplier names on the dashboard.** The AR ageing, AP ageing and supplier scorecard tables now show names. This needed no backend change: `shared/api/useEntityNames.ts` makes one cached GET per distinct id against the existing `/sales/customers/{id}` and `/procurement/suppliers/{id}` endpoints. It runs only when the role has `sales.customer.read` or `procurement.supplier.read`, and otherwise falls back to a short id.
- **Tcodes in Ctrl K.** The palette now also lists workflow screens and SAP tcodes (`MIGO`, `VA01`…). Both are limited to the modules and screens the role can open. The header TcodeBar is kept.
- **Sidebar grouped by stage.** The numbers are gone. Sub-items sit under their workflow stage headings from `app/screens.ts` (Master data, Receive, Track…). Permission filtering is unchanged.
- **Stacking fix.** `animate-rise-in` and `animate-toast-in` now use `backwards` fill instead of `both`, so no transform is left on the page wrapper to trap fixed-position overlays. The Sheet also renders through a portal.

## Verification (25 Dec 2026)
- **Type check.** `npx tsc --noEmit -p .` passes, but the root `tsconfig.json` has `"files": []`, so it checks nothing. The real check is `npx tsc --noEmit -p tsconfig.app.json`. It reports no errors in the files changed here, but finds 42 errors in 10 other files (listed below).
- **Build.** `npm run build` passes once those errors are fixed (see below). It outputs `dist/manifest.json`, `dist/sw.js` (shell precache filled in) and `dist/icons/*`.
- **Unit tests.** `npx vitest run`: 80 of 80 pass.
- **Install check in Chrome** (`vite preview`):
  - The service worker is activated and controls the page.
  - The shell is precached.
  - After sign-in, no `/api/*` entry is in any cache.
  - `beforeinstallprompt` fired, and the "Install FusionOS" card showed.
  - The in-app browser pane refuses to register service workers on that origin, so the check was done in Chrome.
- **Visual check.** Checked at desktop (1211px), 768px and 375px, in light and dark themes.

## Errors that already blocked `npm run build` (fixed in a follow-up)
`HEAD` (e9dcb48) had 42 strict type errors in 10 files. They are now fixed, and `npm run build` passes.
- **Unused imports and variables:** CompanyProfilePage, ModuleActivationStorePage, OnboardingExecutivePage, PlatformAdminLoginPage, PlatformDeveloperDashboardPage, TeamManagementPage, MigrationJobsPanel and brandStore.
- **Real bug, TeamManagementPage:** `apiClient` was never imported, so adding a staff account would have thrown at runtime.
- **ProductsPage:** the form now uses zod's input and output types, and `itemType` defaults to `'FG'`.
- **ProblemDetails:** gained the RFC 7807 `detail` field, which PurchaseOrdersPanel already reads.
- **ModuleActivationStorePage:** `JSX.Element` became `React.ReactElement`.
