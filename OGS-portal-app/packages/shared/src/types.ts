/**
 * Firestore document types for every v2_ collection, exactly as specified in
 * docs/ogs-v2-data-model.md. Absent values are stored as null, not omitted.
 *
 * Timestamps are typed structurally (TimestampLike) so this package does not
 * depend on either the client or the Admin Firestore SDK; both SDKs'
 * Timestamp classes satisfy it.
 */
import type { BusinessDate } from './dates'
import type { Cents } from './money'

export type TimestampLike = {
  readonly seconds: number
  readonly nanoseconds: number
  toMillis(): number
}

export type WithId<T> = T & { readonly id: string }

// ── Roles ────────────────────────────────────────────────────────────────────
export const APP_ROLES = ['admin', 'staff', 'driver'] as const
export type AppRole = (typeof APP_ROLES)[number]

// ── v2_customers/{customerId} ────────────────────────────────────────────────
export const CUSTOMER_STATUSES = ['prospect', 'onboarding', 'active', 'on_hold', 'inactive'] as const
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number]

export interface DeliveryFeeSettings {
  enabled: boolean
  amountCents: Cents
  qboItemId: string | null
}

export interface Customer {
  name: string
  status: CustomerStatus
  accountOwnerUid: string | null
  qboCustomerId: string | null
  termsLabel: string | null
  deliveryFee: DeliveryFeeSettings
  /** Card and bank numbers are NEVER stored. */
  authorizationOnFile: boolean
  onboardingComplete: boolean
  /**
   * Free-text office notes. NOT in docs/ogs-v2-data-model.md: added because the
   * customer form requires it (2026-12-09). Written only by saveCustomer.
   */
  notes: string | null
  createdAt: TimestampLike | null
  createdBy: string | null
  updatedAt: TimestampLike | null
}

// v2_customers/{customerId}/contacts/{id}
export interface Contact {
  name: string
  role: string | null
  email: string | null
  phone: string | null
  isOrdering: boolean
  isBilling: boolean
  emailOptOut: boolean
  optOutReason: string | null
}

// v2_customers/{customerId}/locations/{id}
export interface Location {
  label: string
  street: string
  city: string
  state: string
  zip: string
  deliveryNotes: string | null
  active: boolean
}

// v2_customers/{customerId}/prices/{productId}
/** Customer-specific price; overrides the standard rate from effectiveFrom on. */
export interface CustomerPrice {
  unitPriceCents: Cents
  effectiveFrom: BusinessDate
  setBy: string | null
  note: string | null
}

// v2_customers/{customerId}/documents/{id}
export const CUSTOMER_DOCUMENT_TYPES = ['psa', 'w9', 'credit_app', 'payment_auth', 'tax_exempt'] as const
export type CustomerDocumentType = (typeof CUSTOMER_DOCUMENT_TYPES)[number]
export const CUSTOMER_DOCUMENT_STATUSES = ['requested', 'sent', 'signed', 'expired'] as const
export type CustomerDocumentStatus = (typeof CUSTOMER_DOCUMENT_STATUSES)[number]

export interface CustomerDocument {
  type: CustomerDocumentType
  status: CustomerDocumentStatus
  signedAt: TimestampLike | null
  /** Path in the restricted bucket. */
  storagePath: string | null
  requestedBy: string | null
}

// ── v2_products/{productId} ──────────────────────────────────────────────────
export const PRODUCT_KINDS = ['gas', 'hardgoods', 'fee', 'rental'] as const
export type ProductKind = (typeof PRODUCT_KINDS)[number]

export interface Product {
  qboItemId: string | null
  name: string
  sku: string | null
  unit: string | null
  kind: ProductKind
  /** Synced from the QBO Item UnitPrice. */
  standardRateCents: Cents | null
  /** Set when selling or swapping this product moves a cylinder, cage or dolly. */
  assetTypeId: string | null
  active: boolean
  lastSyncedAt: TimestampLike | null
}

// ── v2_assetTypes/{assetTypeId} ──────────────────────────────────────────────
export const ASSET_OWNERS = ['linde', 'ogs'] as const
export type AssetOwner = (typeof ASSET_OWNERS)[number]

export interface AssetType {
  name: string
  /** One rate for all customers, no free days. */
  dailyRateCents: Cents
  /** The QBO item used for the rent line. */
  rentProductId: string | null
  owner: AssetOwner
  active: boolean
}

// ── v2_orders/{orderId} ──────────────────────────────────────────────────────
export const ORDER_SOURCES = ['app', 'qbo_import', 'legacy'] as const
export type OrderSource = (typeof ORDER_SOURCES)[number]

