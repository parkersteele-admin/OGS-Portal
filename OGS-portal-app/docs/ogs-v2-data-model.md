# OGS App v2 — Data Model (draft 2026-12-08)

## Conventions
- All new collections are prefixed `v2_`. The legacy cleanup script must never touch them.
- Money is stored as integer cents. No floating-point math anywhere.
- Business dates are `YYYY-MM-DD` strings in America/New_York. Event times are Firestore Timestamps.
- Roles come from the `appRole` custom claim only (admin | staff | driver). Rules use the existing `isAppAdmin()`, `isAppStaff()`, `isAppDriver()`, `isAppUser()` helpers.
- All v2 Cloud Functions deploy to `us-east5`.
- Every write that changes status, pricing, quantities, assets or billing goes through a callable function in functions-v2 and appends an event. Client writes are limited to order drafts and contact/location notes.

## v2_customers/{customerId}
- name
- status: prospect | onboarding | active | on_hold | inactive (changes recorded as events)
- accountOwnerUid
- qboCustomerId
- termsLabel
- deliveryFee: { enabled, amountCents, qboItemId }
- authorizationOnFile: boolean. Card and bank numbers are NEVER stored.
- onboardingComplete: boolean
- createdAt, createdBy, updatedAt

Subcollections:
- contacts/{id}: name, role, email, phone, isOrdering, isBilling, emailOptOut, optOutReason
- locations/{id}: label, street, city, state, zip, deliveryNotes, active
- prices/{productId}: unitPriceCents, effectiveFrom, setBy, note. Customer-specific price; overrides the standard rate.
- documents/{id}: type (psa | w9 | credit_app | payment_auth | tax_exempt), status (requested | sent | signed | expired), signedAt, storagePath (restricted bucket path), requestedBy

## v2_products/{productId}
- qboItemId, name, sku, unit
- kind: gas | hardgoods | fee | rental
- standardRateCents (synced from QBO Item UnitPrice)
- assetTypeId: set when selling or swapping this product moves a cylinder, cage or dolly
- active, lastSyncedAt

## v2_assetTypes/{assetTypeId}
- name (e.g. "Argon 300", "Cage", "Dolly")
- dailyRateCents: one rate for all customers, no free days
- rentProductId: the QBO item used for the rent line
- owner: linde | ogs
- active

## v2_orders/{orderId}
- number: OGS-00001, from v2_counters
- customerId, locationId
- customerSnapshot: { name, locationLabel, address }
- source: app | qbo_import | legacy
- fulfilledBy: ogs | linde
- status: draft | new | needs_scheduling | awaiting_confirmation | scheduled | delivered_needs_review | ready_to_bill | billed | cancelled
- exception: { active, reason } (separate flag, not a status)
- requestedDate
- schedule: { date, window, assignedUid, version }
- confirmation: { state (pending | confirmed | change_requested | no_response | verbal), respondedAt, respondedBy, scheduleVersion }
- lines[]: { productId, qboItemId, description, qty, unitPriceCents, priceSource (standard | customer | override), overrideReason, lineTotalCents, isDeliveryFee }
- totals: { subtotalCents, deliveryFeeCents, totalCents }
  - Computed ONLY server-side.
  - The delivery fee is exactly one line. It is never added again on top of the line total (regression for the legacy double-count bug).
- assetMoves[]: { assetTypeId, delivered, returned } (counts recorded at completion)
- delivery: { completedAt, recordedBy, outcome (delivered | partial | unable | follow_up), notes, bolPath, signaturePath }
- readyToBill: { approvedBy, approvedAt }
- billing: { batchId, qboInvoiceId, qboDocNumber, invoiceStatus (open | partial | paid | voided | sync_error), balanceCents, lastSyncedAt }

Subcollection:
- events/{id}: type, actorUid, at, before, after, reason

## v2_assetMovements/{id} (append-only ledger)
- customerId, locationId, assetTypeId
- qty: positive = delivered, negative = returned
- businessDate
- reason: delivery | return | adjustment | opening_balance
- orderId (optional), recordedBy, note

## v2_assetBalances/{customerId_locationId_assetTypeId}
- qty, updatedAt
- Derived. Maintained by a function from the ledger, and always rebuildable from it.

## Rent rule
- Rent for a period = sum over each day of (units held at end of day) × dailyRateCents, per asset type, per customer.
- The delivery day counts. The return day does not.
- Computed by a server function from v2_assetMovements. It is never stored as an editable number until it lands in a batch preview.

## v2_billingBatches/{period, e.g. 2026-12}
- status: draft | previewed | committing | committed | partial_failure
- createdBy, createdAt

Subcollection:
- invoices/{customerId}:
  - orderIds[]
  - lines[]: order lines + rent lines + excluded lines with a reason
  - totalCents, idempotencyKey
  - state: drafting | created | sent | failed_needs_review
  - qboInvoiceId, qboDocNumber, error

## v2_messages/{id}
- to
- template: delivery_confirmation | reminder | delivered | onboarding_request
- orderId (optional), customerId, scheduleVersion (optional)
- status, providerId (Resend), sentAt, error
- Unique per (orderId, template, scheduleVersion) to prevent duplicate sends.

## v2_integrations/qbo
- realmId, companyName, connected, lastSyncAt, lastError, cdcCursor
- OAuth tokens live in Secret Manager, never in Firestore.

## v2_counters/{name}
- Next value for order numbers.
