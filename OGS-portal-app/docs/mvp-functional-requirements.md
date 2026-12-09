# OGS Staff Operations App — MVP Scope and Functional Requirements

**Audience:** Product, design, engineering, operations, accounting  
**Purpose:** Starting brief for discovery, estimates, and functional requirements  
**Status:** Draft for team scoping  
**Product direction:** Build a new mobile-first staff experience alongside the current portal. Reuse verified authentication, business data, Firebase services, and operational rules where useful; do not carry forward the old staff navigation and page structure by default.

## 1. Executive summary

Ohio Gas Supply needs one staff workspace centered on the complete customer order and delivery lifecycle. Staff should be able to qualify a prospect, complete onboarding, create an order, schedule and confirm a delivery, record what happened at the customer site, bill for completed work, and see payment status without maintaining a second invoice ledger.

The MVP should introduce a clean staff interface designed first for phones and tablets. QuickBooks Online (QBO) should be the accounting source of truth for products and their standard rates, invoices, invoice balances, and recorded payments. OGS should remain the operational source of truth for orders, delivery schedules, delivery evidence, physical cylinder custody, customer-site assignments, and workflow activity.

The app should create invoices in QBO from completed and approved delivery work, support batching by billing period and customer, and bring invoice/payment status back into the staff workspace. It should not calculate a second authoritative invoice balance or process card payments as part of this MVP.

## 2. Product goals and boundaries

### Goals

1. Make Orders the primary staff workspace and next action clear on every order.
2. Make the normal customer journey visible from prospect through paid invoice.
3. Make delivery scheduling, customer confirmation, delivery completion, and evidence easy to record on a phone.
4. Show which assets are in the warehouse, on a truck, assigned to a customer/site, returned, or due for inspection.
5. Connect QBO so product/rate data, invoice creation, and financial status stay aligned with accounting.
6. Reduce duplicate entry, missed follow-up, double billing, and manual status chasing.

### MVP boundaries

- Build the staff experience as a new product surface, with its own information architecture and mobile-first design. Keep the current customer portal available while the staff experience is developed and validated.
- Reuse the existing Firebase authentication, Firestore records, storage, and proven domain services where they fit. The team should audit each before adopting it; reuse does not require keeping the current UI or its page components.
- Support QuickBooks **Online** for MVP. QuickBooks Desktop is out of scope unless discovery identifies a hard requirement.
- Physical, serial-level cylinder custody and customer assignment live in OGS. QBO is not the serial-number asset-tracking system.
- The customer portal remains the place for customer self-service initially. The MVP may provide a confirmation link from email, but does not require a full customer-portal redesign.

### Relevant current-state findings

The repository currently has order fields for a QuickBooks invoice number and amount, but staff enter the invoice number manually when marking an order invoiced. It also has a Firestore invoice service that creates its own invoice numbers, calculates totals, and stores invoice records in the app. This is bookkeeping support, not an authenticated QBO connection.

Before launch, the team must map existing Firestore invoices and orders to QBO records and agree on a cutover. For QBO-managed billing, retire or disable the parallel invoice-number/total/email path; otherwise staff may create two invoices for the same delivery. Historical app invoices can remain readable as legacy records, with an explicit source label, but must not be presented as authoritative QBO balances.

## 3. Users and access

| Role | Main responsibilities |
|---|---|
| Administrator | Manage staff access, workflow settings, templates, and QBO connection; view all records. |
| Sales / account manager | Manage prospects and accounts, collect onboarding documents, create orders, communicate with customers, review delivery completion. |
| Dispatch | Schedule deliveries, assign routes/drivers, manage delivery changes and exceptions. |
| Driver / delivery staff | View assigned stops, record quantities and asset movement, capture optional signature/BOL, report issues. |
| Billing | Review delivered work, prepare invoice batches, create/send invoices in QBO, resolve sync exceptions. |
| Customer (future portal phase) | Confirm a proposed delivery date/window and view their own order/invoice information. |

Access must be role-based and company/customer data must be limited to the user's authorized scope. User actions that affect customer status, delivery, asset assignment, or billing must be attributable to a staff account and timestamp.

