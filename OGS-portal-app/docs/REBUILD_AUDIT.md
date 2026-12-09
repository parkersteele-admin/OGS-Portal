# OGS Staff App Rebuild — Repository & Backend Audit

**Date:** 2026-12-08
**Scope:** Full repository (`/` and `OGS-portal-app/`), the deployed Firebase project `ogs-portal`, and read-only aggregate queries against production Firestore.
**Companion doc:** [mvp-functional-requirements.md](./mvp-functional-requirements.md)
**Code state audited:** `main` @ `ec81933` **plus uncommitted working-tree changes** (19 modified files incl. `AppRouter.tsx`, `OrderManagement.tsx`, `InventoryPage.tsx`, `types/order.ts`, `types/auth.ts`; new `OrdersWorkspacePage.tsx`). Line numbers refer to the working tree.
**No code was changed.** Production was only read (aggregate counts and field-shape stats; no writes).

Paths below are relative to `OGS-portal-app/` unless they start with `/` (repo root).

---

## 0. Executive summary

- **The data is small and mostly test or partial.** Production holds 9 customers (5 soft-deleted), 11 orders, 1 invoice (void), 32 products and 13 tanks, with no cylinders, drivers or dispatch users. Almost nothing needs migrating. Most of the work is **linking to QBO**, not moving data.
- **The live billing path is manual.** A delivered order is marked "ready" (it emails admins), someone creates the invoice in QBO by hand, then types the QBO invoice number into the order (`qbInvoiceNumber`) and marks it paid. 10 of 11 orders carry QBO numbers 1001–1009. **Invoice #1006 sits on two orders**, one of them cancelled.
- **The delivery-fee bug is still live, in a new form.** The past bug *omitted* the fee from Firestore invoice totals; that is patched in `CustomerRecord.tsx:1724`. The current order-creation paths now **double-count** the fee. Orders QB #1008 and #1009 store `total = 215.87`, but their line items sum to `181.37`: the $30 delivery fee and $4.50 hazmat fee are counted twice. The same pattern is in 4 code paths (§4.5).
- **Roles are enforced in two places that can disagree.** Rules use custom claims; the client UI uses the `users` doc. Three different functions overwrite claims and drop `companyId` or `customerId` (§2). Several financial controls exist only in the UI (§2.4).
- **Firestore invoices (`invoices`, `invoiceService.ts`) and the manual-QB-number flow must be retired** before QBO is connected (§5.5), or invoices will be duplicated.
- **Asset custody and rent are not implemented.** There is no rent engine, no cage/dolly model, and cylinder QR tracking has never been used (0 docs). All 13 tanks point to a customer that no longer exists.
- **Add the new app as a second Hosting site and target in the same project, with its own Functions codebase.** Today's deploy uses `functions --force` with a single codebase, which would delete any functions the new app deploys separately (§1.6).

---

## 1. Stack & deploy

### 1.1 Repository layout

| Path | What it is |
|---|---|
| `/.github/workflows/ci.yml`, `/.github/workflows/deploy.yml` | The only CI/CD (both workflows `cd OGS-portal-app`) |
| `/*.md`, `/*.html`, `/FireShot…png` | Historical planning docs and checklists (no build role) |
| `/output/`, `/tmp/` | Untracked scratch (PDF previews, `tmp/fix-resend-env.sh`) |
| `OGS-portal-app/` | The Firebase project root: SPA, `functions/`, rules, `firebase.json`, `.firebaserc` |
| `src/` | Single React SPA serving **both** the customer portal (`/portal/*`) and all staff areas (`/admin/*`, `/ops/*`, `/crm/*`, `/driver/*`) |
| `functions/` | Single Cloud Functions codebase (78 functions) |
| `scripts/` | One-off Admin-SDK scripts (imports, invoice fixes, pricing sync, seed) |
| `lib/`, `dist/` | Build artifacts (`dist/` is what Hosting serves) |

### 1.2 Framework versions (installed)

| Package | Version | Notes |
|---|---|---|
| react / react-dom | 19.2.4 | |
| react-router-dom | 7.13.x | |
| vite | 8.0.0 | `vite-plugin-pwa` 1.2 (manifest `start_url: /portal/dashboard`; Workbox `NetworkFirst` cache for `firestore.googleapis.com`) |
| typescript | 5.9.3 | `build = tsc -b && vite build` |
| firebase (web) | 12.10.0 | Auth, Firestore, Storage, Functions, App Check |
| @tanstack/react-query | 5.90 | zustand 5 for auth/view-as stores |
| @vis.gl/react-google-maps | 1.7 | Dispatch map |
| @stripe/react-stripe-js, @stripe/stripe-js | 5.6 / 8.9 | **Dead** — backend Stripe removed (§5.6) |
| xlsx | 0.18.5 | SheetJS npm build, frozen with known advisories |
| vitest | 3.2 (app) / 4.1 (functions) | |
| firebase-functions | 7.1.1 | v2 API throughout |
| firebase-admin | 13.7 (functions) / ^14.1 (app devDep for scripts) | Version split between the two codebases |
| Functions runtime | Node 22 (`firebase.json`, `engines`) | `@types/node` ^20 in functions |
| Functions deps | `resend` 6.12, `pdfkit` 0.17, `svg-to-pdfkit`, `stripe` 20.4 (unused), `nodemailer` 8 (unused) | |
| firebase-tools (CI) | latest, unpinned (`npm install -g firebase-tools`) | Local: 15.29.0 |

### 1.3 `firebase.json` / `.firebaserc`

- `.firebaserc`: `{ "projects": { "default": "ogs-portal" } }`. **There are no hosting targets.** There is no `.firebaserc` at the repo root.
- `hosting` is a **single object** (not an array): `public: dist`, SPA rewrite `** → /index.html`, plus `/api/submit-order-request → function submitOrderRequestPublic` (used by `public/order-request-embed.html`). `no-cache` headers on `index.html`, `sw.js` and extensionless routes.
- `functions`: one codebase, `source: functions`, `runtime: nodejs22`.
- `firestore`: `firestore.rules` and `firestore.indexes.json`. `storage`: `storage.rules`. The emulators are configured.
- **Hosting sites in project (live):** one only, `ogs-portal` → `https://ogs-portal.web.app` (App ID `1:22256024321:web:efb5…`). Emails hard-code `https://app.ohiogassupply.com` (e.g. `onOrderReadyToInvoice.ts`, `markOrderReadyForInvoice.ts`), so that domain is presumably attached to this site.

### 1.4 GitHub Actions

| Workflow | Trigger | Does | Gaps |
|---|---|---|---|
| `ci.yml` | PR → `develop`/`staging`/`main`; push → `develop` | `npm ci`, `lint`, `npm run typecheck \|\| true`, `test`, `build` | `typecheck` script **doesn't exist** (always passes). Functions are not built or tested. No env vars, so the build relies on runtime config. |
| `deploy.yml` | push → `main` | Build the SPA, then deploy **hosting** → `functions:delete` 8 legacy Stripe functions (`|| true`) → build and deploy **functions with `--force`** → deploy **firestore:rules** | Does **not** deploy `storage.rules` or `firestore.indexes.json` (the last commit added indexes, so they must be deployed by hand). Hosting deploys *before* functions, so the client can briefly be ahead of the backend. The notify step is a placeholder. |

### 1.5 Env and secrets in use

| Where | Name | Notes |
|---|---|---|
| GitHub secrets (deploy) | `VITE_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_STORAGE_BUCKET`, `_MESSAGING_SENDER_ID`, `_APP_ID` | Fallback: legacy JSON blob `VITE_FIREBASE_CONFIG` |
| | `VITE_STRIPE_PUBLISHABLE_KEY` | Dead |
| | `VITE_GOOGLE_MAPS_KEY` → `VITE_GOOGLE_MAPS_API_KEY` | |
| | `FIREBASE_SERVICE_ACCOUNT_PRODUCTION` / `_OGS_PORTAL` / `FIREBASE_SERVICE_ACCOUNT` / `FIREBASE_TOKEN_PRODUCTION` / `FIREBASE_TOKEN` / `FIREBASE_PROJECT_ID` | 5-way auth fallback; deprecated CI tokens still accepted |
| **Not set in deploy** | `VITE_RECAPTCHA_SITE_KEY` | **App Check is never initialized in the production build** (`src/lib/firebase.ts:29-37`) |
| | `VITE_APP_URL`, `VITE_APP_ENV` (forced to `production`) | |
| Secret Manager (functions) | `RESEND_API_KEY` | Bound globally via `setGlobalOptions` (`functions/src/admin.ts:23`) |
| | `GOOGLE_MAPS_SERVER_KEY` | `optimizeRoute`, geocoding |
| | `ONBOARDING_ENCRYPTION_KEY` | AES-256-GCM key for onboarding bank details (`onboardingPackets/crypto.ts`) |
| Local | `.env.local` | Header says **"Local development — connected to production Firebase"**. Local dev hits production unless `VITE_USE_EMULATORS=true`. |
| Scripts | `../../../ogs-portal-firebase-serviceaccount.json` | Read by `scripts/fix-invoice-delivery-fee.ts`, which also hard-codes `databaseURL: https://ogs-portal-6c9a7…` (**wrong project ID**) |

### 1.6 Recommendation: adding the new staff app without breaking the portal

1. **Create a second Hosting site** in `ogs-portal` (e.g. `ogs-staff`) and attach its own subdomain (e.g. `staff.ohiogassupply.com`). Don't serve it from a path on the existing origin: the portal's service worker (`vite-plugin-pwa`, `navigateFallback` → `index.html`, Firestore `NetworkFirst` cache) controls the whole origin and would intercept `/staff/*`.
2. **Convert `hosting` to an array with targets**, and map them in `.firebaserc`:
   - `portal` → site `ogs-portal`, `public: dist` (unchanged, keeps the `/api/submit-order-request` rewrite)
   - `staff` → site `ogs-staff`, `public: staff-app/dist`
