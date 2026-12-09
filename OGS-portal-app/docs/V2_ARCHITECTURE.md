# OGS v2 app: architecture

The v2 app is the mobile-first replacement for the current OGS app. It runs in the **same Firebase project (`ogs-portal`)** as the legacy app. Until cutover, the two are built, deployed and versioned separately, and the legacy app stays live and unchanged.

The v2 app shares no code with the legacy app. It reads only its own role claim (`appRole`), and it writes only to its own collections (`v2_*`), until a feature deliberately migrates legacy data.

- Cutover and legacy retirement: [CUTOVER.md](CUTOVER.md).
- Background on the legacy system: [REBUILD_AUDIT.md](REBUILD_AUDIT.md).

## Folder structure

```
OGS-Portal/                          git root
├── .github/workflows/
│   ├── deploy-production.yml        legacy: hosting:legacy, functions:legacy, firestore:rules (push to main)
│   ├── deploy-v2.yml                v2:     hosting:v2, functions:v2 (push to branch v2)
│   ├── ci-v2.yml                    v2 PR checks (shared, app, functions, rules + integration tests)
│   └── ci.yml                       legacy PR checks (unchanged)
└── OGS-portal-app/                  Firebase project root (firebase.json, .firebaserc, firestore.rules)
    ├── src/, functions/, dist/      legacy app (unchanged; retired at cutover)
    ├── packages/shared/             @ogs/shared: types, converters, money, dates, pricing, rent
    │   └── src/                     (pure TS, no SDK imports; unit-tested; used by app-v2 AND functions-v2)
    ├── app-v2/                      v2 web app (Vite + React + TS strict)
    │   ├── index.html               inline boot screen, so something paints before JS loads
    │   ├── public/brand/            OGS logo (on-light / on-dark SVG), favicon
    │   ├── .env.example             every env var, documented
    │   ├── .env.emulator            committed, emulator-only values
    │   └── src/
    │       ├── main.tsx             entry: AuthProvider + RouterProvider
    │       ├── app/
    │       │   ├── sections.ts      THE section list: path, label, icon, roles, lazy page
    │       │   ├── router.tsx       route tree (sign-in, guard, shell, sections, 404)
    │       │   └── routeElements.tsx
    │       ├── auth/
    │       │   ├── roles.ts         AppRole, parseAppRole (reads the `appRole` claim only)
    │       │   ├── AuthProvider.tsx onIdTokenChanged → { user, role } from the ID token
    │       │   ├── authContext.ts   useAuth, useSignedInUser
    │       │   └── guards.tsx       RequireAppUser (route), RequireSection (per section)
    │       ├── components/states/   LoadingState, ErrorState, EmptyState, OfflineBanner,
    │       │                        OfflineState, PermissionDenied, RouteError, useOnlineStatus
    │       ├── shell/               AppShell (bottom tabs on phone, sidebar ≥ 768px), icons, PageHeader
    │       ├── pages/               one folder per section + SignInPage, NotFoundPage
    │       ├── lib/
    │       │   ├── env.ts           typed env + config validation
    │       │   ├── firebase.ts      app + App Check + Auth (the only SDK parts in the first bundle)
    │       │   ├── firestore.ts     lazily loaded, typed v2 collection refs (shared converters)
    │       │   └── functions.ts     lazily loaded, typed callables, region us-east5
    │       └── styles/              tokens.css (brand), base.css
    ├── functions-v2/                Cloud Functions, codebase "v2", region us-east5 (Node 22, TS)
    │   ├── build.mjs                esbuild: bundles src + @ogs/shared into lib/index.js
    │   ├── src/
    │   │   ├── runtime.ts           setGlobalOptions({ region: 'us-east5' }); imported FIRST everywhere
    │   │   ├── index.ts             exports (region.test.ts checks every export is us-east5)
    │   │   ├── roles.ts             mergeAppRole (pure, unit-tested)
    │   │   ├── setUserRole.ts       admin-only callable, App Check enforced
    │   │   ├── orders.ts            createOrder, updateOrderDraft, releaseOrder
    │   │   ├── counters.ts          nextOrderNumber (OGS-00001) in the caller's transaction
    │   │   ├── assets.ts            recordAssetMovement, onAssetMovementCreated, rebuildAssetBalances
    │   │   ├── rent.ts              calculateRent (callable) + calculateRentForCustomer
    │   │   └── lib/                 callable validation helpers, Admin SDK converter adapter
    │   ├── test-rules/              Firestore rules tests for every v2 block (emulator)
    │   ├── test-integration/        callables + trigger against Auth/Functions/Firestore emulators
    │   └── scripts/bootstrap-admin.mjs   one-time: grant appRole=admin to an email
    └── scripts/cleanup-legacy.ts    one-time legacy Firestore cleanup (keeps orders + v2_*)
```