## 4. Core workflow

1. **Create or qualify account:** Prospect, onboarding, active, on hold, or inactive status is visible. Staff records account owner, contacts, and delivery/billing locations.
2. **Complete onboarding:** Staff tracks required documents and approvals, such as PSA, W-9, credit application/decision, and credit-card authorization. The app shows outstanding items and who owns the next step.
3. **Create order:** Staff selects a customer, delivery location, products, quantities, requested date, and any customer-approved rate/exception. An order is not scheduled merely because a requested date is entered.
4. **Schedule delivery:** Dispatch assigns a date/window, route, and driver. The customer receives a confirmation request with date/window, location, and order summary.
5. **Confirm or resolve:** Customer confirms, requests a change, or does not respond. Staff can resend, call, change the schedule, or record an exception. Automated reminders follow configurable rules.
6. **Deliver:** Driver sees assigned stops and records delivered quantities, returned/placed assets, exceptions, notes, and optional signature/BOL.
7. **Review completion:** Account manager or authorized operations user reviews delivery data and marks the order ready to bill. Incomplete/exception deliveries are held for correction.
8. **Batch and invoice:** Billing previews eligible delivered orders, groups them by customer and billing period, creates QBO invoice(s), and sends them using the agreed QBO workflow.
9. **Reconcile payment:** QBO invoice/payment changes update the staff view. Staff can see open, partially paid, paid, overdue, voided, or sync-error states.

**Status design:** Keep operational order status separate from financial invoice/payment status. An order can be Delivered while its invoice is Open or Paid. Do not make one overloaded status field carry both processes.

## 5. Functional requirements

### A. Customers, contacts, locations, and onboarding

- **FR-CUS-01:** Create and edit customer accounts with lifecycle status: Prospect, Onboarding, Active, On Hold, Inactive. Record status changes with timestamp, user, and optional reason.
- **FR-CUS-02:** Maintain multiple contacts per customer, with name, role, email, phone, preferred communication method, and notification consent where applicable. Allow a primary ordering contact and billing contact to be identified.
- **FR-CUS-03:** Maintain multiple customer locations. Each location must include a usable address, delivery instructions/access notes, and active/inactive state. Orders and assets must reference a specific location when relevant.
- **FR-CUS-04:** Provide an onboarding checklist with configurable required items, owner, status, due date, completion date, and notes. Initial checklist supports PSA, W-9, credit application, credit decision, and card authorization.
- **FR-CUS-05:** Upload and retrieve onboarding files with access restricted by role and customer scope. Record document type, date received, expiration/review date if applicable, uploader, and storage reference.
- **FR-CUS-06:** Do not store full card numbers, CVV, or bank credentials in app fields or uploaded documents. Card authorization documents must be handled under an approved secure process; tokenized payment setup is a later integration decision.
- **FR-CUS-07:** Show an account readiness indicator and block customer activation or order release only where the business has explicitly configured a required approval.
- **FR-CUS-08:** Detect likely duplicate accounts by company name and email domain and flag them for review before creation/activation.

### B. Products, rates, and order creation

- **FR-ORD-01:** Provide an Orders work queue as the default staff landing page, with filters for New, Needs Scheduling, Awaiting Confirmation, Scheduled, In Progress, Delivered/Needs Review, Ready to Bill, and Exceptions.
- **FR-ORD-02:** Create an order with customer, delivery location, one or more products, quantity/unit, requested delivery date, delivery notes, and internal notes.
- **FR-ORD-03:** Requested date and scheduled delivery date/window must be separate fields. A requested date does not reserve capacity or indicate customer confirmation.
- **FR-ORD-04:** Order creation must validate customer/location, quantity, active product, applicable price, and required onboarding/business approvals before release.
- **FR-ORD-05:** Show an order detail/timeline with status, owner, requested/scheduled/actual dates, communications, delivery activity, asset movements, invoice link, and audit events.
- **FR-ORD-06:** Permit an authorized staff member to override a QBO-derived standard rate only with a reason and permission. Preserve the approved rate snapshot on the order so later catalog changes do not silently change an already-approved order.
- **FR-ORD-07:** Prevent editing of a finalized/invoiced order's billable lines without an explicit correction/credit workflow and audit trail.
- **FR-ORD-08:** Search orders by customer, order number, location, product, status, date, and QuickBooks invoice number.