3. **Folder:** `OGS-portal-app/staff-app/` (its own `package.json`, Vite config and PWA manifest), sitting beside `src/` and `functions/`, so it shares the one `firebase.json`, rules and project. Extract shared domain types and pure functions (pricing math, status enums) into `OGS-portal-app/shared/` once they're rewritten. Don't import from `src/`.
4. **Functions:** put new QBO/billing/custody functions in a **second codebase** (`firebase.json` `functions: [{ source: "functions", codebase: "default" }, { source: "functions-staff", codebase: "staff" }]`). The current deploy runs `firebase deploy --only functions --force`. With a single codebase, `--force` deletes any deployed function that isn't in `functions/src`. With codebases, each pipeline deploys `--only functions:<codebase>`.
5. **Workflows:** change `deploy.yml` to `--only hosting:portal,functions:default`. Add `deploy-staff.yml` with `paths: [OGS-portal-app/staff-app/**, OGS-portal-app/functions-staff/**]` deploying `hosting:staff,functions:staff`. Keep **rules and indexes in one pipeline** (rules are project-wide; a rules change must be tested against both apps), and add `storage` and `firestore:indexes` to it.
6. **Auth and App Check:** add the new domain to Firebase Auth → Authorized domains. Register the new web app for App Check and actually ship `VITE_RECAPTCHA_SITE_KEY` in both builds.
7. **Cutover:** once staff move over, remove the staff routes from `src/app/router/AppRouter.tsx` (`/admin`, `/ops`, `/crm`, `/driver`). Keep `/portal`, `/quote/:id`, `/onboard/:token`, `/join/:token`, `/order-request`, `/welcome` and `/signup` on the portal site.

---

## 2. Auth & roles

### 2.1 Role model

| Role value | Kind | Home route (`src/types/auth.ts`) |
|---|---|---|
| `admin`, `dispatch`, `driver`, `sales` | OGS staff | `/admin/ops/orders`, `/ops/dispatch`, `/driver/schedule`, `/ops/orders` |
| `customer` | Legacy single customer role (uses `customerId`) | `/portal/dashboard` |
| `owner`, `manager`, `billing`, `delivery`, `viewer` | Portal sub-roles (use `companyId`) | `/portal/dashboard` |

⚠️ **Name collision:** the MVP needs a *staff* "Billing" role, but `billing` is already a **customer** sub-role. Rules treat `billing` as a portal user. Use a distinct value (e.g. `staff_billing` or `accounting`).

**Production users (14):** `admin` 4, `sales` 1, `owner` 9. **There are 0 `dispatch` and 0 `driver` users.** 5 are `active`. **All 9 `owner` users carry a `companyId` that points to a customer doc that no longer exists.**

### 2.2 Where roles live and who writes them

- **Firestore** `users/{uid}`: `role`, `active`, `customerId` (legacy), `companyId`.
- **Custom claims** `{ role, customerId? , companyId? }`. **Rules read only the claims** (`firestore.rules:18-20`; `storage.rules` `hasRole`).
- **Client** reads the role from the **`users` doc**, not the token (`src/lib/auth.ts:27`). `ProtectedRoute` and all UI gating therefore follow Firestore while rules follow claims. They diverge whenever a claim write fails or is overwritten.

Claim writers, which are mutually inconsistent:

| Writer | Writes | Problem |
|---|---|---|
| `functions/src/auth.ts:29` `onUserCreated` | `{role, customerId}` | Drops `companyId` |
| `functions/src/auth.ts:41` `onUserRoleUpdated` (fires on any `role`/`customerId` change) | `{role, customerId}` | **Overwrites claims and removes `companyId`.** It races with `setCompanyClaim` below. |
| `functions/src/auth.ts:101` `setUserRole` | `{role}` | Drops **both** `customerId` and `companyId` |
| `functions/src/adminCreateUser.ts:160` | `{role, companyId}` or `{role, customerId}` | OK |
| `functions/src/adminCreateUser.ts:297` `adminUpdateUserCompany` | merge `companyId` | OK |
| `functions/src/onboarding.ts:40` `setCompanyClaim` | `{role, companyId}` + users doc write | That doc write triggers `onUserRoleUpdated` → `companyId` is lost |
| `functions/src/onboarding.ts:144` `revokeCompanyClaim` | `{role:'customer', companyId:null}` | |

**Reuse verdict:** keep Firebase Auth and the custom-claims approach. Replace the claim writers with a **single** function that always writes the full claim set from the `users` doc, and make the client read `getIdTokenResult().claims` as the source of truth for gating.

### 2.3 `firestore.rules` summary

| Path | Read | Write |
|---|---|---|
| `users/{id}` | self, admin/dispatch, admin/sales | create: admin or self; update: admin, or self limited to profile fields; delete: admin |
| `customers/{id}` | staff (dispatch/sales/admin); portal user of that company (not deleted/archived) | **create: any authenticated user**; update: admin, dispatch, sales (not deleted), **portal user of that company (any field)**; delete: admin |
| `customers/{id}/tanks` | dispatch, owning customer | dispatch |
| `customers/{id}/paymentMethods` | dispatch, owning customer | none (`false`) |
| `customers/{id}/productPricing` | staff, owning customer | dispatch, sales |
| `customers/{id}/locations` | dispatch, portal company | dispatch; portal `owner`/`manager` |
| `tanks/{id}` (+`events`) | dispatch, driver, legacy customer | dispatch; driver for specific status transitions; create: dispatch, driver |
| `orders/{id}` | dispatch, sales, **legacy `customer` only** | create: dispatch, sales, legacy customer; update: admin, dispatch (**any field**), driver (`status`,`gallonsDelivered`,`deliveredAt`,`notes`,`updatedAt`) |
| `runs/{id}` (+`stops`,`manifest`,`flags`) | dispatch, driver | dispatch; driver for assigned-run fields |
| `invoices/{id}` | staff, owning customer/company | **admin, dispatch** |
| `payments/{id}` | dispatch, owning customer | none |
| `files/{id}` | staff, owning customer | staff; portal user for own company |
| `notifications/{id}` | `userId == uid` | update `read` only |
| `products/{id}` | any authenticated | admin (cost/margin fields forbidden) |
| `productPricing/{id}` (internal cost) | admin, sales | admin |
| `leads/{id}` | **matched twice** (`/leads/{leadId}`: sales; `/leads/{companyId}`: admin/sales/dispatch). Rules OR together, so dispatch can read. | admin, sales |
| `quotes/{id}` | sales, owning customer | sales |
| `onboardingPackets/{id}` | admin, sales; `secure/*` none; `accessLog` admin | none (Functions only) |
| `contactLogs`, `orderRequests`, `quoteRequests`, `creditApplications`, `invites`, `joinRequests`, `settings` | see file | |
| everything else | **denied** | **denied** |

**Collections the code uses that have no rule (denied to clients):** `recurringRuns` (`RecurringRunsPage`, `recurringRunService.ts:182`), `customers/{id}/routeSchedule` and `routeScheduleHistory` (`orderService.ts:87-107`), `auditLog` (`productService.ts:564`), `orders/{id}/documents`, `emailLogs`, `alerts`. These client features fail in production, or the deployed ruleset differs from the repo. Verify with the Firebase console's rules history before relying on either.

### 2.4 `storage.rules` summary

- Everything under `ogs-portal/**` defaults to deny. Specific paths: `customers/{id}/contracts` (dispatch or own customer, PDF), `customers/{id}/*` (staff, own customer), `customers/{id}/invoices` (Functions-only write), `deliveries/{run}/{stop}/*` (driver upload, immutable), `orders/{orderId}/{folder}/*` (dispatch read, Functions write), `quotes/*`, `compliance/*`, `employees/*`, `settings/company/logo/*`.
- Customer access checks `token.customerId`, but portal users only have `companyId`, so **portal (`owner`) users can't read their own customer files**.
- Signatures, BOLs, invoice/quote PDFs and onboarding PDFs are uploaded with `firebaseStorageDownloadTokens` (`finalizeSignedDelivery.ts` `uploadOrderAsset`). The tokenized URLs are stored in Firestore and emailed. **They bypass storage rules**: anyone holding the URL can download.

### 2.5 Gaps where access is enforced only in the UI

1. **Billing state machine.** The `updateOrderBillingStatus` / `markOrderReadyForInvoice` callables validate transitions. But rules let **dispatch write any order field**, and `OrderManagement.tsx` itself bypasses the callables: `transitionOrderStatus(..., { force: true })` (≈ line 432) and `updateOrder(id, { qbInvoiceNumber })` (≈ line 504). Production shows the effect: 2 orders are `paid` with `paidAmount: 0`, which the callable would have rejected.
2. **Driver order writes.** Fields are restricted but **values are not**, so a driver can set `status: 'paid'`.
3. **Margin floor.** `features/shared/line-items/lineItemPermissions.ts` sets `enforceMarginFloor` for non-admins in the UI only. Rules let sales write any quote price and create orders at any price.
4. **Order pricing by customers.** The legacy `customer` role can create orders with client-computed `unitPrice`/`deliveryFee`/`total` (`features/customer/pages/OrderPage.tsx:174-182`). Nothing is validated server-side.
5. **Customer record.** Any signed-in user can create a `customers` doc. A portal user can change their own `creditLimit`, `status`, `paymentTerms`, `taxStatus` and `pricingUnlocked`.
6. **Route guards.** `/ops/*` admits `driver`, and `/ops/billing` and `/crm/billing` show invoice UI to any role the router admits. Rules block some of these reads, but not consistently.
7. **Sensitive data.** `creditApplications/{companyId}` stores `federalTaxId` and `bankRef.accountNumber` **in plaintext**, readable by dispatch (`src/types/company.ts:138-151`). The onboarding packet flow encrypts bank numbers properly; the credit-app flow doesn't.
8. **Role-broadcast notifications.** `createNotification({ userId: null, role: 'dispatch' })` writes docs that no client can read (rule needs `userId == uid`; `useNotifications.ts:38` queries by `userId`).
9. **Portal sub-roles can't see orders.** The `orders` and `tanks` read rules allow only legacy `customer`, so all 9 current portal users (`owner`) are blocked from order history and tank pages. Keep this in mind for "don't break the live portal": it is already limited.
10. **App Check** is not active in production (§1.5).

---

## 3. Firestore data map

### 3.1 Collections, counts and key fields

Counts were taken on 2026-12-08 with read-only `count()` aggregation.