ESLint blocks imports from the legacy app (`no-restricted-imports` in `app-v2/eslint.config.js`).

## Firebase layout

### Hosting

| Target | Site | Public dir | Deployed by | Notes |
| --- | --- | --- | --- | --- |
| `legacy` | `ogs-portal` (default site, serves `app.ohiogassupply.com`) | `dist` | `deploy-production.yml` | config unchanged, now named |
| `v2` | `ogs-app-v2` | `app-v2/dist` | `deploy-v2.yml` | SPA fallback; `/assets/**` cached as immutable for 1 year; `index.html` no-cache; `nosniff`, `X-Frame-Options: DENY`. No custom domain until cutover. |

### Functions

| Codebase | Source | Region | Contents |
| --- | --- | --- | --- |
| `legacy` | `functions/` | `us-central1` | all 80 legacy functions (code unchanged) |
| `v2` | `functions-v2/` | `us-east5` | `setUserRole`, orders, customers, catalog, assets, `calculateRent`, plus workflow steps 2–5: `scheduleOrder`, `confirmByPhone`, `orderLink` (public HTTPS, Hosting `/r`), `confirmationSweep` (hourly), `recordDelivery`, `reviewDelivery`, `markReadyToBill`, `getDeliveryFile`; bundled in a `predeploy` hook |

The v2 functions run in **us-east5** for two reasons:

- It is the Firestore database's region, so function and data are colocated.
- A function's identity is *region + name*. The legacy codebase already has a function called `setUserRole` in us-central1. If v2 shared that region, the first v2 deploy would take over the legacy function and replace its code. In us-east5 they are two separate functions.

Set the region only in `functions-v2/src/runtime.ts`; never pass a per-function `region`. Every function module imports `./runtime` as its first import: under bundling, ES module order means a module's `onCall(...)` runs before the entry file's body, so a `setGlobalOptions` call in `index.ts` alone would come too late. `src/region.test.ts` fails the build if any export is not in us-east5. The client must call us-east5 too (`V2_FUNCTIONS_REGION` in `app-v2/src/lib/functions.ts`).

### Firestore

The two apps share one `firestore.rules` file. **Only the legacy workflow deploys it, from `main`.** A rules change made on the `v2` branch goes live only once it is merged to `main`.

The v2 additions are:

- **Helpers that read `request.auth.token.appRole`:**
  - `isAppUser()`: admin, staff or driver;
  - `isAppAdmin()`;
  - `isAppStaff()`: admin or staff;
  - `isAppDriver()`.

  The legacy rules already define `isAdmin()` and `isDriver()`, which read the legacy `role` claim. The rules engine refuses two functions with the same name (I checked this against the emulator), and the existing rules stay unchanged, so the v2 helpers carry an `isApp` prefix. At cutover they are renamed (see CUTOVER.md).
- **One explicit block per v2 collection** (see "Data layer" below for who may do what).
- **A `v2_*` catch-all that denies everything** below them, so a new `v2_` collection is closed until it gets a block.

Tests in `functions-v2/test-rules/` cover an allowed and a denied case for every block, the catch-all, and that `appRole` grants nothing in the legacy rules.

## Data layer