### C. Scheduling and customer messaging

- **FR-DLV-01:** Dispatch can assign a delivery date, time window, route/run, and driver to one or more orders.
- **FR-DLV-02:** When a delivery is scheduled or materially changed, send the configured customer confirmation message showing customer/location, order summary, and proposed date/time window.
- **FR-DLV-03:** The message must provide a simple way to confirm or request a change. Record response, responder, timestamp, and message reference on the order.
- **FR-DLV-04:** Support configurable reminders for unconfirmed deliveries and internal alerts for non-response. MVP should use email first unless discovery confirms SMS provider, consent, and cost requirements.
- **FR-DLV-05:** Avoid sending duplicate confirmation messages for the same schedule version. Rescheduling creates a new version/message and clearly supersedes the old schedule.
- **FR-DLV-06:** Staff can resend a message, mark a verbal confirmation, record a customer-requested change, or opt a contact out of automated messages with a reason.
- **FR-DLV-07:** Show a mobile-friendly daily/weekly delivery list with route, driver, stop order, customer/location, time window, confirmation state, and exception indicators.
- **FR-DLV-08:** MVP does not require live GPS tracking. Driver/route assignment and stop-state tracking are sufficient unless operations confirms GPS is essential.

### D. Delivery completion and evidence

- **FR-CMP-01:** Driver can open an assigned stop on a phone and record actual delivery timestamp, delivered quantities, returned quantities, asset/cylinder IDs moved, and completion notes.
- **FR-CMP-02:** Driver can mark Delivered, Partially Delivered, Unable to Deliver, or Needs Follow-up and select an exception reason. Partial/failed deliveries must not automatically enter billing-ready status.
- **FR-CMP-03:** Signature and bill of lading (BOL) capture are optional per order/customer policy. When required, order completion cannot be finalized until evidence is attached or an authorized user records an exception.
- **FR-CMP-04:** Store BOL/signature files securely and link them to the order/delivery event. Make them available to authorized staff and include them in the delivery record.
- **FR-CMP-05:** Completion triggers the configured customer delivery email and a staff review task. Provide message preview/template, delivery outcome, and link to evidence.
- **FR-CMP-06:** Only an authorized staff user can approve an order as Ready to Bill. Approval records the billable quantities, date, and user.
- **FR-CMP-07:** If staff corrects completed quantities or asset movements, retain the original values and log the correction with actor, time, and reason.

### E. Physical assets and customer inventory

- **FR-AST-01:** Track serialized reusable assets (initially cylinders) with serial number, gas/type, size/capacity, ownership, condition, status, inspection dates, and notes.
- **FR-AST-02:** Each asset must have one current operational location/custody state: warehouse, on truck/driver, customer/site, inspection/repair, returned, or retired. Prevent ambiguous simultaneous assignments.
- **FR-AST-03:** Authorized staff can assign/unassign an asset to a customer and delivery location. Record who, when, why, and related order/stop.
- **FR-AST-04:** Customer/site inventory view lists assets currently assigned there and relevant delivered consumable quantities/history. It must distinguish a recorded delivery quantity from a real-time stock estimate.
- **FR-AST-05:** Delivery completion updates asset custody and customer-site assignment only from the recorded asset movements; it must not silently infer serial-level movements from product quantity.
- **FR-AST-06:** Record inspection due/overdue alerts and prevent an asset marked unavailable/inspection from being assigned to a new delivery without an authorized override.
- **FR-AST-07:** Provide asset history from acquisition/registration through load, delivery, customer assignment, return, inspection, and retirement.
- **FR-AST-08:** Provide bulk search/filter by serial number, product, status, customer/site, driver, and inspection state. Support barcode/QR scanning as a follow-on unless the discovery team confirms phone scanning is essential for first launch.
- **FR-AST-09:** OGS is the MVP source of truth for physical serial number, custody, and customer/site assignment. QBO may hold accounting asset/inventory data, but the MVP must not assume its item quantity represents field custody.