| Collection | Docs | Key fields | Relationships |
|---|---|---|---|
| `users` | 14 | `role`, `active`, `email`, `name`, `customerId` (0 set), `companyId` (9 set, **all orphaned**) | → `customers` |
| `customers` | 9 (**5 `status: deleted`**, 4 active) | see §6.1 (two schemas mixed) | parent of `tanks`, `productPricing`, `locations`, `paymentMethods`, `routeSchedule` |
| `orders` | 11 (all 2026) | §4.1 | `customerId` (= `companyId` on 8) → `customers`; `quoteId` → `quotes`; `runId`/`runStopId` → `runs` |
| `orders/{id}/documents` | 1 | `type: delivery_acceptance`, `signatureUrl`, `billOfLadingUrl` | |
| `invoices` | 1 (`void`, **orphaned**: its `orderId` no longer exists) | §5 | `orderId`, `customerId`, `quoteId` |
| `payments` | 0 | Stripe-era | |
| `products` | 32 (all active, all with SKU) | `sku`, `name`, `category`, `unit`, `basePrice`, `pricePerUnit`, `chargedDaily`, `isVisible` | |
| `productPricing` (top-level) | 18 | internal `cost`, `minMarginPercent`, `minPrice` keyed by productId | → `products` |
| `customers/{id}/productPricing` | 3 (1 under a deleted customer) | customer `price`, `source`, `quoteId`, `setBy` | → `products` |
| `tanks` | 13 (`available` 4, `deployed` 3, `returned` 6) | `serialNumber` (13/13), `customerId` (**13/13 point to one non-existent customer**), `gasType`, `capacityValue/Unit`, `status`, `ownership`, `monthlyRate` (3) | |
| `customers/{id}/tanks` (mirror) | 10 (**all under non-existent customer docs**); 3 tanks have no mirror | copy of `tanks` | |
| `tanks/{id}/events` | 0 | | |
| `cylinders` | 0 | QR `cylinderId`, `status`, `currentCustomerId` | |
| `runs` | 1 | `driverId`, `status`, `loadStatus` | |
| `runs/{id}/stops` | 1 | `orderId`, `customerId`, `status`, `gallonsDelivered`, signature fields | → `orders` |
| `runs/{id}/manifest`, `/flags` | 0 / 0 | | |
| `recurringRuns` | 0 | templates for `generateRecurringRuns` | |
| `customers/{id}/routeSchedule`, `routeScheduleHistory` | 0 / 0 | for `scheduleRecurringOrders` | |
| `quotes` | 7 (3 draft, 4 expired) | `lineItems`, `total`, `status`, `publicToken`, `convertedOrderId(s)`, `salesRepId` | → `customers`, `leads` |
| `leads` | 27 (contacted 14, new 6, pending_setup 3, lost 2, qualified 1, won 1) | `stage`, `assignedTo`, `value` | **24 have no matching `customers` doc**, even though the pipeline design keys leads 1:1 by `companyId` |
| `contactLogs` | 7 | | → leads/customers |
| `files` | 65 | `entityType`, `entityId`, `fileType`, `url`, `storagePath` | **29 point to a missing parent entity** |
| `notifications` | 13 | `userId`, `role`, `type`, `entityId`, `read` | |
| `emailLogs` | 126 | `to`, `subject`, `status`, `source` | **43 `failed`** |
| `settings` | 2: `company`, `emailTemplates` | `settings/delivery` and `settings/onboardingDefaults` **do not exist**, so code falls back to defaults | |
| `onboardingPackets` | 2 (`viewed`, `signed`) | §6.2 | `secure/bank` 0, `accessLog` 0 |
| `quoteRequests` | 7 | | |
| `orderRequests`, `creditApplications`, `invites`, `joinRequests`, `auditLog`, `alerts`, `welcomeInquiries` | 0 each (most not yet created) | | |

### 3.2 Relationship sketch

```
customers/{customerId}
 ├─ contacts[]            (array on doc; 5 docs have it)
 ├─ locations[]           (array on doc; CompanyLocation)
 ├─ /locations/{id}       (subcollection; DeliveryLocation; 0 docs)  ← second location model
 ├─ /productPricing/{productId}   (customer price)
 ├─ /tanks/{tankId}       (mirror of /tanks)
 ├─ /paymentMethods       (Stripe era; 0)
 └─ /routeSchedule/current (+ /routeScheduleHistory)
leads/{companyId | leadId}     ← keyed both ways
orders.customerId / orders.companyId → customers
invoices.orderId → orders ; invoices.customerId → customers
tanks.customerId → customers ; runs/stops.orderId → orders
users.companyId (claim) / users.customerId (legacy) → customers
```

### 3.3 Inconsistent field names