The model is `docs/ogs-v2-data-model.md`. Its code lives in `packages/shared` (`@ogs/shared`), the single source of truth for both sides:

- **`types.ts`**: one interface per document, with absent values as `null`; **`collections.ts`**: collection names, paths and deterministic ids (e.g. `assetBalanceId`); **`converters.ts`**: SDK-agnostic converters, adapted by `clientConverter` (app-v2) and `adminConverter` (functions-v2).
- **`money.ts`**: integer cents only. `formatCents` and `parseDollarsToCents` do no floating-point arithmetic.
- **`domain/pricing.ts`**: price resolution (override with a reason, admin/staff only → customer price in effect → standard rate), the single delivery-fee line, and totals (`total = Σ line totals = subtotal + fee`).
- **`domain/rent.ts`**: `computeRent`, which sums end-of-day balances × daily rate. The delivery day counts; the return day does not.
- **`api.ts`**: request and response types for every callable.

app-v2 resolves `@ogs/shared` through a Vite alias and a tsconfig path. Cloud Functions uploads only `functions-v2/`, so `build.mjs` (esbuild) inlines the shared code into `lib/index.js`. npm dependencies stay external.

### Who writes what

| Collection | Read | Client write | Server write |
| --- | --- | --- | --- |
| `v2_orders` | admin, staff; a driver only where `schedule.assignedUid == uid` | admin/staff: **drafts only**, and only `customerId, locationId, requestedDate, fulfilledBy, lines, status, source`, with status staying `draft` | `createOrder`, `updateOrderDraft`, `releaseOrder` |
| `v2_orders/*/events` | admin, staff | none | every order callable (doc id = `requestId`) |
| `v2_customers` + `contacts`, `prices`, `documents`, `events` | admin, staff | none | `saveCustomer`, `saveContact`, `saveLocation`, `setCustomerPrice` (each appends to `v2_customers/{id}/events`) |
| `v2_customers/*/locations` | admin, staff | admin/staff: `deliveryNotes` only (≤ 2000 chars) | `saveLocation` |
| `v2_assetMovements` (ledger) | admin, staff | none | `recordAssetMovement`, `writeAssetMovement` (delivery completion) |
| `v2_assetBalances` | admin, staff | none | the `onAssetMovementCreated` trigger, `rebuildAssetBalances` |
| `v2_products`, `v2_assetTypes` (+`events`) | admin, staff | none | `saveProduct`, `saveAssetType` (admin; append to `{id}/events`) |
| `v2_billingBatches` (+`invoices`), `v2_messages`, `v2_integrations`, `v2_counters` | admin, staff | none | functions only |

A driver sees a customer's name and address through the order's `customerSnapshot`, never by reading `v2_customers`.

### Additions to the data model (2026-12-09)

- `Customer.notes` (string or null): the customer form requires notes; written only by `saveCustomer`.
- `events` subcollections on `v2_customers`, `v2_products` and `v2_assetTypes`, with the same shape as order events (`type, actorUid, at, before, after, reason`). The model requires status and price changes to be recorded as events but defines only order events.
- `previewOrder` (read-only callable): the order form shows the server's lines and totals, so the browser never prices anything.
- `listAppUsers` (admin/staff): users with an `appRole`, for the account-owner picker and timelines.
- Product `qboItemId` is unique (enforced by `saveProduct`), because it identifies the delivery-fee line.

### Workflow steps 2–5 (2026-12-09)

Spec: `docs/OPERATIONS_WORKFLOW.md`. Pure rules live in `packages/shared/src/domain/delivery.ts` (client forms and server use the same validation).

