/** Live data hooks for the office screens. Every list is small enough to load whole and filter on the device. */
import type { AssetMovement, AssetType, Contact, Customer, CustomerPrice, Location, Message, Order, Product, AuditEvent, WithId } from '@ogs/shared'
import { useLiveDoc, useLiveQuery } from './live'

export type Row<T> = WithId<T>

export const useCustomers = () => useLiveQuery<Row<Customer>>('customers', (c) => c.customers())
export const useCustomer = (id: string | undefined) =>
  useLiveDoc<Row<Customer>>(id ? `customer:${id}` : null, (c) => c.customer(id as string))
export const useContacts = (customerId: string) =>
  useLiveQuery<Row<Contact>>(`contacts:${customerId}`, (c) => c.contacts(customerId))
export const useLocations = (customerId: string | null) =>
  useLiveQuery<Row<Location>>(customerId ? `locations:${customerId}` : null, (c) => c.locations(customerId as string))
export const usePrices = (customerId: string) =>
  useLiveQuery<Row<CustomerPrice>>(`prices:${customerId}`, (c) => c.prices(customerId))
export const useCustomerEvents = (customerId: string) =>
  useLiveQuery<Row<AuditEvent>>(`customerEvents:${customerId}`, (c) =>
    c.fs.query(c.customerEvents(customerId), c.fs.orderBy('at', 'desc'), c.fs.limit(50)),
  )
export const useCustomerOrders = (customerId: string) =>
  useLiveQuery<Row<Order>>(`customerOrders:${customerId}`, (c) =>
    c.fs.query(c.orders(), c.fs.where('customerId', '==', customerId), c.fs.limit(200)),
  )

export const useProducts = () => useLiveQuery<Row<Product>>('products', (c) => c.products())
export const useAssetTypes = () => useLiveQuery<Row<AssetType>>('assetTypes', (c) => c.assetTypes())

export const useOrder = (id: string | undefined) => useLiveDoc<Row<Order>>(id ? `order:${id}` : null, (c) => c.order(id as string))
export const useOrderEvents = (orderId: string) =>
  useLiveQuery<Row<AuditEvent>>(`orderEvents:${orderId}`, (c) =>
    c.fs.query(c.orderEvents(orderId), c.fs.orderBy('at', 'desc'), c.fs.limit(100)),
  )

/** Emails sent for an order (confirmation, reminder, delivery summary, staff change request). Office only. */
export const useOrderMessages = (orderId: string, enabled: boolean) =>
  useLiveQuery<Row<Message>>(enabled ? `orderMessages:${orderId}` : null, (c) =>
    c.fs.query(c.messages(), c.fs.where('orderId', '==', orderId), c.fs.limit(50)),
  )

/** A customer's asset ledger (newest first is sorted on the device; no composite index). */
export const useCustomerMovements = (customerId: string) =>
  useLiveQuery<Row<AssetMovement>>(`movements:${customerId}`, (c) =>
    c.fs.query(c.assetMovements(), c.fs.where('customerId', '==', customerId), c.fs.limit(2000)),
  )

/** Case-insensitive "contains" across the given fields. */
export function matches(query: string, ...fields: (string | null | undefined)[]): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return fields.some((f) => f?.toLowerCase().includes(q))
}

export const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name)
