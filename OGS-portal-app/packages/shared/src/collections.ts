/** Collection names and path builders for every v2_ collection. */
import type { MessageTemplate } from './types'

export const COLLECTIONS = {
  customers: 'v2_customers',
  products: 'v2_products',
  assetTypes: 'v2_assetTypes',
  orders: 'v2_orders',
  assetMovements: 'v2_assetMovements',
  assetBalances: 'v2_assetBalances',
  billingBatches: 'v2_billingBatches',
  messages: 'v2_messages',
  integrations: 'v2_integrations',
  counters: 'v2_counters',
} as const

export const SUBCOLLECTIONS = {
  contacts: 'contacts',
  locations: 'locations',
  prices: 'prices',
  documents: 'documents',
  events: 'events',
  invoices: 'invoices',
} as const

export const COUNTER_IDS = { orders: 'orders' } as const
export const INTEGRATION_IDS = { qbo: 'qbo' } as const

export const paths = {
  customer: (customerId: string) => `${COLLECTIONS.customers}/${customerId}`,
  contacts: (customerId: string) => `${COLLECTIONS.customers}/${customerId}/${SUBCOLLECTIONS.contacts}`,
  locations: (customerId: string) => `${COLLECTIONS.customers}/${customerId}/${SUBCOLLECTIONS.locations}`,
  location: (customerId: string, locationId: string) =>
    `${COLLECTIONS.customers}/${customerId}/${SUBCOLLECTIONS.locations}/${locationId}`,
  prices: (customerId: string) => `${COLLECTIONS.customers}/${customerId}/${SUBCOLLECTIONS.prices}`,
  price: (customerId: string, productId: string) =>
    `${COLLECTIONS.customers}/${customerId}/${SUBCOLLECTIONS.prices}/${productId}`,
  documents: (customerId: string) => `${COLLECTIONS.customers}/${customerId}/${SUBCOLLECTIONS.documents}`,
  contact: (customerId: string, contactId: string) =>
    `${COLLECTIONS.customers}/${customerId}/${SUBCOLLECTIONS.contacts}/${contactId}`,
  customerEvents: (customerId: string) => `${COLLECTIONS.customers}/${customerId}/${SUBCOLLECTIONS.events}`,
  productEvents: (productId: string) => `${COLLECTIONS.products}/${productId}/${SUBCOLLECTIONS.events}`,
  assetTypeEvents: (assetTypeId: string) => `${COLLECTIONS.assetTypes}/${assetTypeId}/${SUBCOLLECTIONS.events}`,
  product: (productId: string) => `${COLLECTIONS.products}/${productId}`,
  assetType: (assetTypeId: string) => `${COLLECTIONS.assetTypes}/${assetTypeId}`,
  order: (orderId: string) => `${COLLECTIONS.orders}/${orderId}`,
  orderEvents: (orderId: string) => `${COLLECTIONS.orders}/${orderId}/${SUBCOLLECTIONS.events}`,
  assetMovement: (movementId: string) => `${COLLECTIONS.assetMovements}/${movementId}`,
  assetBalance: (customerId: string, locationId: string, assetTypeId: string) =>
    `${COLLECTIONS.assetBalances}/${assetBalanceId(customerId, locationId, assetTypeId)}`,
  billingBatch: (period: string) => `${COLLECTIONS.billingBatches}/${period}`,
  batchInvoices: (period: string) => `${COLLECTIONS.billingBatches}/${period}/${SUBCOLLECTIONS.invoices}`,
  message: (id: string) => `${COLLECTIONS.messages}/${id}`,
  integration: (id: string) => `${COLLECTIONS.integrations}/${id}`,
  counter: (name: string) => `${COLLECTIONS.counters}/${name}`,
} as const

/** v2_assetBalances doc id: customerId_locationId_assetTypeId. */
export function assetBalanceId(customerId: string, locationId: string, assetTypeId: string): string {
  return `${customerId}_${locationId}_${assetTypeId}`
}

/** Deterministic v2_messages doc id: one message per (orderId, template, scheduleVersion). */
export function messageId(orderId: string, template: MessageTemplate, scheduleVersion: number | null): string {
  return `${orderId}_${template}_${scheduleVersion ?? 'na'}`
}

/** Billing batch id for a month: "2026-12". */
export function billingPeriodId(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`
}