- **Schedule** (`scheduleOrder`, admin/staff): `new` or `needs_scheduling` (and reschedules from `awaiting_confirmation` / `scheduled`) → `schedule.version + 1`, `awaiting_confirmation`, `confirmation.state = pending`, event `order.scheduled|rescheduled`. Windows: morning / afternoon / anytime. Assignee: an app user, or `linde` (`fulfilledBy = linde`, `assignedUid = null`).
- **Emails** (`functions-v2/src/email/`): a `v2_messages` doc with id `messageId(orderId, template, scheduleVersion)` is created *in the same transaction* (`tx.create`, so never twice), then sent through Resend with that id as the `Idempotency-Key`. Status `queued → sending → sent | failed`, or `skipped` (no ordering contact with an email, opted out, or the schedule changed before sending). The hourly sweep retries queued/stuck messages younger than 23 h. In the emulator nothing is sent; messages are marked sent with provider id `emulator-…`.
- **Confirm / Request change links**: `${PUBLIC_BASE_URL}/r?a=confirm|change&t=TOKEN`, rewritten by v2 Hosting to `orderLink`. The token is HMAC-SHA256 (secret `V2_LINK_SIGNING_KEY`) over orderId + schedule version, valid 30 days. GET only shows a page with a button; the POST applies it (mail scanners open links). Single use: once an answer is recorded for that version, the link only shows it. An older version shows "This schedule was updated". A change request emails the assigned user + account owner (fallback `dispatch@ohiogassupply.com`) and shows under Dispatch → Needs a call.
- **Sweep** (`confirmationSweep`, every 60 min, America/New_York): pending for 24 h → one `reminder` email; 48 h → `confirmation.state = no_response`. Staff can always use **Confirmed by phone** (`confirmByPhone` → `scheduled`, state `verbal`).
- **Delivery** (`recordDelivery`, admin/staff or the assigned driver): delivered qty per non-fee line, asset counts per type, notes (required unless Delivered), optional BOL photo (resized to ≤ 1600 px JPEG in the browser) and signature PNG, stored by the function at `v2/orders/{orderId}/delivery/…` (Storage rules deny all clients; `getDeliveryFile` reads them back). Ledger entries `{orderId}_{assetTypeId}_delivery` (+) and `_return` (−). Status `delivered_needs_review`; partial / unable / follow-up set `exception`. Customer gets a `delivered` summary email.
- **Review** (`reviewDelivery`, admin/staff, reason required): changes `deliveredQty` and asset counts; the event keeps before/after; each net custody change is one `adjustment` movement dated on the delivery date. `markReadyToBill` → `ready_to_bill`; an active exception needs a resolution note, which clears it.
- **Money is unchanged by delivery**: `qty`, prices and totals stay as ordered; billing (Release 2) should bill `deliveredQty`.

Additions to the data model (all optional fields, nothing renamed):