export const FULFILLED_BY = ['ogs', 'linde'] as const
export type FulfilledBy = (typeof FULFILLED_BY)[number]

export const ORDER_STATUSES = [
  'draft',
  'new',
  'needs_scheduling',
  'awaiting_confirmation',
  'scheduled',
  'delivered_needs_review',
  'ready_to_bill',
  'billed',
  'cancelled',
] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

export const CONFIRMATION_STATES = ['pending', 'confirmed', 'change_requested', 'no_response', 'verbal'] as const
export type ConfirmationState = (typeof CONFIRMATION_STATES)[number]

export const PRICE_SOURCES = ['standard', 'customer', 'override'] as const
export type PriceSource = (typeof PRICE_SOURCES)[number]

/** Delivery windows offered when scheduling (docs/OPERATIONS_WORKFLOW.md step 2). */
export const SCHEDULE_WINDOWS = ['morning', 'afternoon', 'anytime'] as const
export type ScheduleWindow = (typeof SCHEDULE_WINDOWS)[number]

export const DELIVERY_OUTCOMES = ['delivered', 'partial', 'unable', 'follow_up'] as const
export type DeliveryOutcome = (typeof DELIVERY_OUTCOMES)[number]

export const INVOICE_STATUSES = ['open', 'partial', 'paid', 'voided', 'sync_error'] as const
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]

export interface CustomerSnapshot {
  name: string
  locationLabel: string
  address: string
}

export interface OrderException {
  active: boolean
  reason: string | null
}

export interface OrderSchedule {
  date: BusinessDate | null
  /** A ScheduleWindow once scheduled by scheduleOrder. */
  window: string | null
  assignedUid: string | null
  version: number
}

export interface OrderConfirmation {
  state: ConfirmationState
  respondedAt: TimestampLike | null
  /** A uid (staff, "Confirmed by phone") or "customer" (email link). */
  respondedBy: string | null
  scheduleVersion: number
  /**
   * NOT in the data model (added 2026-12-09): when this schedule version was
   * sent for confirmation. The hourly sweep reminds after 24h and flags
   * no_response after 48h from here.
   */
  requestedAt?: TimestampLike | null
  /** Added 2026-12-09: when the 24h reminder was sent for this version. */
  remindedAt?: TimestampLike | null
  /** Added 2026-12-09: the customer's change-request text, or the staff note on a phone confirmation. */
  note?: string | null
}

export interface OrderLine {
  /** null only on the delivery-fee line, which is identified by qboItemId. */
  productId: string | null
  qboItemId: string | null
  description: string
  qty: number
  unitPriceCents: Cents
  priceSource: PriceSource
  overrideReason: string | null
  lineTotalCents: Cents
  isDeliveryFee: boolean
  /**
   * NOT in the data model (added 2026-12-09): the quantity actually delivered,
   * set by recordDelivery and corrected in review. Absent/null until then.
   * qty, unitPriceCents and lineTotalCents stay as ordered; billing uses this.
   */
  deliveredQty?: number | null
}

/** Computed ONLY server-side. totalCents = subtotalCents + deliveryFeeCents = sum of all lineTotalCents. */
export interface OrderTotals {
  subtotalCents: Cents
  deliveryFeeCents: Cents
  totalCents: Cents
}

export interface OrderAssetMove {
  assetTypeId: string
  delivered: number
  returned: number
}

export interface OrderDelivery {
  /** Added 2026-12-09: the business date of the delivery (ledger movements use it). */
  deliveredOn?: BusinessDate | null
  completedAt: TimestampLike | null
  recordedBy: string | null
  outcome: DeliveryOutcome
  notes: string | null
  bolPath: string | null
  signaturePath: string | null
}

export interface OrderReadyToBill {
  approvedBy: string
  approvedAt: TimestampLike
}

export interface OrderBilling {
  batchId: string | null
  qboInvoiceId: string | null
  qboDocNumber: string | null
  invoiceStatus: InvoiceStatus | null
  balanceCents: Cents | null
  lastSyncedAt: TimestampLike | null
}

export interface Order {
  /** OGS-00001, from v2_counters. null while the order is a draft. */
  number: string | null
  customerId: string
  locationId: string
  customerSnapshot: CustomerSnapshot | null
  source: OrderSource
  fulfilledBy: FulfilledBy
  status: OrderStatus
  /** Separate flag, not a status. */
  exception: OrderException
  requestedDate: BusinessDate | null
  schedule: OrderSchedule
  confirmation: OrderConfirmation | null
  lines: OrderLine[]
  totals: OrderTotals
  /** Counts recorded at completion. */
  assetMoves: OrderAssetMove[]
  delivery: OrderDelivery | null
  readyToBill: OrderReadyToBill | null
  billing: OrderBilling | null
}

