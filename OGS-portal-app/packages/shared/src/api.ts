/** Request/response types for the functions-v2 callables. Shared by client and server. */
import type { BusinessDate } from './dates'
import type { RentResult } from './domain/rent'
import type { LineInput } from './domain/pricing'
import type { FulfilledBy, OrderLine, OrderStatus, OrderTotals } from './types'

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