| Concept | Variants found |
|---|---|
| Company name | `name` (9), `companyName` (4), `legalName` (1), onboarding `companyNameNormalized` |
| Customer address | flat `address/city/state/zip` (9); `billingAddress` as `{line1…}` (`Address`) **or** `{street…}` (`OnboardingAddress`); `serviceAddress` (C3 import); `deliveryAddress`; `formattedAddress` (geocoder); location `shipToAddress` vs `address` |
| Contacts | `contacts[]`; flat `deliveryContactName/Phone/Email`; `billingContactName`; `apContactPhone`; `billingEmail` vs `email`; orders also copy `deliveryContact*` |
| Customer link | `customerId` vs `companyId` (orders, users, claims, storage rules) |
| Payment preference | `paymentMethodStatus`, `preferredPaymentMethod`, `paymentMethod`, order `paymentPreference` |
| Tax | customer `taxStatus` vs `taxExempt`; order `taxRate`+`salesTaxRate` and `taxAmount`+`salesTaxAmount` (always duplicated); invoice `tax`/`taxAmount`/`salesTaxAmount` and `total`/`totalAmount` |
| Quantity delivered | order `quantity`, `quantityDelivered`, `gallons`; stop `gallonsDelivered`, `qtyDelivered` |
| Status spelling | order `in-transit` and `in_transit`; stop `delivered` vs `completed` |
| Tank capacity | type `capacityValue`/`capacityUnit`; `onDeliveryComplete.ts:104` reads `capacityGallons` (doesn't exist, so it defaults to 500) |
| Product price | `basePrice` and deprecated `pricePerUnit` (always equal) |
| "productPricing" | top-level = internal **cost**; `customers/{id}/productPricing` = customer **price**. Same name, different meaning. |

### 3.4 Duplicated data

- `tanks` + `customers/{id}/tanks`, mirrored by client code (`tankService.ts:113-146`). The mirror writes to the **old** `customerId` on reassignment, and driver writes to it are denied by rules.
- Order line data is stored up to 4 times: `productId/quantity/unitPrice`, `quotedLineItems[]`, `addOns[]`, `deliveredLineItems[]`/`deliveredAddOns[]`. Fees appear both as line items **and** as `deliveryFee`/`hazmatFee` fields (§4.5).
- Denormalized names: `orders.customerName` (5), legacy `orders.customer` string (5), `salesRep*` on orders, quotes and invoices, `addOns[].productName`.
- Duplicate products: `HAZMAT-FEE` ($3.50) vs `FEE-HAZMAT` ($4.50); `PROPANE-33LB` vs `PROP-33LB-EXCH` (both $45; the second was created by `importC3Orders`).

### 3.5 Orphaned records

| Orphan | Count | Cause |
|---|---|---|
| `users.companyId` → missing customer | 9 / 9 | `purgeDeletedCustomers` and `clearAllTestData` don't cascade to users or claims |
| `tanks.customerId` → missing customer | 13 / 13 | same |
| `customers/*/tanks` under missing parent | 10 | purge deletes the parent doc only; the subcollection survives |
| `invoices.orderId` → missing order | 1 / 1 | |
| `files.entityId` → missing entity | 29 / 65 | |
| `leads` without customer | 24 / 27 | `backfillMissingLeads`, `matchLeadsToCustomers` |
| customer `productPricing` under deleted customer | 1 | |

`functions/src/scheduled/purgeDeletedCustomers.ts` hard-deletes customers 30 days after soft delete, along with the `tanks`, `paymentMethods` and `locations` subcollections. It **doesn't touch orders, invoices, users, top-level tanks, leads, quotes or files**. Any rebuild that keeps hard-delete must cascade, or should switch to archive-only.

---

## 4. Orders

### 4.1 Schema (`src/types/order.ts`, plus fields seen in production)

- **Identity and links:** `id`, `customerId`, `companyId`, `locationId`/`locationName` (0 in prod), `groupId` (multi-line checkout), `orderType` (`route`|`offRoute`|`addOn`; **missing on 6 of 11**), `parentOrderId`, `quoteId`/`quoteNumber`, `runId`/`runStopId`, `tankId`.
- **Primary line:** `productId`, `quantity`, `unitPrice`, `deliveryTier` (`standard`|`next-day`|`same-day`), `upchargePercent`.
- **Lines:** `quotedLineItems[] {productId, description, quantity, unitPrice, amount}`, `addOns[] {productId, productName, qty, unitPrice, addedBy, addedAt}`, `deliveredLineItems[] {productId, qty}`, `deliveredAddOns[]`.
- **Money:** `subtotal`, `deliveryFee`, `hazmatFee`, `applySalesTax`, `salesTaxRate`/`taxRate`, `salesTaxAmount`/`taxAmount`, `total`, `quoteSubtotal`/`quoteTax`/`quoteTotal`.
- **Sales:** `salesRepId/Name/Email/Phone`, `approvedByName/Email`, `paymentPreference`, `primaryCommunicationMethod`, `quoteProvidedTo`.
- **Status:** `status`, `statusHistory[] {status, changedAt, changedBy, changedByName, note}`, `statusUpdatedAt`, `cancelledAt/By`.
- **Dates:** `requestedAt`, `createdAt`, `requestedDeliveryDate` (new, uncommitted), `scheduledAt`, `deliveredAt`.
- **Delivery:** `deliveryStatus: 'signed'`, `signedAt`, `signedByUid`, `signedByName`, `receivedByName`, `contactOnSite`, `deliveryContactName/Phone/Email`, `signatureUrl`, `billOfLadingUrl`, `invoicePdfUrl`, `deliveryNotes`, `emptyCylindersPickedUp`, `fullCylindersDelivered`, `deliveryConfirmationRecipients`, `deliveryConfirmationEmailSentAt`.
- **Manual QB billing:** `qbInvoiceNumber`, `invoiceAmount`, `invoiceSentAt`, `readyForInvoiceAt`, `paidAmount`, `paidAt`.

### 4.2 Status values

Defined: `pending, scheduled, assigned, in-transit, in_transit, delivered, ready_to_invoice, invoice_sent_pending, invoice_sent, paid, cancelled, archived` (identical lists in `src/types/order.ts` and `functions/src/lib/orderStatus.ts`).
**In production:** `paid` 9, `delivered` 1, `cancelled` 1. No order has gone through scheduling, runs or signed delivery in production.
Allowed client transitions: `VALID_TRANSITIONS` in `src/services/orderService.ts:169-182`. It is bypassable with `force: true`.
Operational and financial status share **one field**. The MVP brief requires splitting them.

### 4.3 Where status changes happen

| Location | Transition |
|---|---|
| `src/services/orderService.ts:248` `createOrder`, `:275` `createBatchOrders` | create → `pending` |
| `src/services/orderService.ts:325` `transitionOrderStatus` | any → any allowed (or forced); used by `OrderManagement.tsx` |
| `src/services/quoteService.ts:~440-470` (convert quote) | create → `pending` |
| `functions/src/quotes/approvalWorkflow.ts` via `respondToQuote` / `respondToQuotePublic` (`callables.ts:730`, `:1278`) | create → `pending` on acceptance |
| `functions/src/triggers/onQuoteSent.ts:66-135` | **fail-safe create** → `pending` when a quote becomes `accepted` without a linked order |
| `functions/src/orderRequests.ts:118` `submitOrderRequest(Public)` | create → `pending` (zero-priced) |
| `functions/src/scheduleRecurringOrders.ts` (daily 06:00) | create → `pending` from `routeSchedule` |
| `functions/src/scheduled/generateRecurringRuns.ts:~264-339` (daily 05:05) | create → `scheduled` route orders (`deliveryFee: 0`) and runs |
| `functions/src/scheduled/lowLevelAlertCheck.ts` | create draft orders for autopay customers (autopay no longer exists, so dormant) |
| `functions/src/triggers/onDeliveryComplete.ts` (stop update) | → `delivered`, or `ready_to_invoice` if the stop is `completed` and unsigned |
| `functions/src/delivery/finalizeSignedDelivery.ts`, `adminFinalizeDelivery.ts` | → `delivered`, or `ready_to_invoice` for route/offRoute/recurring |
| `functions/src/orders/markOrderReadyForInvoice.ts` | `delivered` → `invoice_sent_pending` (**skips** `ready_to_invoice`) |
| `functions/src/orders/updateOrderBillingStatus.ts` | `invoice_sent_pending` → `invoice_sent` (needs `qbInvoiceNumber`); `invoice_sent` → `paid` (needs `paidAmount`) |
| `functions/src/orders.ts:22` `onOrderComplete` | Listens for `status == 'completed'`, which **isn't a valid order status**. Dormant, but if triggered it creates a Firestore invoice at a hard-coded 8% tax **without the delivery fee**. |
| Rules: driver direct update | any value of `status` |
| `orderService.archiveOrder` / `deleteOrder` | → `archived` / hard delete |

Side-effect triggers on `orders/{id}` updates: **`onOrderReadyToInvoice` and `onReadyToInvoice` both fire on the same `→ ready_to_invoice` transition and both email every active admin** (`emailLogs` shows both). `functions/src/onOrderStatusChange.ts` and `generateRouteOrders.ts` exist but are **not exported or deployed**.

### 4.4 BOL and signature implementation

- **Driver path:** `src/features/driver/pages/DeliveryCapture.tsx:442` → `deliveryService.finalizeSignedDelivery` → callable `functions/src/delivery/finalizeSignedDelivery.ts` (role `driver`, must own the run).
- **Office path:** `src/components/delivery/DeliveryCompleteModal.tsx:356` (used by `OrderManagement`, `DispatchMap`, `RunSummary`) → `adminFinalizeDelivery.ts` (admin/dispatch). **About 95% duplicate code** of the driver path (no ownership check, no `photoUrls`).
- **Both paths:**
  1. Validate a signature PNG data URL and save it to `ogs-portal/orders/{orderId}/signature/…` with a download token.
  2. Reuse `order.billOfLadingUrl` if present, otherwise generate a BOL with `functions/src/pdf/generateBillOfLadingPdf.ts` (pdfkit).
  3. Register both files in `files` via `files/registerGeneratedFile.ts`, and write `orders/{id}/documents/{auto}` (`type: delivery_acceptance`).
  4. Reprice from delivered lines (§4.5), update the stop to `completed` and the order (`deliveryStatus: 'signed'`, totals, lines).
  5. Email the customer, **all active admins** and `settings/company.email` with the BOL attached.
- **Signature is required** in both callables. The MVP wants it optional. The only unsigned path is a plain stop status update handled by `onDeliveryComplete`, which does no repricing, no BOL and no line capture.
- **Production use:** 0 signed orders, 1 delivery document, 1 run. The flow is effectively unproven in production.

### 4.5 Delivery fee: every place it is calculated today

**History:** `invoiceService.calculateInvoiceTotals` (`src/services/invoiceService.ts:77-88`) sums **line items only**. Orders kept the fee in `order.deliveryFee`, so invoices built from orders left the fee out. The patch is in `CustomerRecord.tsx:1724-1731`: add a "Delivery Fee" line unless a line matches `/delivery\s*fee/i`. One-off repairs: `scripts/fix-invoice-delivery-fee.ts`, `scripts/fix-invoice-direct.ts` (invoice `INV-2026-928306`).

**Current calculation sites:**

| # | Location | Logic | Problem |
|---|---|---|---|
| 1 | `src/services/orderService.ts:154` `calculateOrderPricing` | `total = subtotal + deliveryFee` (default **35**); `createBatchOrders:282-289` applies the fee to item 0 only | Hard-coded default; per-group fee is stored on one doc |
| 2 | `settings/delivery` + `DEFAULT_DELIVERY_SETTINGS` (`src/types/order.ts`) | Tier fees 35/50/75 plus upcharge 0/10/25% | The doc **doesn't exist in prod**, so defaults apply. There is **no per-customer fee**: 0 customers have a fee field. |
| 3 | `src/features/customer/pages/OrderPage.tsx:174-182` | Client-side tier fee | Client-computed price |
| 4 | `src/features/operations/pages/OrderManagement.tsx:~1760-1830` (manual staff order) | `deliveryFeeAmount` found by **description substring**. The fee line stays in `eligibleItems`, so it goes into `quotedLineItems`/`addOns` and into `subtotal`, and then `total = totalRevenue + deliveryFeeAmount + hazmatFeeAmount`. | **Double count.** Confirmed in prod: QB #1008 and #1009 (`subtotal 169.50` already includes the $30 and $4.50 lines; `deliveryFee 30`, `hazmatFee 4.5`, `total 215.87`; line-based total is $181.37). Cancelled order with duplicate QB #1006: `deliveryFee 35` + $30 line. |
| 5 | `functions/src/triggers/onQuoteSent.ts:~92-110` | Excludes only `productId === 'delivery'` (legacy synthetic id), so real `FEE-DELIVERY` product lines stay in the subtotal. Then `deliveryFee = feeLine?.amount ?? 35` and `total = subtotal + deliveryFee + hazmatFee` (no tax). | Double count, plus a phantom $35 when there's no fee line, and tax is dropped |
| 6 | `src/services/quoteService.ts:~453` | `deliveryFee: quotedDeliveryFee`, `quotedLineItems: quote.lineItems` | Fee can appear in both |
| 7 | `QuoteEditorPage.tsx:~545-560`, `QuoteBuilder.tsx:~505` | `effectiveDelivery` added as `extraRevenue` | Quote-only |
| 8 | `finalizeSignedDelivery.ts:~236-243` / `adminFinalizeDelivery.ts:235-243` | `subtotal` = delivered lines (**including fee add-ons**); `total = subtotal + order.deliveryFee + order.hazmatFee + tax(subtotal)` | Double count when the fee is an add-on. The tax base includes fee lines but not `order.deliveryFee`. |
| 9 | `CustomerRecord.tsx:1697-1755` `createInvoiceFromOrderMutation` | Adds a fee line only if no line matches `/delivery\s*fee/` | C3-imported fee lines read "Scheduled delivery service.", so the fee would be **added again** |
| 10 | `functions/src/scheduled/generateRecurringRuns.ts:304` | `deliveryFee: 0, total: subtotal` | Route customers are never charged a fee |
| 11 | `functions/src/orders.ts:47-51` `onOrderComplete` | `gallons*unitPrice*1.08` | No fee (dormant) |
| 12 | `onOrderReadyToInvoice.ts`, `onReadyToInvoice.ts`, `onOrderStatusChange.ts` | Display `order.deliveryFee` separately from line items | The admin email shows the fee twice when it's also a line |

**Production state of the 11 orders:** fee as field + line + add-on on 8; line + add-on only (field 0) on 2; none on 1. 5 orders' `total` ≠ `subtotal + deliveryFee + hazmatFee + tax`. The C3-imported orders keep hazmat in lines but `hazmatFee: 0`.

**For the rebuild:** represent the delivery fee **exactly once**, as a line item whose QBO Item is `Delivery Fee`, and source its price from a per-customer setting. Compute order totals only server-side. Reconcile #1006, #1008 and #1009 against QBO before import (§10).

---

## 5. Invoices & QuickBooks

### 5.1 Firestore invoice service (`src/services/invoiceService.ts`)

- `createInvoice()` number: ``INV-${year}-${Date.now().slice(-6)}``. Not sequential, can collide, and **unrelated to QBO numbering**.
- `calculateInvoiceTotals(lines, taxRate, applySalesTax)` taxes the **whole** subtotal, fee lines included.
- `saveDraftInvoiceEdits`, `markInvoiceSent`, `markInvoiceDelivered`, `markInvoicePaid`, `voidInvoice`, `deleteInvoice` are all **direct client writes** (rules: admin/dispatch).
- `generateInvoicePdf()` → callable (`functions/src/callables.ts:182`, `pdf/generateInvoicePdf.ts`); falls back between `total`/`totalAmount`.
- `generateInvoiceForOrder()`, `sendInvoiceEmailForOrder()` call **functions that `deploy.yml` deletes**. The buttons in `OrderManagement.tsx:874`/`:890` will error.

Other invoice-number sources: `onOrderComplete` (`INV-` + 8 digits, dormant) and `importC3Orders` (QBO numbers `1001`–`1005` written into `invoices`).

**UI consumers:** `CustomerRecord.tsx` (create, create-from-order, edit draft), `AgingPage.tsx` (mark paid/void), `AdminDashboard.tsx:232` and `OpsDashboard.tsx:118` (AR KPIs from `invoices` with status `sent`/`overdue`), `RunSummary.tsx:90`, customer `OrdersPage.tsx:189` and `InvoicesPage.tsx`, `pages/billing/BillingDashboard.tsx` (`/ops/billing`, `/crm/billing`), `QuickActionsPage.tsx:170`, and `utils/exportUtils.ts:80` (QuickBooks "IIF-compatible" CSV export).

**Production:** 1 invoice, `void`, orphaned. The `invoices` collection is effectively unused, and QBO is already the real ledger.

### 5.2 Scheduled invoice job

`functions/src/scheduled/overdueInvoiceCheck.ts` runs daily at 09:00 and queries `invoices.status == 'pending'`, a status no invoice ever has, so it's dormant. If statuses were fixed, it would **email dunning notices to customers based on Firestore invoices** (7/30/60/90-day escalation and a credit-hold flag). **Retire it.**

### 5.3 Manual QB fields on orders

| Field | Written by | Prod |
|---|---|---|
| `qbInvoiceNumber` | `updateOrderBillingStatus` (required for `invoice_sent`); direct `updateOrder` in `OrderManagement.tsx` (`QBInvoiceNumberForm`, `QBInvoiceSentForm`, `window.prompt` ≈ line 416); `importC3Orders` | 10/11 orders; values `1001`–`1009`; **#1006 on 2 orders** |
| `invoiceAmount` | `updateOrderBillingStatus` (optional), import | 5/11 |
| `invoiceSentAt`, `readyForInvoiceAt` | callables, import | |
| `paidAmount`, `paidAt` | `updateOrderBillingStatus` (`QBPaidForm`), import, forced client writes | 2 `paid` orders with `paidAmount: 0` |

The model is **1 order ↔ 1 QBO invoice number** (a string, no QBO `Id`, no `SyncToken`, no balance). The MVP needs **N orders ↔ 1 monthly QBO invoice per customer**. Add an `invoiceBatches` (or `qboInvoices`) collection with `qboInvoiceId`, `docNumber`, `customerId`, `periodStart/End`, `orderIds[]`, `lineMap`, `balance`, `status` and `lastSyncedAt`, and keep only `billingBatchId` and `billingStatus` on orders.

### 5.4 QBO integration status

There is **no QBO API integration** anywhere: no OAuth, no tokens, no Intuit SDK, no webhook. Everything QBO-related is manual:
- Admin "Invoice Ready" emails (`onOrderReadyToInvoice`, `onReadyToInvoice`, `markOrderReadyForInvoice`) ask a human to create the invoice in QuickBooks.
- `scripts/update-product-pricing.ts` updates `products.basePrice`/`cost` from a **QuickBooks Products/Services CSV, matched on SKU**.
- Onboarding packet bank details are revealed so a human can enter them in QuickBooks (`revealOnboardingBankDetails`, `markOnboardingBankEntered`, `bankStatus: entered_in_quickbooks`).

### 5.5 Must retire before QBO goes live (duplicate-invoice risk)

| Item | Path | Why |
|---|---|---|
| Firestore invoice creation and status writes | `src/services/invoiceService.ts` (`createInvoice`, `saveDraftInvoiceEdits`, `mark*`, `voidInvoice`, `deleteInvoice`) and their callers in `CustomerRecord.tsx`, `AgingPage.tsx` | Parallel ledger with its own numbers |
| Manual QB number and paid entry | `OrderManagement.tsx` QB forms/prompts; callable `updateOrderBillingStatus`; `orderService.updateOrderBillingStatus` | Superseded by QBO sync |
| "Invoice Ready, create in QuickBooks" emails | `onOrderReadyToInvoice`, `onReadyToInvoice`, `markOrderReadyForInvoice` | Prompt humans to hand-create QBO invoices (and the two triggers duplicate each other) |
| `onOrderComplete` | `functions/src/orders.ts` | Can auto-create Firestore invoices |
| `overdueInvoiceCheck` | `functions/src/scheduled/overdueInvoiceCheck.ts` | Customer dunning from the wrong ledger |
| `generateInvoicePdf` | `callables.ts:182`, `pdf/generateInvoicePdf.ts` | QBO generates the invoice PDF/email |
| AR KPIs from `invoices` | `AdminDashboard.tsx:232`, `OpsDashboard.tsx:118`, `BillingDashboard.tsx` | Must read QBO-synced balances |
| QuickBooks CSV export | `src/utils/exportUtils.ts:80` | Manual re-entry path |
| Dead callers | `generateInvoiceForOrder`, `sendInvoiceEmailForOrder` in `invoiceService.ts` | Target deleted functions |

Keep the existing `invoices` docs read-only, with `source: 'legacy_app'`.

### 5.6 Stripe code (all retire)

The backend is already removed: `deploy.yml` deletes `createSetupIntent`, `createStripePaymentIntent`, `generateInvoiceForOrder`, `processAutopay`, `removePaymentMethod`, `savePaymentMethod`, `sendInvoiceEmailForOrder` and `stripeWebhook`. What remains:
- `functions/package.json` `stripe` dependency.
- `src/services/paymentService.ts` calls the **non-existent** `initiatePayment`, `attachPaymentMethod`, `detachPaymentMethod`. Also `src/hooks/usePaymentMethods.ts`.
- `@stripe/*` web dependencies and `VITE_STRIPE_PUBLISHABLE_KEY`.
- Types: `Customer.stripeCustomerId`, `autopayEnabled`, `autopayStripePaymentMethodId`; `Invoice.stripe*`; `Payment`, `PaymentMethod`.
- Rules: `customers/{id}/paymentMethods`, `payments`.
- `functions/src/mail.ts` `autopayReceiptHtml`; `quotes/approvalWorkflow.ts:63` and `callables.ts:859` read `autopayStripePaymentMethodId`; `lowLevelAlertCheck` autopay draft orders.
- `docs/stripe-go-live.md`, `docs/stripe-testing.md`.

Production has 0 Stripe IDs and 0 payments.

---

## 6. Customers & onboarding

### 6.1 Customer, contact and location schema

The `customers` collection holds **two document shapes**:
- **CRM `Customer`** (`src/types/customer.ts`): `name`, `email`, `phone`, flat `address/city/state/zip`, geocode fields (`lat`, `lng`, `formattedAddress`, `placeId`, `geocodeStatus` set by `geocodeCustomerOnCreate/OnUpdate`), `companyName`, `companyType`, `mainPhone`, `industry`, `taxStatus`, `paymentTerms`, `agreementStatus`, `billingAddress`, `contacts[]`, `locations[]`, `defaultLocationId`, `status` (`active|inactive|hold|archived|deleted`), `creditLimit`, `holdReason`, delivery-contact fields, `setupToken`/`setupTokenExpiry`/`setupComplete`, `deletedAt`/`archivedAt`, Stripe fields.
- **Onboarding `Company`** (`src/types/company.ts`): `companyId`, `companyName`, `companyNameNormalized`, `domain`, `billingAddress {street…}`, `deliveryAddress`, `status`, `setupStep`, `setupComplete`, `paymentMethod`, `billingEmail`, `smsOptIn`/`smsPhone`/`smsConsentAt`, `usageProfile[]`, `businessType`, `taxExempt`/`taxExemptNumber`, `tdddRequired`, `solePractitionerAttestation`, `billingContactName`, `generalManagerName`, `mergedInto`, `pricingUnlocked`.
- **Contacts:** `customers.contacts[]` (`CompanyContact {id, name, role, phone, email, isPrimary, isDeliveryContact}`) on 5 docs. There's no contacts collection (`adminCleanup` references a `contacts` collection that doesn't exist).
- **Locations:** `customers.locations[]` (`CompanyLocation {id, name, shipToAddress, gateAccessNotes, deliveryWindow, storageLocation, safetyNotes, productsUsed}`) **and** `customers/{id}/locations` (`DeliveryLocation {nickname, address, accessNotes, preferredDays, contactName, cylinderStorage, …}`, 0 docs). Orders have `locationId`, but 0 use it. `scripts/backfill-company-location-structure.ts` started migrating to the array model.
- **No QBO linkage field** on customers (no `qboCustomerId`).

