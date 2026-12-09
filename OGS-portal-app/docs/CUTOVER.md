# Cutover: from the legacy app to v2

This is the runbook for moving `app.ohiogassupply.com` from the legacy app to the v2 app and then retiring the legacy Hosting site and functions. For how v2 is built and deployed, see [V2_ARCHITECTURE.md](V2_ARCHITECTURE.md).

**State on 2026-12-08:**
- `app.ohiogassupply.com` is connected to Hosting site `ogs-portal` (status *HOST_ACTIVE*). That is the legacy app, and it is the project's **default** site.
- 80 legacy functions are live, all in `us-central1`.
- v2 is served by site `ogs-app-v2` (target `v2`), with functions in `us-east5` (codebase `v2`).

## Phase 0: go/no-go gates

Don't schedule launch until every box is ticked. Each item is something the legacy app does today that breaks or disappears when the domain switches.

**Users and access**
- [ ] Every staff user and driver has an `appRole`, granted with v2 `setUserRole`. Check by signing in as one user of each role on `ogs-app-v2.web.app`.
- [ ] Decide what happens to **customer portal users**. The legacy app has customer logins (role claims `customer`, `owner`, `manager`, `billing`, `delivery`, `viewer`), and v2 has no customer roles. Either build the customer features in v2 first, or tell those customers their access is ending.

**Links already sent in emails.** These point at the legacy app's paths on `app.ohiogassupply.com`. Each one must be served by v2 or redirected in v2's Hosting config (`redirects` in the `v2` entry of `firebase.json`):
- [ ] `/join/{token}`: account invites.
- [ ] `/onboard/{token}` and `/onboarding/{packetId}`: onboarding e-sign packets. Customers may have half-finished packets.
- [ ] `/login`, `/crm/quotes/{id}`, `/crm/leads`, `/admin/ops/orders`, `/ops/compliance` and `/customers/{id}`: links in staff alert emails.

**Public website integration**
- [ ] `/api/submit-order-request`. The legacy Hosting config rewrites this path to function `submitOrderRequestPublic`, and the order form on the marketing site posts to it. Add the same rewrite to the `v2` Hosting entry. It can point at the legacy function: `{ "source": "/api/submit-order-request", "function": { "functionId": "submitOrderRequestPublic", "region": "us-central1" } }`. Or point it at a v2 replacement in `us-east5`.
- [ ] `/order-request-embed.html`, a static file in the legacy `public/`, which may be embedded on other sites. Either copy its behaviour into v2 or redirect it.

**Background jobs.** Each legacy job must be replaced in `functions-v2` or deliberately dropped. Once legacy data is deleted, a job left running will fail or email the wrong people.
- [ ] Scheduled: `checkStaleLeads`, `purgeDeletedCustomers`, `alertUnassignedLead`, `certExpiryCheck`, `lowLevelAlertCheck`, `sendFollowUpReminders`, `generateRecurringRuns`, `overdueInvoiceCheck`, `scheduleRecurringOrders`, `generateRouteOrders`, and the scheduler in `onboardingPackets`.
- [ ] Firestore triggers and email sends (Resend) listed in `REBUILD_AUDIT.md` §9.

**Data**
- [ ] YTD 2026 orders are imported from QBO into `v2_*` collections, and customers, contacts, locations, pricing and assets are migrated or re-entered.
- [ ] A full Firestore export exists in `gs://ogs-portal-backups/` from within 24 hours of launch.

**Security and config**
- [ ] `app.ohiogassupply.com` is in all three of: the reCAPTCHA Enterprise key's domains, Auth → Authorized domains, and the browser API key's referrer list.
- [ ] A `match /v2_<name>` rules block exists for every v2 collection, merged to `main` and deployed. Remember: only the legacy workflow deploys rules.
- [ ] v2 has run on `ogs-app-v2.web.app` for at least a week, and drivers have used it in the field on their own phones.

## Phase 1: launch day

Pick a low-traffic window. Tell staff and drivers that they'll need to sign in again: the session belongs to the domain, and it's a new app.

There are two ways to put v2 on `app.ohiogassupply.com`. **I recommend Option A on launch day.** It doesn't touch DNS or certificates, takes effect immediately, and rolls back with one click. Option B is the literal domain move. You can still do it later, or skip it, since the default site `ogs-portal` can never be deleted anyway.

### Option A (recommended): serve the v2 build from the site that already has the domain

1. On the `v2` branch, change the config:
   - In `.firebaserc`, map target `v2` to both sites and drop the legacy mapping:
     ```json
     "targets": { "ogs-portal": { "hosting": { "v2": ["ogs-app-v2", "ogs-portal"] } } }
     ```
   - In `firebase.json`, delete the `legacy` Hosting entry.
   - Add the Phase 0 `redirects`, plus the `/api/submit-order-request` rewrite, to the `v2` entry.
2. Run `deploy-v2.yml`, either by pushing to `v2` or through *workflow_dispatch*. The same v2 build is now released to both sites, and `app.ohiogassupply.com` serves v2 straight away.
3. Smoke-test on `https://app.ohiogassupply.com`:
   - sign in as each role;
   - open each section;
   - submit the website order form;
   - open an old `/onboard/…` link from a test email.
4. **Rollback:** go to Firebase console → Hosting → `ogs-portal` → Release history, open the last legacy release, and choose **Roll back**. Then revert the config commit.

### Option B: move the custom domain to `ogs-app-v2`