### F. Recurring charges and billing batches

- **FR-BIL-01:** Support customer charge plans for recurring rentals or service charges with customer/site, product/charge, rate, cadence, start/end date, and pause/cancel state.
- **FR-BIL-02:** Recurring charge generation must be previewable and editable before inclusion in an invoice batch. A plan must not create duplicate charges for the same customer/period.
- **FR-BIL-03:** Billing staff can select a billing period and see delivered, approved, uninvoiced orders and eligible recurring charges, grouped by customer.
- **FR-BIL-04:** Batch preview shows customer, location, order reference, products/quantities, rate, subtotal, applicable tax treatment, terms, and total. Staff can exclude/hold a line with a reason.
- **FR-BIL-05:** Default MVP batch cadence is monthly, grouped to one QBO invoice per customer per period, subject to discovery confirmation. Support per-customer exceptions only if required by actual billing policy.
- **FR-BIL-06:** New standard terms are Net 30, but the app must apply the actual QBO/customer terms and approved customer credit status. Do not grant Net 30 to an unapproved account.
- **FR-BIL-07:** Once billing staff confirms the preview, create the invoice in QBO and store the QBO company/customer/invoice identifiers and batch/order cross-references in OGS.
- **FR-BIL-08:** A retried request or repeated click must never create a duplicate invoice. Use a durable local idempotency record and explicit states (Drafting, Created, Sent, Failed/Needs Review).
- **FR-BIL-09:** The MVP must define whether QBO sends the invoice email. Recommended default: generate and send from QBO so accounting has one invoice record and one delivery path. Do not send a second app-generated invoice unless explicitly configured.
- **FR-BIL-10:** Support a failed-invoice queue with QBO error details, retry after correction, and safe reconciliation when the app is uncertain whether QBO created the invoice.
- **FR-BIL-11:** Credit memos, refunds, write-offs, and invoice voids must be performed in QBO by authorized accounting users and reflected in OGS; the app must not create unsupported accounting corrections.

### G. QuickBooks Online integration

#### Source of truth

| Data | Authoritative system for MVP | OGS behavior |
|---|---|---|
| Product/service catalog and standard rate | QBO | Read/sync active sellable items, descriptions, units, rates, and tax-relevant references needed to quote and invoice. |
| Customer account billing identity and QBO terms | QBO for accounting fields; OGS for operational profile/contacts/locations | Maintain a durable OGS customer ↔ QBO Customer ID link; show sync/match state. |
| Order, requested/scheduled delivery, confirmations, delivery evidence | OGS | Create and manage operational records; send billable approved work to QBO. |
| Invoice, invoice number/date/due date/balance | QBO | Store identifiers and a read cache/status mirror only; link back to the QBO invoice. |
| Payment record and paid/partial status | QBO | Reflect received, partial, reversed/voided, and paid states from QBO. No duplicate manual payment ledger. |
| Physical serial asset, custody, customer/site assignment, inspection | OGS | Maintain the operational asset register and movement history. Sync financial fixed-asset/inventory accounting only if separately validated and approved. |

#### Integration requirements