### 6.2 Onboarding: three overlapping flows

1. **Self-serve portal wizard.** `pages/public/SignUp.tsx`, `pages/portal/Onboarding.tsx`, `components/onboarding/steps/Step1…Step5`, `CreditApplicationForm.tsx`.
   - Functions in `functions/src/onboarding.ts` (12 callables: `checkForExistingCompany`, `setCompanyClaim`, `revokeCompanyClaim`, join-request and invite callables, `adminAssignUser`, QR setup-link `generateSetupLink`/`getSetupLinkInfo`/`completeAccountSetup`).
   - Triggers `onCustomerCreated` (creates a lead), `onCreditApplicationSubmitted` (emails admin), `onQuoteRequested`, `onCustomerUpdatedPipeline`.
   - Credit application data (incl. **plaintext** FEIN and bank account number) goes to `creditApplications/{companyId}` (0 docs).
2. **Digital onboarding packet (e-signature).** `functions/src/onboardingPackets/*`; UI `src/features/onboarding/*`; public page `/onboard/:token` (`PublicOnboardingPage.tsx`).
   - `createOnboardingPacket` (admin/sales) stores `tokenHash`, emails a link, and attaches **OGS's own W-9** (`functions/assets/OGS_W9.pdf`; `getOnboardingW9`).
   - Customer signs in `SignaturePad.tsx` (drawn or typed). Captured: `esignConsent: true`, `ipAddress`, `userAgent`, `documentHash` (SHA-256).
   - Generates the PSA and ACH-authorization PDFs (`pdf.ts`, versioned text in `psaTemplate.ts`: `psaVersion`, `achVersion`, `rateSchedule`, `onboardingFee`, `askCageChoice`/`cageChoice`). Then OGS `countersignOnboardingPacket`.
   - Bank numbers are **AES-256-GCM encrypted** in `onboardingPackets/{id}/secure/bank` (`crypto.ts`). `revealOnboardingBankDetails` (admin, logged to `accessLog`) → `markOnboardingBankEntered` purges them. Daily `sendOnboardingReminders` at 10:00.
   - Defaults editor: `OnboardingDefaultsEditor.tsx` → `settings/onboardingDefaults` (doc absent).
   - Production: 2 packets (`viewed`, `signed`); 2 customers have `onboardingPacketId`/`onboardingStatus`.