Firebase must re-verify the domain and issue a new certificate for the new site. **Until that finishes, HTTPS on `app.ohiogassupply.com` fails.** That usually takes minutes but can take up to 24 hours.

1. Confirm that `https://ogs-app-v2.web.app` serves the final v2 build, with the redirects and rewrite from Phase 0.
2. In Firebase console → Hosting, open site **`ogs-portal`**, click `app.ohiogassupply.com` → **Remove domain**.
3. Open site **`ogs-app-v2`** → **Add custom domain** → `app.ohiogassupply.com`, and leave "Redirect" unticked.
4. Add the records the console shows at the DNS host for `ohiogassupply.com`:
   - The TXT ownership record.
   - The `A` record(s). If they match the existing `app` records, nothing changes.
   - If the console offers an **`_acme-challenge` TXT** record, add it. It lets the certificate be issued before traffic depends on it.

   Then remove any `app` records the console doesn't list.
5. Wait for **Connected** on the `ogs-app-v2` domain page, then run the smoke test from Option A, step 3.
6. **Rollback:** remove the domain from `ogs-app-v2` and add it back to `ogs-portal`. The same certificate wait applies.

## Phase 2: the same day, after launch

1. **Stop legacy deploys.** Disable `deploy-production.yml` (GitHub → Actions → Disable workflow). Leaving it on would let any push to `main` put the legacy build back on the domain (Option A) or redeploy legacy functions.
2. **Move the rules deploy to v2.** Add `firestore:rules` to the `--only` list in `deploy-v2.yml`. From now on v2 owns `firestore.rules`.
3. **Make `main` the v2 branch.** Merge `v2` into `main`, then change the trigger in `deploy-v2.yml` from `branches: [v2]` to `branches: [main]`.

## Phase 3: after a soak period (2 to 4 weeks with no rollback)

Work through these in order.

1. **Back up** (see the cleanup-script instructions):
   ```bash
   gcloud firestore export gs://ogs-portal-backups/pre-retire-$(date +%Y%m%d) --project=ogs-portal
   ```
2. **Delete the legacy functions.** First list what will go:
   ```bash
   cd OGS-portal-app
   firebase functions:list --project ogs-portal          # legacy = us-central1, codebase "legacy"
   ```
   Keep any legacy function that v2 still calls or rewrites to, such as `submitOrderRequestPublic`, until its replacement is live. Then delete:
   ```bash
   # Whole codebase. This works once a functions:legacy deploy has relabeled them
   # from "default"; check the codebase column in functions:list.
   firebase functions:delete legacy --region us-central1 --project ogs-portal
   # Or one at a time, to keep a few:
   firebase functions:delete <name> --region us-central1 --project ogs-portal
   ```
   The CLI asks for confirmation. The `--region us-central1` flag ensures nothing in `us-east5` (v2) can match.
3. **Remove legacy Firestore data** with `scripts/cleanup-legacy.ts`. Run a dry run first, then `--execute --backup gs://…`. It always keeps `orders` and every `v2_*` collection.
4. **Retire the legacy site:**
   - **Option A was used:** `ogs-portal` *is* the live v2 site; keep it. You can disable `ogs-app-v2` (`firebase hosting:disable --site ogs-app-v2`) or keep it as a staging site.
   - **Option B was used:** `ogs-portal` is the default site and can't be deleted. Turn it off with `firebase hosting:disable --site ogs-portal --project ogs-portal`, or deploy a one-file redirect to `https://app.ohiogassupply.com` so old `ogs-portal.web.app` bookmarks still work.
5. **Remove legacy code and config** in one PR:
   - delete `OGS-portal-app/src/`, `OGS-portal-app/functions/`, the legacy `public/` assets, the root `package.json`/Vite config, `.github/workflows/deploy-production.yml` and `.github/workflows/ci.yml`;
   - remove the `legacy` codebase from `firebase.json`, and any leftover `legacy` targets from `.firebaserc`.
6. **Simplify the rules:**
   - Delete every legacy `match` block and the legacy helpers (`isAdmin`, `isDispatch`, `isDriver`, `isSales`, `isPortalUser`, …).
   - Rename the v2 helpers to their final names: `isAppAdmin` → `isAdmin`, `isAppStaff` → `isStaff`, `isAppDriver` → `isDriver`, `isAppUser` → `isSignedInUser`.
   - Re-run `npm run test:rules`, with the tests updated, before deploying.

   Keep the claim key `appRole`. Renaming it would mean rewriting every user's claims for no gain.
7. **Clean up claims (optional).** Strip the legacy `role`, `customerId` and `companyId` claims from every user with a merge-style script, never an overwrite, so `appRole` is all that's left.
8. **Remove leftovers in the Firebase console:**
   - the legacy web app registration (appId `1:22256024321:web:efb5ae40e40d5c5e6c7900`);
   - its App Check registration;
   - GitHub secrets only the legacy app used, such as `VITE_STRIPE_PUBLISHABLE_KEY` and `VITE_FIREBASE_CONFIG`;
   - the legacy-only Artifact Registry repo in `us-central1`, once it's empty.

## Rollback summary

| When | How |
| --- | --- |
| Launch day, Option A | Hosting → `ogs-portal` → Release history → roll back to the last legacy release (instant) |
| Launch day, Option B | Move the domain back to `ogs-portal` (certificate wait applies) |
| Phase 2 | Re-enable `deploy-production.yml`, and remove `firestore:rules` from `deploy-v2.yml` |
| Phase 3 | Not reversible without restoring from the export. That's why it waits for the soak period and takes a fresh backup first |