- `OrderLine.deliveredQty`; `OrderDelivery.deliveredOn`; `OrderConfirmation.requestedAt`, `remindedAt`, `note`.
- `Message.subject`, `createdAt`; message statuses `queued | sending | sent | failed | skipped`; template `change_request` (staff notification).
- Event types: `order.scheduled`, `order.rescheduled`, `confirmation.confirmed|change_requested|verbal|reminder_sent|no_response`, `order.delivered`, `order.review_corrected`, `order.ready_to_bill`. `actorUid` is `customer` for link answers and `system` for the sweep.
- Rules (additive): drivers may read `v2_assetTypes` (the delivery screen's count rows); `storage.rules` gets an explicit deny-all `v2/**` block.

One-time setup for these functions:

1. `openssl rand -base64 48 | firebase functions:secrets:set V2_LINK_SIGNING_KEY --data-file=- --project ogs-portal` **before** the first deploy (a non-interactive deploy stops if a bound secret is missing). `RESEND_API_KEY` already exists.
2. Resend: `ohiogassupply.com` must be a verified sending domain (the legacy app already sends from `noreply@ohiogassupply.com`). Replies go to `dispatch@ohiogassupply.com`.
3. `firestore.rules` and `storage.rules` deploy only from `main` (Storage rules are not in any workflow: `firebase deploy --only storage --project ogs-portal`).
4. At cutover, set `V2_PUBLIC_BASE_URL=https://app.ohiogassupply.com` (functions-v2 `.env.ogs-portal`), or links keep pointing at `ogs-app-v2.web.app`.

### Callable conventions

- **Role from claims:** `requireRole(request, [...])` reads `appRole`. Orders allow admin and staff; asset writes are admin only; `calculateRent` allows admin and staff.
- **Idempotent:** each mutating callable takes a client-generated `requestId` (`newRequestId()` in app-v2; reuse it on retry). The event doc id is the `requestId` (for `createOrder`, so is the order id; for `recordAssetMovement`, the movement id), so a retry finds the earlier write and returns `replayed: true`.
- **Transactions:** every read happens before any write. `nextOrderNumber` reads and bumps `v2_counters/orders.next` last.
- **Never trust client prices:** `releaseOrder` re-prices from the stored lines, because a draft may have been edited directly.
- **Balances are recomputed, never incremented:** the trigger sums the ledger for one key, so retries and out-of-order delivery cannot drift. `rebuildAssetBalances` recomputes everything (or one customer) and removes stale balances.

### Tests

| What | Where | Command |
| --- | --- | --- |
| Money, dates, pricing, fee, totals, rent | `packages/shared/src/**/*.test.ts` | `cd packages/shared && npm test` |
| Role merge, region guard | `functions-v2/src/*.test.ts` | `cd functions-v2 && npm test` |
| Firestore rules | `functions-v2/test-rules/` | `cd functions-v2 && npm run test:rules` (Java 21) |
| Callables + trigger | `functions-v2/test-integration/` | `cd functions-v2 && npm run test:integration` (Java 21; demo project, `firebase.test.json`) |

## Deploy flow

```
PR into v2 or main ──► ci-v2.yml   lint · typecheck · unit tests · build · rules tests (emulator)

push to branch v2 ──► deploy-v2.yml
    npm ci · lint · typecheck · test · write .env.production.local from secrets
    vite build (fails in CI if any Firebase/App Check value is missing)
    functions-v2 build + test
    firebase deploy --only hosting:v2,functions:v2        (no --force)

push to main ──► deploy-production.yml (legacy; ignores app-v2/** and functions-v2/**)
    … firebase deploy --only hosting:legacy
    … firebase deploy --only functions:legacy             (no --force)
    … firebase deploy --only firestore:rules
```

- Neither deploy command passes `--force`. In non-interactive mode, the CLI **stops** if a deploy would delete any function, instead of deleting it.
- The legacy step "Delete removed legacy functions" still uses `--force`, but only on eight fixed names in us-central1, so it cannot reach the v2 codebase.
- Both workflows share the `firebase-deploy-ogs-portal` concurrency group, so they never run at the same time.

### First legacy deploy after the codebase split

The live legacy functions are labeled codebase `default` today. The CLI matches functions by region + name, so the first `deploy --only functions:legacy` updates all 80 of them in place and relabels them `legacy`. Nothing is deleted or recreated: the source exports exactly the 80 live functions, which I checked on 2026-12-08.

To check before merging, run this (it doesn't change anything):

```bash
cd OGS-portal-app && firebase deploy --only functions:legacy --project ogs-portal --dry-run
```

## Environment variables (app-v2)

Vite reads `.env.[mode].local` files. Real values are never committed: `*.local` is gitignored.

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | yes | shared project browser key |
| `VITE_FIREBASE_AUTH_DOMAIN` | yes | `ogs-portal.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | yes | `ogs-portal` |
| `VITE_FIREBASE_STORAGE_BUCKET` | yes | shared bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | yes | shared |
| `VITE_FIREBASE_APP_ID` | yes | the **OGS App v2** web app's own appId; CI secret `V2_FIREBASE_APP_ID` |
| `VITE_APPCHECK_KEY` | yes, except in dev/emulator | reCAPTCHA Enterprise site key; CI secret `V2_APPCHECK_KEY` |
| `VITE_APPCHECK_DEBUG_TOKEN` | dev only | registered App Check debug token |
| `VITE_APP_ENV` | no | `development`, `staging`, `production` or `emulator` (shown in Settings) |
| `VITE_USE_EMULATORS` | no | `true` connects Auth and Functions to the local emulators |

| Environment | File | Command (in `app-v2/`) |
| --- | --- | --- |
| Local dev against the real project | `.env.development.local` | `npm run dev` |
| Local against emulators | `.env.emulator` (committed, no secrets) | `npm run dev:emulators` |
| Staging build | `.env.staging.local` | `npm run build:staging` |
| Production | written by `deploy-v2.yml` from secrets | `npm run build` |

If required values are missing at runtime, the app shows an "App is not configured" screen that lists them. A CI production build with missing values fails. `functions-v2` needs no environment variables yet.

## Roles

### Source of truth

There is exactly one: the **`appRole` custom claim**. Its values are `admin`, `staff` and `driver`. Nothing in Firestore is consulted for access.

- `appRole` is a different key from the legacy `role` claim. The legacy app gives `role` other values (`dispatch`, `sales`, `customer`, …) and rewrites it from Firestore user docs, so sharing the key would let the two apps overwrite each other while both are live.
- A user can hold both claims. A user with no `appRole`, including a legacy admin, can sign in but sees the "No access" screen.

### Writing roles

Only `setUserRole` writes roles (`functions-v2/src/setUserRole.ts`). It is a callable in us-east5, with App Check enforced.

- **Who can call it:** the caller's token must have `appRole == "admin"`.
- **Input:** `{ uid | email, role: "admin" | "staff" | "driver" | null }`. `null` removes access.
- **Merging:** it reads the user's current claims, changes only `appRole`, and writes everything else back unchanged (`mergeAppRole`). It never overwrites the claims object.
- **Limits:** callers cannot change their own role, so the last admin can't be removed by accident. Claims over 1000 bytes are rejected.
- **Audit:** every change is logged to `v2_roleChanges` through the Admin SDK. Clients cannot read that collection.

**Bootstrap** (the first admin, before anyone can call `setUserRole`):

```bash
gcloud auth application-default login
cd OGS-portal-app/functions-v2
GOOGLE_CLOUD_PROJECT=ogs-portal node scripts/bootstrap-admin.mjs owner@ohiogassupply.com --dry-run
GOOGLE_CLOUD_PROJECT=ogs-portal node scripts/bootstrap-admin.mjs owner@ohiogassupply.com
```

The script merges `appRole: "admin"` into the user's existing claims and prints the claims before and after.

### Reading roles in the app

`AuthProvider` subscribes to `onIdTokenChanged` and parses `appRole` from `getIdTokenResult().claims`.

A changed claim reaches the client when the ID token refreshes: within an hour, at the next sign-in, or right away when the user taps **Check again** or **Refresh access**, which call `getIdTokenResult(true)`.

### Guards

- `RequireAppUser` wraps every route except `/sign-in`:
  - loading → full-screen loading;
  - signed out → redirect to `/sign-in`, then back to the page they came from;
  - no `appRole` → full-screen `PermissionDenied`.
- `RequireSection` wraps each section and checks `section.roles` from `app/sections.ts`. Navigation reads the same list, so a role never sees a tab it can't open. Typing the URL directly shows `PermissionDenied` inside the shell.

### Section access (placeholder policy, change in `app/sections.ts`)

| Section | admin | staff | driver |
| --- | --- | --- | --- |
| Orders (default landing) | yes | yes | yes |
| Dispatch | yes | yes | yes |
| Customers | yes | yes | no |
| Assets | yes | yes | yes |
| Billing | yes | yes | no |
| Settings | yes | yes | yes |

Route guards only control what the app shows. **The real enforcement is `firestore.rules` and the callable checks.**

### Known interaction with the legacy app (until cutover)

Several legacy functions replace a user's **whole** claims object when the legacy app changes that user's role:

- `onUserCreated`, `onUserRoleUpdated` and `setUserRole` (us-central1) in `functions/src/auth.ts`;
- `adminCreateUser`;
- the onboarding functions.

When that happens, the user's `appRole` is wiped too. This is the same bug the audit found dropping `companyId`. Re-run v2 `setUserRole` after any legacy role change, until cutover retires those functions.

## Performance

- The first bundle has React, React Router, `firebase/app`, `firebase/app-check` and `firebase/auth` (through `initializeAuth`, without the popup/redirect resolver). That is about 136 KB of JS gzipped.
- Firestore and Functions load only when first used. Every section is its own chunk, and the remaining chunks are prefetched once the browser is idle.
- Vendor code is split into long-lived `react` and `firebase` chunks. Hashed assets are cached as immutable, so a warm load fetches only `index.html`.
- Measured with Lighthouse on mobile, against a local production build with simulated slow 4G and a cold cache: performance score 98, LCP 2.0 s, TBT 0 ms, CLS 0. Re-measure on `ogs-app-v2.web.app` after the first deploy.

## One-time setup (Firebase / Google Cloud console)

1. **Create the Hosting site:** `firebase hosting:sites:create ogs-app-v2 --project ogs-portal`. `.firebaserc` already maps target `v2` to it.
2. **Register a web app:** Project settings → Your apps → Add app → Web → **OGS App v2**. Copy its appId; App Check is registered per web app.
3. **Create a reCAPTCHA Enterprise key:** in Google Cloud console → Security → reCAPTCHA, create a score-based website key (no checkbox). Domains:
   - `ogs-app-v2.web.app`
   - `ogs-app-v2.firebaseapp.com`
   - `app.ohiogassupply.com` (needed at cutover, harmless before)
4. **Register App Check:** App Check → Apps → OGS App v2 → reCAPTCHA Enterprise → paste the site key.
   **Do not enable App Check enforcement for Firestore, Auth or Storage in the console.** Enforcement applies to the whole project, and the legacy app doesn't send App Check tokens, so it would be locked out. `setUserRole` already enforces App Check in code.
5. **Add debug tokens:** for each developer, in App Check → OGS App v2 → Manage debug tokens. Put the token in `app-v2/.env.development.local`.
6. **Auth authorized domains:** add `ogs-app-v2.web.app`. `app.ohiogassupply.com` is presumably there already for the legacy app.
7. **Browser API key:** in Google Cloud → Credentials, if the key has HTTP referrer restrictions, add `https://ogs-app-v2.web.app/*`, `https://ogs-app-v2.firebaseapp.com/*` and `http://localhost:5174/*`.
8. **GitHub secrets:** add `V2_FIREBASE_APP_ID` and `V2_APPCHECK_KEY`. The other Firebase config secrets and the deploy credential are reused.
9. **Artifact Registry cleanup policy:** run `firebase functions:artifacts:setpolicy --project ogs-portal --location us-central1`, then the same with `--location us-east5`. Without `--force`, a non-interactive deploy fails *after* deploying if no policy exists.
10. **Create the `v2` branch** from the commit that contains this scaffold, and push it. The first push deploys.
11. **Bootstrap the first admin** (see Roles above).

## Local development

```bash
cd OGS-portal-app/app-v2 && npm install && npm run dev              # http://localhost:5174 (needs .env.development.local)
cd OGS-portal-app/app-v2 && npm run lint && npm run typecheck && npm test && npm run build
cd OGS-portal-app/functions-v2 && npm install && npm run build && npm test
cd OGS-portal-app/functions-v2 && npm run test:rules                # Firestore emulator; needs Java
cd OGS-portal-app/functions-v2 && npm run test:integration          # Auth+Functions+Firestore emulators; needs Java
cd OGS-portal-app/packages/shared && npm install && npm run typecheck && npm test

# Fully local (Auth + Functions + Firestore emulators). The Functions emulator
# loads BOTH codebases, so build both first.
cd OGS-portal-app/functions && npm run build
cd OGS-portal-app/functions-v2 && npm run build
cd OGS-portal-app && firebase emulators:start --only auth,functions,firestore
cd OGS-portal-app/app-v2 && npm run dev:emulators
```

In the emulator, the v2 callables skip App Check (`FUNCTIONS_EMULATOR=true`), because the app sends no App Check token in emulator mode. Every deployed environment enforces it.
