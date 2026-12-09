/** Request/response types for the functions-v2 callables. Shared by client and server. */
import type { BusinessDate } from './dates'
import type { RentResult } from './domain/rent'
import type { LineInput } from './domain/pricing'
import type {
  AssetTypeInput,
  ContactInput,
  CustomerInput,
  CustomerPriceInput,
  LocationInput,
  ProductInput,
} from './domain/validate'
import type { AssetCountInput, DeliveredLineInput } from './domain/delivery'
import type {
  AppRole,
  DeliveryOutcome,
  FulfilledBy,
  MessageStatus,
  OrderLine,
  OrderStatus,
  OrderTotals,
  ScheduleWindow,
} from './types'

/**
 * Every mutating callable takes a client-generated requestId (8–128 chars of
 * [A-Za-z0-9_-]). Retrying with the same requestId never applies the change
 * twice; it returns the result of the first call.
 */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/

export interface CreateOrderRequest {
  requestId: string
  customerId: string
  locationId: string
  requestedDate?: BusinessDate | null
  fulfilledBy?: FulfilledBy
  lines: LineInput[]
}

export interface UpdateOrderDraftRequest {
  requestId: string
  orderId: string
  customerId?: string
  locationId?: string
  requestedDate?: BusinessDate | null
  fulfilledBy?: FulfilledBy
  lines: LineInput[]
}

export interface ReleaseOrderRequest {
  requestId: string
  orderId: string
}

export interface OrderMutationResponse {
  orderId: string
  number: string | null
  status: OrderStatus
  lines: OrderLine[]
  totals: OrderTotals
  /** true when this requestId had already been applied and nothing changed. */
  replayed: boolean
}

export interface RecordAssetMovementRequest {
  requestId: string
  customerId: string
  locationId: string
  assetTypeId: string
  qty: number
  businessDate: BusinessDate
  reason: 'adjustment' | 'opening_balance'
  note?: string | null
}

export interface RecordAssetMovementResponse {
  movementId: string
  replayed: boolean
}

export interface RebuildAssetBalancesRequest {
  customerId?: string | null
}

export interface RebuildAssetBalancesResponse {
  movementsRead: number
  balancesWritten: number
  balancesDeleted: number
}

export interface CalculateRentRequest {
  customerId: string
  periodStart: BusinessDate
  periodEnd: BusinessDate
}

export type CalculateRentResponse = RentResult & { customerId: string }

/** Read-only server pricing for the order form: exactly what createOrder would store. */
export interface PreviewOrderRequest {
  customerId: string
  locationId: string
  requestedDate?: BusinessDate | null
  lines: LineInput[]
}

export interface PreviewOrderResponse {
  lines: OrderLine[]
  totals: OrderTotals
}

// ── Customers (admin/staff). Each writes v2_customers/{id}/events/{requestId}. ──

/** Omit customerId to create (the new id is the requestId). `reason` is stored on a status-change event. */
export type SaveCustomerRequest = CustomerInput & { requestId: string; customerId?: string | null; reason?: string | null }
export type SaveContactRequest = ContactInput & { requestId: string; customerId: string; contactId?: string | null }
export type SaveLocationRequest = LocationInput & { requestId: string; customerId: string; locationId?: string | null }
export type SetCustomerPriceRequest = CustomerPriceInput & { requestId: string; customerId: string }

// ── Catalog (admin). Each writes v2_products|v2_assetTypes/{id}/events/{requestId}. ──
export type SaveProductRequest = ProductInput & { requestId: string; productId?: string | null }
export type SaveAssetTypeRequest = AssetTypeInput & { requestId: string; assetTypeId?: string | null }

/** Result of every save callable. changed=false: the input matched what was stored; nothing was written. */
export interface SaveResponse {
  id: string
  replayed: boolean
  changed: boolean
}

export interface AppUser {
  uid: string
  email: string | null
  displayName: string | null
  role: AppRole
  disabled: boolean
}

export interface ListAppUsersResponse {
  users: AppUser[]
}

// ── Scheduling, confirmation, delivery, review (workflow steps 2–5) ──────────

/** Where an order's emails stand, as returned by the callables that send them. */
export interface EmailOutcome {
  messageId: string
  status: MessageStatus
  to: string | null
  error: string | null
}

/**
 * Schedule or reschedule (admin/staff). assignee is an app user's uid, or
 * LINDE_ASSIGNEE. Bumps schedule.version, sets awaiting_confirmation, and
 * emails the ordering contact a confirmation for the new version.
 */
export interface ScheduleOrderRequest {
  requestId: string
  orderId: string
  date: BusinessDate
  window: ScheduleWindow
  assignee: string
}

export interface ScheduleOrderResponse {
  orderId: string
  status: OrderStatus
  scheduleVersion: number
  email: EmailOutcome | null
  replayed: boolean
}

/** "Confirmed by phone" (admin/staff): awaiting_confirmation → scheduled, confirmation.state = verbal. */
export interface ConfirmByPhoneRequest {
  requestId: string
  orderId: string
  note?: string | null
}

/** A photo or signature sent with a delivery: base64 of the bytes (no data: prefix). */
export interface UploadedFile {
  contentType: string
  base64: string
}

/**
 * Record a delivery (admin/staff, or the driver assigned to the order).
 * Every non-fee line needs a deliveredQty (index into order.lines). Asset
 * counts are per asset type. Writes ledger movements, sets
 * delivered_needs_review (+ exception unless delivered) and emails a summary.
 */
export interface RecordDeliveryRequest {
  requestId: string
  orderId: string
  outcome: DeliveryOutcome
  /** Defaults to today (New York). */
  deliveredOn?: BusinessDate | null
  lines: DeliveredLineInput[]
  assets: AssetCountInput[]
  notes?: string | null
  bolPhoto?: UploadedFile | null
  signature?: UploadedFile | null
}

/** Review corrections (admin/staff). reason is required; originals are kept in the event. */
export interface ReviewDeliveryRequest {
  requestId: string
  orderId: string
  lines?: DeliveredLineInput[]
  assets?: AssetCountInput[]
  reason: string
}

export interface ReviewDeliveryResponse extends OrderActionResponse {
  changed: boolean
}

/** delivered_needs_review → ready_to_bill. An active exception needs a resolution note, which clears it. */
export interface MarkReadyToBillRequest {
  requestId: string
  orderId: string
  resolution?: string | null
}

export interface OrderActionResponse {
  orderId: string
  status: OrderStatus
  replayed: boolean
  email?: EmailOutcome | null
}

/** Reads a delivery's BOL photo or signature (admin/staff, or the assigned driver). */
export interface GetDeliveryFileRequest {
  orderId: string
  kind: 'bol' | 'signature'
}

export interface GetDeliveryFileResponse {
  contentType: string
  base64: string
}