/**
 * One audit entry. Used for v2_orders/{id}/events (per the model) and, with
 * the same shape, for v2_customers/{id}/events, v2_products/{id}/events and
 * v2_assetTypes/{id}/events (status and price changes there must also be
 * recorded as events). The doc id is the requestId of the change.
 */
export interface AuditEvent {
  type: string
  actorUid: string
  at: TimestampLike | null
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  reason: string | null
}

// v2_orders/{orderId}/events/{id}
export type OrderEvent = AuditEvent

// ── v2_assetMovements/{id} (append-only ledger) ─────────────────────────────
export const ASSET_MOVEMENT_REASONS = ['delivery', 'return', 'adjustment', 'opening_balance'] as const
export type AssetMovementReason = (typeof ASSET_MOVEMENT_REASONS)[number]

export interface AssetMovement {
  customerId: string
  locationId: string
  assetTypeId: string
  /** Positive = delivered, negative = returned. */
  qty: number
  businessDate: BusinessDate
  reason: AssetMovementReason
  orderId: string | null
  recordedBy: string
  note: string | null
}

// ── v2_assetBalances/{customerId_locationId_assetTypeId} ────────────────────
/** Derived from the ledger by a function; always rebuildable. */
export interface AssetBalance {
  qty: number
  updatedAt: TimestampLike | null
}

// ── v2_billingBatches/{period} ───────────────────────────────────────────────
export const BILLING_BATCH_STATUSES = ['draft', 'previewed', 'committing', 'committed', 'partial_failure'] as const
export type BillingBatchStatus = (typeof BILLING_BATCH_STATUSES)[number]

export interface BillingBatch {
  status: BillingBatchStatus
  createdBy: string
  createdAt: TimestampLike | null
}

export const BATCH_INVOICE_STATES = ['drafting', 'created', 'sent', 'failed_needs_review'] as const
export type BatchInvoiceState = (typeof BATCH_INVOICE_STATES)[number]

/**
 * The model says "order lines + rent lines + excluded lines with a reason".
 * PROVISIONAL shape until the billing work defines it.
 */
export interface BatchInvoiceLine {
  kind: 'order' | 'rent' | 'excluded'
  orderId: string | null
  assetTypeId: string | null
  qboItemId: string | null
  description: string
  qty: number
  unitPriceCents: Cents
  lineTotalCents: Cents
  excludedReason: string | null
}

// v2_billingBatches/{period}/invoices/{customerId}
export interface BatchInvoice {
  orderIds: string[]
  lines: BatchInvoiceLine[]
  totalCents: Cents
  idempotencyKey: string
  state: BatchInvoiceState
  qboInvoiceId: string | null
  qboDocNumber: string | null
  error: string | null
}

// ── v2_messages/{id} ─────────────────────────────────────────────────────────
/** change_request (staff notification) was added 2026-12-09; the rest are from the data model. */
export const MESSAGE_TEMPLATES = ['delivery_confirmation', 'reminder', 'delivered', 'onboarding_request', 'change_request'] as const
export type MessageTemplate = (typeof MESSAGE_TEMPLATES)[number]

/** Unique per (orderId, template, scheduleVersion); see messageId(). */
export interface Message {
  to: string
  template: MessageTemplate
  orderId: string | null
  customerId: string
  scheduleVersion: number | null
  /** queued → sending → sent | failed; skipped when there was no one to send to (or the schedule changed first). */
  status: MessageStatus
  /** Resend message id. */
  providerId: string | null
  sentAt: TimestampLike | null
  error: string | null
  /** Added 2026-12-09. */
  subject?: string | null
  createdAt?: TimestampLike | null
}

export const MESSAGE_STATUSES = ['queued', 'sending', 'sent', 'failed', 'skipped'] as const
export type MessageStatus = (typeof MESSAGE_STATUSES)[number]

// ── v2_integrations/qbo ──────────────────────────────────────────────────────
/** OAuth tokens live in Secret Manager, never in Firestore. */
export interface QboIntegration {
  realmId: string | null
  companyName: string | null
  connected: boolean
  lastSyncAt: TimestampLike | null
  lastError: string | null
  cdcCursor: string | null
}

// ── v2_counters/{name} ───────────────────────────────────────────────────────
export interface Counter {
  /** Next value to hand out. */
  next: number
}
