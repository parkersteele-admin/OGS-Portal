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
import type { AppRole, FulfilledBy, OrderLine, OrderStatus, OrderTotals } from './types'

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