3. **Quote approval** (`quotes/approvalWorkflow.ts`) writes delivery contact, `paymentMethodStatus` and `quoteApprovedAt` onto the customer and creates the order.

### 6.3 Gaps against the MVP onboarding checklist

| MVP item | Exists? |
|---|---|
| PSA (e-sign) | ✅ packet flow (homegrown e-sign; consent, IP/UA and hash captured) |
| ACH authorization | ✅ packet flow, encrypted, purge-after-entry |
| Card authorization | ❌ "card" choice only records a preference (`ACH_CARD_NOTE`). No authorization form. Correctly stores no card data. |
| W-9 | ⚠️ Only **OGS's** W-9 is sent to the customer. Nothing collects the **customer's** W-9. |
| Credit application | ⚠️ Separate portal form, not part of the packet. Plaintext FEIN and bank account. No credit decision workflow beyond `status: pending_review/approved/denied`. |
| Checklist with owner, due date and readiness | ❌ Status is scattered across `agreementStatus`, `onboardingStatus`, `setupStep`, `setupComplete` and `paymentMethodStatus` |

**Document generation (pdfkit):** `pdf/generateInvoicePdf.ts`, `generateQuotePdf.ts`, `generateBillOfLadingPdf.ts`, `generateTermsAcceptancePdf.ts`, `onboardingPackets/pdf.ts`, shared `pdf/layout.ts` and `pdf/companySettings.ts` (reads `settings/company`). Output is registered in `files` via `files/registerGeneratedFile.ts`.

---

## 7. Assets, tanks & inventory

### 7.1 Models

| Model | Collection | Serial? | Custody fields | Prod |
|---|---|---|---|---|
| `Tank` (`src/types/tank.ts`) | `tanks` + mirror `customers/{id}/tanks` + `tanks/{id}/events` | `serialNumber` (required, 13/13) | `customerId` (required at creation), `status` (`available|on_truck|deployed|returned|inspection`), `driverId/Name`, `loadedAt`, `ownership` (`company|customer`), `currentLevelPct`, `rentalStartDate`, `monthlyRate`, `last/nextInspectionDate` | 13 tanks; **all point to one non-existent customer**; 0 events |
| `Cylinder` (`src/types/cylinder.ts`) | `cylinders` (doc ID = QR `cylinderId`) | the QR id is the serial | `status` (`available|onTruck|atCustomer|returned|maintenance`), `currentRunId`, `currentCustomerId` | **0 docs** |
| `ManifestItem`, `CylinderFlag` | `runs/{id}/manifest`, `runs/{id}/flags` | | | 0 / 0 |
| Cages, dollies | — | — | — | **No model.** Cages exist only as a product (`PRO-CAGE-RENTAL`) and `cageChoice` on onboarding packets. |

### 7.2 Assignment to customers

- **Tanks:** `src/services/tankService.ts` has `createTank` (status `available`, with a required `customerId` even though it sits in the warehouse), `loadTankToTruck`, `deliverTankToCustomer` (`on_truck → deployed`, sets `customerId`), `checkInEmptyTank` (`deployed → returned`), and `addTankEvent`.
- **Mirror bug** (`tankService.ts:130-146`): `updateTank` writes the mirror at the **previous** `tank.customerId`, so a reassignment never creates the new customer's copy. Driver mirror writes are denied by rules (`customers/{id}/tanks` write = dispatch), so `deliverTankToCustomer` run by a driver **rejects after the top-level write has already succeeded**.
- **Cylinders:** QR scanning in `src/hooks/useTruckLoad.ts` and `features/driver/pages/TruckLoadPage.tsx` sets `status: onTruck` and `currentRunId`. **Nothing ever sets `atCustomer` or `currentCustomerId`**, and the driver rule doesn't allow writing `currentCustomerId`. `generateRunManifest` (`functions/src/generateRunManifest.ts`) is a **TODO stub** that only sets `loadStatus`. `onCylinderFlagged` is a stub that writes to `alerts`.
- **Pages:** `features/operations/pages/TankInventory.tsx` (1,620 lines; `/ops/tanks` via `OpsTanksPage`), `InventoryPage.tsx` (`/ops/inventory`, being rewritten in the working tree), driver `TruckPage`/`TruckLoadPage`, customer `TankLevels.tsx`, and `useCustomerTanks`, which reads the **mirror**.
- **Jobs that depend on tanks:**
  - `onDeliveryComplete` raises `currentLevelPct` using `capacityGallons`, a field that doesn't exist, so it defaults to 500.
  - `lowLevelAlertCheck` (daily 08:00) emails customers when below 25%.
  - `certExpiryCheck` (Monday 07:00) flags `nextInspectionDate`.

### 7.3 Rental and recurring charges

**There is no rental billing engine.** What exists:
- `Tank.monthlyRate` (3 tanks) and `rentalStartDate`: never read by any billing code.
- Products `RENTAL-CYLINDER-MONTHLY` ($5.40), `RENTAL-VGL-MONTHLY` ($33.48), `PRO-CAGE-RENTAL` ($5, `chargedDaily: true`); fees `CYL-DEP` $150, `CYL-LOSS` $250, `CYL-DMG` $125.
- Quote-time math only: `lineItemPricing.ts` `isDailyChargeCategory` (Fees, Rentals) and `billableQuantity = quantity × rentalDays`. QuoteEditorPage/QuoteBuilder have a "Tank rental" add-on (rate × months, synthetic `productId: 'rental'`).

Daily rent per asset per customer needs new collections. Suggested: `assets` (one model for cylinder, cage, dolly and tank, with `serial`, `type`, `productId`/`rentalItemId`), `assetCustody` (custody intervals with `customerId`, `locationId`, `from`, `to`, `orderId` evidence), and a monthly rent accrual that feeds the QBO batch.

---

## 8. Pricing