- **FR-QBO-01:** An authorized administrator can connect OGS to the intended QBO company through Intuit OAuth 2.0, see the connected company, test status, last sync, and disconnect/reconnect state.
- **FR-QBO-02:** Request the minimum required QBO Accounting scope for MVP. Keep client secret, access/refresh tokens, webhook verifier token, and API calls on the server; never expose credentials to the browser.
- **FR-QBO-03:** Store and renew tokens securely, handle revocation/expiry, and present a clear reconnect action without losing operational records.
- **FR-QBO-04:** Match OGS customer accounts to QBO Customers and OGS products to QBO Items using stored IDs, not names alone. Surface unmatched and duplicate candidates for staff resolution.
- **FR-QBO-05:** Sync active products/rates on initial connection and on a scheduled/manual refresh; display last-updated time and sync errors. QBO Item has a UnitPrice field for its price/rate; confirm actual rate policy and customer-specific pricing needs before implementation.
- **FR-QBO-06:** Before invoice creation, validate that each billable line has a valid mapped QBO Item, Customer, rate, and tax treatment. Block creation with actionable errors rather than silently substituting an item or amount.
- **FR-QBO-07:** Create QBO invoices from the approved batch, preserve order/customer references, and capture the returned QBO invoice ID/number, transaction date, due date, total, and balance.
- **FR-QBO-08:** Receive QBO invoice/payment change notifications where available, validate Intuit's webhook signature, acknowledge quickly, process asynchronously, and deduplicate/reconcile notifications. Perform periodic change-data reconciliation to recover missed events.
- **FR-QBO-09:** Show QBO sync health, last success, last error, affected records, and safe retry/reconciliation controls to billing/admin users.
- **FR-QBO-10:** Keep financial source records in QBO. OGS may cache status for responsive screens, but a cache refresh must be able to repair/rebuild it from QBO.
- **FR-QBO-11:** Keep all QBO API reads/writes behind trusted server-side functions. The web client must not call QBO directly.
- **FR-QBO-12:** Run connection, catalog, invoice, payment, retries, and webhook behavior against the QBO sandbox before production credentials are enabled.

Intuit documents OAuth scopes and recommends requesting only the scopes currently required; its QBO Accounting API supports Customer, Item, Invoice, and Payment entities and webhooks for supported entities. Item's `UnitPrice` represents the item's price/rate. Webhook handling should validate the verifier-token signature, acknowledge quickly, process asynchronously, deduplicate, and use change-data capture/periodic reconciliation to recover missed updates. See the integration planning references at the end of this document.

### H. Notifications and activity

- **FR-ACT-01:** Maintain an auditable timeline for customer status, order status, schedule changes, sent messages, confirmations, delivery completion, asset movements, invoice creation, payment status, and integration errors.
- **FR-ACT-02:** Automated messages must use editable, approved templates and store recipient, channel, time, delivery result, and related customer/order.
- **FR-ACT-03:** Notify the responsible staff role when a customer has not confirmed, delivery has an exception, an account lacks required onboarding, or QBO sync requires action.
- **FR-ACT-04:** Message automation must be idempotent and respect contact preference/consent. Initial MVP assumes email; SMS requires an approved provider and consent handling.

## 6. Mobile-first design and usability requirements

- Primary staff tasks must work on a phone without horizontal scrolling: create/update an order, review a customer/location, schedule or confirm a delivery, complete a stop, scan or enter an asset serial, capture optional signature/BOL, and resolve a billing hold.
- Use a task-based navigation with Orders first, then Dispatch, Customers, Inventory/Assets, Billing, and Settings. Do not reproduce the current full legacy menu as the new IA.
- Show one clear primary action per view and place secondary/administrative actions in contextual menus.
- Use large touch targets, readable type, short forms, sensible defaults, and explicit save/confirmation states. Preserve entered work during network interruption or session refresh where practical.
- Provide loading, empty, offline/error, permission-denied, and partial-success states; never imply an action succeeded until the server confirms it.
- Tablet and desktop layouts should make dispatch queues, invoice batch review, and asset lists efficient without changing workflow semantics.
- Preserve the Ohio Gas Supply logo, brand colors, and existing approved brand assets while establishing a distinct staff product look.

## 7. Data concepts the team should scope

The team should map these concepts to existing Firestore collections and decide which records need migration or normalization before implementation:

- Customer account, contacts, locations, lifecycle status, account owner, onboarding checklist, secure documents, credit/terms approval.
- QBO connection/company, OAuth credentials (server-only), sync cursor/status, QBO customer and item mappings.
- Product/service cache, unit/rate, tax mapping, active state, last sync.
- Order and order lines, price snapshot/override audit, requested date, schedule version, route/driver, confirmation events.
- Delivery stop/completion, actual quantities, exception, signature/BOL references, approver and approval time.
- Serialized asset, current custody/location, customer-site assignment, condition/inspection, movement event history.
- Recurring charge plan and generated period charges.
- Billing batch, included/excluded order/charge lines, QBO invoice ID/number, idempotency key, send/sync state.
- Invoice/payment status cache with QBO source identifiers and last-reconciled timestamp.
- User, role, scoped access, activity/audit event, outbound message and delivery result.

## 8. Non-functional requirements

- **Security:** Enforce least-privilege roles in server/database rules, not only by hiding UI controls. Keep OAuth tokens and documents private. Log access to sensitive onboarding records. Never store card PAN/CVV.
- **Financial integrity:** Use decimal-safe money handling; preserve approved rate and quantity snapshots; reconcile totals with QBO; prevent duplicate invoice creation; retain references to the originating order and batch.
- **Reliability:** All external QBO writes are retry-safe, logged, and recoverable. A QBO outage must not erase orders or delivery work. Failed syncs are visible and actionable.
- **Auditability:** Record actor, timestamp, before/after values, and reason for sensitive edits, overrides, delivery corrections, status transitions, asset movements, and billing actions.
- **Performance:** Load the first useful mobile screen quickly; paginate large customer/order/asset lists and search server-side where dataset size requires it.
- **Accessibility:** Keyboard-operable desktop views, labels for inputs, semantic statuses in addition to color, and sufficient contrast/touch targets.
- **Time and retention:** Store canonical timestamps consistently, display in the user's configured/business timezone, and define retention for BOLs, signatures, W-9s, PSA, and credit documents with the business/accounting team.
- **Environment separation:** Use separate QBO development/sandbox and production configurations and separate staging/production app environments.

## 9. MVP acceptance criteria

1. Staff can create a prospect, add contacts and locations, upload onboarding records, and see what is still missing.
2. Staff can create an order against an active customer/location and see requested date separately from scheduled date.
3. Dispatch can schedule an order, assign a driver, and trigger one customer confirmation for that schedule version.
4. Customer confirmation or change request is recorded against the order and visible to staff.
5. A driver can complete a delivery on a phone, record actual quantities and asset movements, and optionally attach signature/BOL.
6. Partial/failed deliveries and missing required evidence do not become billing-ready silently.
7. An asset can be assigned to a customer/site and its current location plus complete movement/inspection history can be found.
8. Billing can preview a monthly customer batch and understand every included line before committing it.
9. Creating/retrying a batch produces no duplicate QBO invoice; the resulting QBO invoice number, amount, terms/due date, and link are visible in OGS.
10. When a QBO invoice/payment is updated, OGS reflects open/partial/paid/reversed status after webhook processing or scheduled reconciliation.
11. If QBO is disconnected, rate/item mapping is missing, or invoice creation fails, the user sees a clear error and the system retains the order/batch for safe recovery.
12. Core staff workflows are usable at phone widths and tablet widths without a legacy dashboard or desktop-only table being required.

## 10. Suggested delivery phases

### Phase 0 — Discovery and technical spike

- Observe current order-to-cash process with dispatch, account management, delivery, and accounting.
- Confirm billing cadence, customer-specific rates, product units/tax rules, QBO company/plan, current customer/product/invoice cleanliness, and invoice email ownership.
- Audit existing Firebase auth/rules, data model, customer onboarding, tank/asset service, email functions, order workflow, and invoice flows. Mark each as reuse, adapt, migrate, or retire.
- Connect a minimal server-side integration to QBO sandbox; test OAuth, customer/item reads, invoice creation, and invoice/payment change handling.
- Produce approved workflow diagrams, state transitions, migration plan, and non-functional/security decisions before full estimates.

### Phase 1 — MVP staff workspace

- New mobile-first staff shell and Orders work queue/detail/create flow.
- Customer/contact/location records and onboarding checklist/files.
- Dispatch scheduling and customer confirmation email.
- Driver stop completion and optional evidence capture.
- Operational asset list, assignment, movement history, and inspection alert.
- QBO connection, product/customer mapping, monthly invoice batch creation, invoice/payment status sync.
- Recurring rental/service charge plans if they are required for the first invoice cycle; otherwise schedule for the first follow-on release.

### Phase 2 — Expand and retire legacy staff UI