| Piece | Where | Notes |
|---|---|---|
| Master price list | `products` (32), page `features/crm/pages/PriceList.tsx` (`/admin/pricing`, `/crm/price-list`), `MerchandisingPanel.tsx` (storefront visibility/order) | `basePrice` (= `pricePerUnit`), `unit`, `category`, `chargedDaily`, `rentalPrice`. Writes are admin-only, and `productService.ts:118` also checks the role client-side. |
| Internal cost and margin | `productPricing/{productId}` (18): `cost`, `minMarginPercent`, `minPrice` | `productService.ts:125` `computeMinPrice = cost / (1 − margin)`; `fallbackCost = basePrice × 0.75` when cost is missing (`:139`); default margin `DEFAULT_MARGIN_DECIMAL`. Rules keep cost off `products` (`hasNoInternalPricingFields`). |
| Line-item margin engine | `features/shared/line-items/lineItemPricing.ts` (`DEFAULT_MIN_MARGIN 0.2`, `calculateMinPrice`, `calculateMarginPercent`, `recalculateLineItem`), `LineItemsEditor.tsx`, `lineItemPermissions.ts` | Reusable logic; the floor is **UI-only** for non-admins |
| Customer-specific price | `customers/{id}/productPricing/{productId}` (3): `price`, `source` (`manual|quote`), `quoteId`, `setAt`, `setBy`; `customerPricingService.ts`; CustomerRecord "Product Pricing" tab; set on quote acceptance | **Only consumed by the customer portal** (`OrderPage.tsx:1401`, `MyProducts.tsx`). Staff order entry (`OrderManagement`), delivery repricing (`finalize*`: quoted line → `product.pricePerUnit` → `basePrice`) and recurring runs (`routeSchedule` line price) all **ignore** it. |
| Quote builder | `QuoteEditorPage.tsx` (`/crm/quotes/new`, `/:quoteId`) **and** `QuoteBuilder.tsx` (`/crm/quotes` via the `QuotesPage` re-export); `quoteService.ts`; PDF and email `generateQuotePdf`; public accept `/quote/:quoteId` (`getPublicQuote`, `respondToQuotePublic`) | Two builder implementations. Prod: 7 quotes, none accepted. |
| Delivery fee | `settings/delivery` tiers (doc absent, so defaults 35/50/75) and `DeliverySettings.tsx` | **No per-customer delivery fee** (§4.5) |
| Sales tax | Per order `applySalesTax`/`salesTaxRate`; customer `taxStatus`/`taxExempt` | No tax-code mapping. Production shows mixed tax bases (8% on product+fees for #1001; 7% on product only for #1002). In QBO-first billing, let QBO compute tax. |
| QBO price sync | `scripts/update-product-pricing.ts` (CSV, match on `sku`) | One-way and manual |

---

## 9. Cloud Functions & email

**78 functions are deployed, matching `functions/src/index.ts` exactly.** All are v2, in `us-central1`, on Node 22. `onOrderStatusChange.ts`, `generateRouteOrders.ts` (stub) and `callables.ts` `sendOrderEstimate` exist in source but are **not exported**. `delivery/finalizeSignedDelivery.ts.bak` is a stale copy.

### 9.1 Inventory

| Function | Trigger | Purpose | Status |
|---|---|---|---|
| `onUserCreated` | fs create `users/{id}` | Set claims `{role, customerId}` | Active; drops `companyId` |
| `onUserRoleUpdated` | fs update `users/{id}` | Sync claims | Active; **wipes `companyId`** |
| `setUserRole` | callable (admin) | Set role | Active; drops all scoping claims |
| `adminCreateUser`, `adminDeleteUser`, `adminUpdateUserCompany`, `sendUserPasswordResetEmail` | callable (admin) | Staff and portal user admin | Active |
| `clearAllTestData` | callable (admin, `confirmText: 'DELETE'`) | Recursively deletes customers, orders, invoices, quotes, runs, payments, leads and files | **Dangerous in prod** |
| `importC3Orders` | callable | One-time import of QBO invoices 1001–1005 for one customer | Done; template for the YTD import |
| `onOrderComplete` | fs update `orders` | Firestore invoice + email on `completed` | Dormant (invalid status) |
| `onDeliveryComplete` | fs update `runs/{r}/stops/{s}` | Order delivered/ready, tank level, email, run completion | Active, unproven in prod |
| `onOrderReadyToInvoice`, `onReadyToInvoice` | fs update `orders` | "Create invoice in QuickBooks" admin email | Active; **duplicates** |
| `finalizeSignedDelivery` / `adminFinalizeDelivery` | callable | Signature, BOL, reprice, email | Active; duplicated code |
| `markOrderReadyForInvoice`, `updateOrderBillingStatus` | callable (admin) | Manual QB billing states | Active (bypassable) |
| `onRunCreated` | fs create `runs` | Driver notification | Active |
| `generateRunManifest` | fs create `runs` | Truck manifest | **Stub** |
| `onCylinderFlagged` | fs create `runs/*/flags` | Writes to `alerts` | **Stub** |
| `geocodeCustomerOnCreate/OnUpdate`, `backfillGeocodeCustomers` | fs / callable | Google geocoding (`GOOGLE_MAPS_SERVER_KEY`) | Active |
| `optimizeRoute`, `optimizeOrderRoute` | callable | Google Routes stop ordering | Active, overlapping |
| `generateInvoicePdf` | callable | Firestore invoice PDF | Retire with QBO |
| `generateQuotePdf`, `getPublicQuote`, `respondToQuote`, `respondToQuotePublic` | callable | Quote PDF/email, public accept → order | Active |
| `onQuoteSent` | fs write `quotes` | `pricingUnlocked`; fail-safe order on accept | Active; fee double count |
| `onQuoteRequested`, `onCreditApplicationSubmitted` | fs | Emails | Active |
| `backfillMissingLeads`, `matchLeadsToCustomers` | callable | Lead/customer reconciliation | Utility |
| `onCustomerCreated`, `onCustomerUpdatedPipeline` | fs | Lead creation and stage sync | Active |
| `calculateLeadValue`, `logLeadActivity`, `advanceLeadStage`, `markLeadWon`, `markLeadLost`, `assignLead`, `scheduleFollowUp` | callable | Sales pipeline | Active |
| 12 onboarding callables (§6.2) | callable | Portal self-serve and invites | Active |
| 10 onboarding-packet callables (§6.2) | callable | E-sign packets | Active |
| `submitWelcomeInquiry` | callable (public) | `/welcome` form, emails a hard-coded staff address | Active |
| `submitOrderRequest`, `submitOrderRequestPublic` | callable; https (Hosting rewrite `/api/submit-order-request`) | Public order-request embed → zero-priced `pending` order | Active (0 requests) |
| `healthCheck` | https | Probe | Active |
| **Scheduled** | | | |
| `alertUnassignedLead` | hourly | Unassigned-lead alerts | Active |
| `generateRecurringRuns` | 05:05 daily | Runs and route orders from `recurringRuns` (fee 0) | Dormant (0 templates; collection has no rule) |
| `scheduleRecurringOrders` | 06:00 daily | Orders from `routeSchedule` | Dormant; **overlaps** the above |
| `sendFollowUpReminders` | 07:00 daily | Sales follow-ups | Active |
| `certExpiryCheck` | Mon 07:00 | File and tank inspection expiry | Active |
| `checkStaleLeads`, `lowLevelAlertCheck` | 08:00 daily | Stale leads; low tank email (+ autopay draft orders) | Active |
| `overdueInvoiceCheck` | 09:00 daily | Dunning on Firestore invoices | Dormant; **retire** |
| `sendOnboardingReminders` | 10:00 daily | Packet reminders | Active |
| `purgeDeletedCustomers` | 03:00 daily | Hard delete after 30 days, no cascade | Active; creates orphans |

All schedules use `America/New_York`.

### 9.2 Email

- **Provider: Resend, not SendGrid.** `functions/src/email/sendEmail.ts` sends from `noreply@ohiogassupply.com` with reply-to `support@ohiogassupply.com` and logs each send to `emailLogs`.
- `functions/src/email/templates.ts` still documents **SendGrid dynamic templates**, but the IDs are placeholders (`d-ORDER_CONFIRMATION_TEMPLATE_ID` etc.). `sendTemplateEmail()` ignores the template and renders a **generic key/value table** (`renderTemplateFallbackHtml`). Any email sent through `sendTemplateEmail` (order confirmation, `sendOrderEstimate`) is effectively unbranded debug output.
- Real emails are inline HTML in each function (delivery confirmed, invoice ready, quote, onboarding `onboardingPackets/emails.ts`). `settings/emailTemplates` + `EmailTemplates.tsx` customize quote emails only.
- **Deliverability:** 43 of 126 logged sends `failed`.
- **There is no customer delivery-confirmation-request email** (schedule → customer confirms/changes). The MVP's confirm step is net-new.
- Emails hard-code `https://app.ohiogassupply.com/...` links.

---

## 10. YTD 2026 import readiness

### 10.1 What the app already stores that can link to QBO

| Link | Present? | Detail |
|---|---|---|
| QBO invoice **number** on orders | Partial | `orders.qbInvoiceNumber` on 10/11 (`1001`–`1009`), string `DocNumber` only. **No QBO `Invoice.Id`.** #1006 is duplicated. |
| QBO invoice numbers in `invoices` | Historical | `importC3Orders` wrote 1001–1005, later voided or deleted (1 orphan remains) |
| QBO **Customer** id | ❌ | No `qbo*` field on any customer (checked all keys in prod) |
| QBO **Item** id | ❌ | No `qbo*` field on products. `sku` is present on all 32 products and was used to match QBO's Products/Services export (`scripts/update-product-pricing.ts`). |
| Product names vs QBO item names | Unverified | Firestore names are display-style (`"Propane – 33 lb."`, `"Delivery Fee"`). Imported C3 descriptions differ ("Scheduled delivery service.", "Hazmat and regulatory compliance fee."). Duplicate fee and propane products (§3.4) will create ambiguous matches. |

### 10.2 Matching strategy

**Customers (Firestore → QBO Customer):**
1. Add `customers.qbo = { customerId, displayName, syncToken, lastSyncedAt }`.
2. Match by exact normalized `DisplayName`/`CompanyName` against `name`/`companyName`/`legalName`, using `companyNameNormalized` logic from onboarding (`functions/src/utils/companyName.ts`).
3. Tie-break on `PrimaryEmailAddr` domain vs `email`/`billingEmail`, and on `BillAddr` postal code vs `zip`.
4. Send anything ambiguous to a manual review queue. Don't auto-create.
5. Because only 4 customers are active, it's likely simpler to **create Firestore customers from QBO** for every customer with a 2026 invoice, then merge the 4 existing ones. Exclude the 5 `deleted` docs.

**Products (Firestore → QBO Item):**
1. Add `products.qbo = { itemId, name, sku, type, incomeAccountRef }`.
2. Match on `Item.Sku` = `products.sku`, then on exact `Item.Name`. Map the fee items explicitly (`Delivery Fee`, `Hazmat Fee`, emergency, deposit/loss/damage).
3. **Resolve duplicates before matching:** `HAZMAT-FEE` vs `FEE-HAZMAT`, `PROPANE-33LB` vs `PROP-33LB-EXCH`.
4. QBO items with no Firestore product (likely, since QBO is the price source of truth) should be **created from QBO**. The MVP makes QBO authoritative for products and standard rates.

**Invoices (QBO → historical orders):** pull all 2026 invoices with `TxnDate >= 2026-01-01`. Treat existing orders with a `qbInvoiceNumber` as already-linked and upsert by `DocNumber` + `CustomerRef`, following the idempotent pattern in `importC3Orders.ts` (`findOrderByInvoiceNumber`). Before importing, **reconcile #1006, #1008 and #1009** against QBO: Firestore totals are inflated by $34.50 on #1008 and #1009, and #1006 is on two orders.

### 10.3 Fields a historical order built from a QBO invoice will be missing

| Missing / unreliable | Why |
|---|---|
| `deliveredAt`, `scheduledAt`, `requestedAt` | QBO has only `TxnDate`, `DueDate` and optional `ShipDate` (C3 had ship dates; most won't) |
| `locationId`, delivery address and contact | QBO `ShipAddr` is free text; no OGS location id |
| Run, stop, driver, BOL, signature, `receivedByName`, photos | Not in QBO |
| Asset movements (serials delivered/returned, cages, dollies) | Not in QBO. Custody history can't be rebuilt from invoices. |
| `deliveredLineItems` vs ordered quantities | QBO has billed quantities only |
| `productId` | Only if the QBO `ItemRef` maps (§10.2); otherwise a placeholder product |
| `deliveryFee` / `hazmatFee` as fields | They are QBO lines. The import should **keep them as lines** (the target model), not populate the legacy fields. |
| `salesRepId` (for the leaderboard) | QBO `SalesRep` is only present if the company uses it; otherwise needs a manual mapping per customer |
| `quoteId`, `orderType`, `deliveryTier`, `statusHistory` | Not in QBO; set `source: 'qbo_import'`, `orderType: 'historical'` |
| Many orders per invoice | A monthly batched QBO invoice holds several deliveries. Split by `ShipDate`/line `ServiceDate` if they're populated; otherwise import as one historical order per invoice. |
| Payment status | Pull `Balance` and the linked `Payment` txns rather than copying `paidAmount` |

---

## 11. Verdict table

**REUSE** = keep as is. **ADAPT** = keep and change. **MIGRATE** = keep the data only. **RETIRE** = remove.

### Platform and config

| Item | Verdict | Reason |
|---|---|---|
| Firebase project `ogs-portal`, Auth | REUSE | Same project is required; Auth is sound |
| Custom-claims role model | ADAPT | Single claim writer; client reads claims; new staff billing role (not `billing`) |
| `firestore.rules` | ADAPT | Server-validate order/billing fields, close the customer-create and portal-update holes, add missing collections, fix portal order reads |
| `storage.rules` | ADAPT | Use `companyId`; stop relying on tokenized public URLs for signatures, BOLs and onboarding PDFs |
| `firestore.indexes.json` | ADAPT | Deploy it in CI; extend it for new queries |
| `firebase.json` / `.firebaserc` | ADAPT | Hosting targets plus a second Functions codebase |
| `deploy.yml` / `ci.yml` | ADAPT | Target-scoped deploys, deploy storage and indexes, real typecheck, build functions in CI, set reCAPTCHA key |
| Resend `sendEmail` + `emailLogs` | REUSE | Sound; add retry and alerting on failures |
| `templates.ts` / `sendTemplateEmail` | RETIRE | Fake SendGrid IDs; renders debug tables |
| pdfkit layout (`pdf/layout.ts`, `companySettings.ts`) | REUSE | Shared PDF chrome |
| `files` registry (`registerGeneratedFile.ts`) | ADAPT | Good pattern; 29 orphans; add access control instead of public tokens |
| `notifications` + `createNotification` | ADAPT | Role broadcasts are unreadable; fan out per user |
| Geocoding triggers | REUSE | Work; point them at the new location model |
| `optimizeRoute` / `optimizeOrderRoute` | ADAPT | Merge the two into one |

### Services and functions

| Item | Verdict | Reason |
|---|---|---|
| `users` collection and admin user callables | REUSE / ADAPT | Fix the claim writes in `setUserRole` |
| `onUserCreated`, `onUserRoleUpdated`, `setUserRole`, `setCompanyClaim` | ADAPT | Consolidate into one full-claim writer |
| `clearAllTestData` | RETIRE | Prod-destructive |
| `customers` data | MIGRATE | Normalize to one schema; 4 active docs |
| `customerService.ts` | ADAPT | Rewrite against the normalized schema |
| `contacts[]` / `locations[]` arrays and `locations` subcollection | MIGRATE | Pick one model (subcollections recommended for history and permissions) |
| Onboarding wizard + `onboarding.ts` callables | REUSE (portal) | Customer self-serve stays on the portal |
| Onboarding packets (`onboardingPackets/*`) | ADAPT | Good e-sign core with encrypted bank details; add customer W-9 upload, credit app and card auth; versioned templates |
| `creditApplications` | ADAPT | Encrypt FEIN and bank refs; fold into the onboarding checklist |
| `orders` data | MIGRATE | 11 docs; normalize lines, put the fee in a line, split operational and billing status |
| `orderService.ts` (`calculateOrderPricing`, `VALID_TRANSITIONS`, `createBatchOrders`) | RETIRE | Client-side pricing, forced transitions, $35 default |
| `transitionOrderStatus(force)` | RETIRE | Bypasses the billing state machine |
| `OrderManagement.tsx` order-create pricing | RETIRE | Source of the double-counted fee |
| `onQuoteSent` fail-safe order creation | ADAPT | Keep `pricingUnlocked`; fix or remove the order creation (double fee, $35 default, no tax) |
| `respondToQuote*` / `approvalWorkflow.ts` | ADAPT | Reuse acceptance; route order creation through one server pricing function |
| Quote data and `quoteService.ts` | ADAPT | Keep; collapse the two builders |
| `generateQuotePdf` | REUSE | Works |
| `finalizeSignedDelivery` | ADAPT | Make the signature optional, reprice via one shared server function, drop admin CC spam, emit asset movements |
| `adminFinalizeDelivery` | RETIRE | Merge into the above with role-based branching |
| `generateBillOfLadingPdf` | REUSE | Works |
| `onDeliveryComplete` | ADAPT | Fix `capacityGallons`; one completion path |
| `runs`, `stops` and run services | ADAPT | Thin usage (1 run); keep the model, rebuild the UI |
| `generateRecurringRuns` + `scheduleRecurringOrders` | ADAPT | Merge into one recurring engine; apply customer delivery fee and pricing |
| `generateRouteOrders.ts`, `onOrderStatusChange.ts`, `finalizeSignedDelivery.ts.bak`, `sendOrderEstimate` | RETIRE | Dead or unexported |
| `generateRunManifest`, `onCylinderFlagged` | RETIRE | Stubs; rebuild with custody |
| `markOrderReadyForInvoice`, `updateOrderBillingStatus` | RETIRE | Replaced by QBO batch and sync |
| `onOrderReadyToInvoice`, `onReadyToInvoice` | RETIRE | Duplicate "create in QuickBooks" emails |
| `onOrderComplete` | RETIRE | Creates Firestore invoices |
| `invoices` data | MIGRATE | Read-only legacy (1 void doc) |
| `invoiceService.ts` | RETIRE | Parallel ledger |
| `generateInvoicePdf` | RETIRE | QBO renders invoices |
| `overdueInvoiceCheck` | RETIRE | Wrong ledger |
| `AgingPage`, `BillingDashboard`, AR KPIs | RETIRE | Rebuild on QBO-synced data |
| `exportUtils` QuickBooks CSV | RETIRE | Manual re-entry path |
| Stripe deps, `paymentService.ts`, `usePaymentMethods`, `payments`, `paymentMethods`, autopay fields | RETIRE | Backend gone; 0 data |
| `products` data | MIGRATE | Dedupe; add `qbo.itemId`; QBO becomes the price authority |
| `productService.ts` margin helpers / `lineItemPricing.ts` | ADAPT | Logic is sound; enforce the floor server-side |
| `productPricing` (internal cost) | REUSE | Keep; rename the collection or doc semantics to avoid confusion |
| `customers/{id}/productPricing` + `customerPricingService.ts` | ADAPT | Make it the single price resolver for all order paths |
| `settings/delivery` tiers | ADAPT | Add a per-customer delivery fee with the tier as default |
| `tanks` data | MIGRATE | 13 serials; all orphaned. Re-home into the new `assets` model. |
| `tankService.ts` + mirror subcollection | RETIRE | Mirror bug and permission failures |
| `cylinders`, `useTruckLoad`, `TruckLoadPage` | ADAPT | Reuse the QR scan; write custody server-side |
| `lowLevelAlertCheck`, `certExpiryCheck` | ADAPT | Re-point to `assets`; drop autopay drafts |
| `purgeDeletedCustomers` | ADAPT | Cascade, or switch to archive-only |
| Leads, pipeline callables, scheduled lead jobs | ADAPT | Working; reconcile 24 orphan leads |
| `salesDashboardService.ts` | ADAPT | Uses quote totals and `quote.createdBy`; the leaderboard must use delivered or invoiced revenue per `salesRepId` (from QBO sync) |
| `importC3Orders` | ADAPT | Pattern for the YTD QBO importer; then retire |
| `scripts/*` (fix-invoice-*, diagnose-invoices, import-c3-*) | RETIRE | One-offs; one script has the wrong project ID |
| `scripts/update-product-pricing.ts` | RETIRE | Replaced by QBO Item sync |
| `submitOrderRequest(Public)` + embed | REUSE | Public intake; route into the new order inbox |
| `submitWelcomeInquiry` | REUSE | Marketing form (hard-coded recipient) |
| Customer portal SPA (`src/` `/portal/*`, public pages) | REUSE (as is) | Stays live; staff routes are removed after cutover |
| All staff UI in `src/` (`/admin`, `/ops`, `/crm`, `/driver`) | RETIRE | Replaced by the new app (dead pages already present: `pages/ops/sales/*`) |

---

## 12. Risks and blockers (ranked)

1. **Duplicate or incorrect billing at cutover.** As long as any of these remain reachable — `invoiceService`, the manual QB number forms, the "create in QuickBooks" emails, `onOrderComplete` or `overdueInvoiceCheck` — staff can bill a delivery twice. The live data already shows a duplicate QB number (#1006) and $34.50 overstatements (#1008, #1009). **Blocker:** retire §5.5 and reconcile these three invoices before enabling QBO invoice creation.
2. **No QBO integration exists.** OAuth, token storage and refresh, Customer/Item mapping, invoice create, payment and webhook sync, plus error handling all need to be built from scratch. Intuit app setup, production keys and the OAuth redirect domain (new Hosting site) have lead time.
3. **Delivery-fee and pricing logic is spread across 12 sites with no single source.** Until one server-side pricing function owns subtotal, fees and tax, every new path will repeat the double count. Tax basis is inconsistent between existing QBO invoices (fees taxed vs not), so a decision is needed on whether QBO computes tax.
4. **Claims vs Firestore role drift.** Three functions overwrite claims and drop `companyId`/`customerId`. The UI reads Firestore while rules read claims, so users can see screens they can't use, or the reverse. All 9 portal users already point at deleted companies. Fix before building role-based staff screens.
5. **Deploy collisions in the shared project.** Single Hosting config, single Functions codebase deployed with `--force`, and rules deployed from the portal pipeline: a deploy of either app can delete the other's functions or break its rules. Do §1.6 before the first staff-app deploy.
6. **Server-side enforcement gaps.** Dispatch and driver can write any order status or amount; sales pricing floors are UI-only; any user can create a customer; portal users can raise their own credit limit. The new app's controls are only as strong as the rules and callables.
7. **Asset custody and daily rent are greenfield.** There is no asset model for cages or dollies, no custody history (0 events), cylinder tracking has never been used, the manifest generator is a stub, and existing tank data is orphaned. Serial-level billing accuracy depends on driver capture that doesn't exist yet.
8. **YTD import fidelity.** QBO invoices lack delivery dates, locations, assets, reps and per-delivery splits for batched invoices. Customer and item matching has no existing keys and there are duplicate products. Expect manual review queues.
9. **Sensitive data handling.** Plaintext FEIN and bank account numbers in `creditApplications`. Public tokenized URLs for signatures, BOLs and onboarding PDFs. App Check is off in production. Local `.env.local` points at production.
10. **Data hygiene and cascades.** `purgeDeletedCustomers` orphans users, tanks, leads and files; 29 of 65 files and 24 of 27 leads are already orphaned. The rebuild should not inherit hard-delete without cascades.
11. **Email reliability.** 34% of logged sends failed. Generic template emails are still in the code. Admin mailboxes get duplicate "invoice ready" mail. The customer confirmation-request email the MVP depends on doesn't exist.
12. **Rules drift vs code.** Client features use collections with no rules (`recurringRuns`, `routeSchedule`, `auditLog`, …). Either those features are broken in production or the deployed rules differ from the repo. Confirm the deployed ruleset before treating `firestore.rules` as the baseline.
13. **Uncommitted work in progress.** 19 modified files and a new `OrdersWorkspacePage` are uncommitted, and they change admin/sales home routes. Commit or discard them before branching the rebuild, so the portal deploy from `main` stays predictable.