- Customer self-service confirmation/order history enhancements.
- SMS, advanced recurring billing, exception analytics, barcode/QR scanning, richer route optimization, and expanded accounting synchronization as prioritized.
- Migrate or archive legacy staff screens after workflow parity and user acceptance; retain customer portal until its replacement is separately scoped.

## 11. Assumptions and decisions required during discovery

These are explicit scoping assumptions, not settled policy:

1. **Billing cadence:** Monthly by customer is the default batching model; confirm whether billing is monthly, weekly, route-based, or mixed.
2. **Invoice sending:** QBO is the recommended invoice email sender to avoid duplicate invoice systems; confirm whether accounting wants QBO to send or another approved mail process.
3. **Net 30:** Net 30 is the target default for approved accounts; confirm exceptions, effective date, credit limits, and how existing customers migrate.
4. **Pricing:** QBO item `UnitPrice` can supply a standard rate. Confirm whether customer-specific price lists/contract rates are required and where those rates should be mastered. Do not assume the standard item rate is sufficient for OGS pricing.
5. **Catalog governance:** Confirm whether staff may change products/rates only in QBO or whether an authorized sync/import workflow is required.
6. **QBO scope:** Confirm the exact QBO company, plan, current invoice/customer/product structure, class/location/tax usage, and whether QBO Online is the system in use.
7. **Customer matching:** Decide how duplicate QBO customers will be resolved and who can merge/repair mappings.
8. **Customer approval:** Decide when orders are allowed during onboarding and which documents/credit approvals block service.
9. **Messaging:** Confirm email provider/templates, customer confirmation deadline, reminder timing, sender identity, and whether SMS is an MVP requirement.
10. **Delivery evidence:** Decide which customers/order types require signature/BOL, who may waive missing evidence, and document retention period.
11. **Assets:** Confirm what OGS calls an asset (cylinders, dewars, tanks, pallets, other equipment), serial/barcode availability, customer-owned assets, and the desired meaning of “customer inventory.”
12. **Recurring charges:** Confirm charge types (rental, delivery, service), cadence, proration, pause/cancel rules, tax treatment, and whether these belong in the first invoice batch.
13. **Payments:** MVP reads payment state from QBO; confirm whether online payment acceptance, card-on-file, or payment processing is explicitly excluded from this launch.
14. **Migration and rollout:** Choose pilot users/customers, staging approach, historical data needs, cutover date, and whether the old and new staff UI will run in parallel.

## 12. Out of scope for the first MVP unless discovery elevates an item

- Replacing QuickBooks as the general ledger or copying all accounting data into OGS.
- Processing card/bank payments or storing payment credentials.
- QuickBooks Desktop integration.
- Automatic full bi-directional synchronization of every customer/contact field.
- GPS vehicle tracking or route optimization beyond current scheduling needs.
- Full customer-portal replacement.
- Automated tax/accounting decisions outside QBO configuration.
- Fixed-asset depreciation/accounting and QBO asset-register synchronization.

## 13. QuickBooks planning references

- [Intuit OAuth 2.0 and QuickBooks Online scopes](https://developer.intuit.com/app/developer/qbo/docs/develop/authentication-and-authorization/oauth-2.0) — connection and accounting scope planning.
- [Intuit QuickBooks Online API overview](https://static.developer.intuit.com/output_html/qbo/docs/learn/explore-the-quickbooks-online-api.html) — API entities and supported operations.
- [Intuit Item API reference](https://developer.intuit.com/app/developer/qbo/docs/api/accounting/all-entities/Item) — item catalog and `UnitPrice` field.
- [Intuit Invoice API reference](https://developer.intuit.com/app/developer/qbo/docs/api/accounting/all-entities/invoice) — invoice data and rules.
- [Intuit webhook best practices](https://static.developer.intuit.com/output_html/qbo/docs/develop/webhooks/best-practices.html) — timely acknowledgements, retries, asynchronous handling, and reconciliation.
- [Intuit webhook verification](https://static.developer.intuit.com/output_html/qbo/docs/develop/webhooks/configure-webhooks.html) — verifier token/signature validation.
