import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { documentId, getDocs, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore'
import { ArrowRight, CalendarDays, CirclePlus, ClipboardList, PackageCheck, Search, Truck } from 'lucide-react'
import { db } from '../../../lib/firebase'
import { customersCol, ordersCol, productsCol } from '../../../lib/firestore'
import type { Customer } from '../../../types/customer'
import type { Product } from '../../../types/product'
import type { Order, OrderStatus } from '../../../types/order'
import './OrdersWorkspacePage.css'

type Queue = 'active' | 'deliveries' | 'billing' | 'complete'

const QUEUES: Array<{ id: Queue; label: string }> = [
  { id: 'active', label: 'Active orders' },
  { id: 'deliveries', label: 'Deliveries' },
  { id: 'billing', label: 'Ready to bill' },
  { id: 'complete', label: 'Complete' },
]

const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'New', scheduled: 'Scheduled', assigned: 'Assigned', 'in-transit': 'On the way', in_transit: 'On the way',
  delivered: 'Delivered', ready_to_invoice: 'Ready to bill', invoice_sent_pending: 'Ready to bill', invoice_sent: 'Invoiced',
  paid: 'Paid', cancelled: 'Cancelled', archived: 'Archived',
}

function inQueue(order: Order, queue: Queue): boolean {
  if (queue === 'active') return ['pending', 'scheduled', 'assigned', 'in-transit', 'in_transit'].includes(order.status)
  if (queue === 'deliveries') return ['scheduled', 'assigned', 'in-transit', 'in_transit'].includes(order.status)
  if (queue === 'billing') return ['delivered', 'ready_to_invoice', 'invoice_sent_pending'].includes(order.status)
  return ['invoice_sent', 'paid'].includes(order.status)
}

function dateLabel(order: Order): string {
  const stamp = order.scheduledAt ?? order.requestedDeliveryDate ?? order.requestedAt
  if (!stamp || typeof stamp.toDate !== 'function') return 'Date not set'
  const date = stamp.toDate().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  const prefix = order.scheduledAt ? 'Scheduled' : order.requestedDeliveryDate ? 'Requested' : ''
  return prefix ? `${prefix} · ${date}` : date
}

export default function OrdersWorkspacePage() {
  const location = useLocation()
  const navigate = useNavigate()
  const isAdmin = location.pathname.startsWith('/admin/')
  const base = isAdmin ? '/admin/ops/orders' : '/ops/orders'
  const [orders, setOrders] = useState<Order[]>([])
  const [customers, setCustomers] = useState<Record<string, Customer>>({})
  const [products, setProducts] = useState<Record<string, Product>>({})
  const [queue, setQueue] = useState<Queue>('active')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (['new', 'customerId', 'orderId', 'convertQuoteId'].some((key) => params.has(key))) {
      navigate(`${base}/manage${location.search}`, { replace: true, state: location.state })
    }
  }, [base, location.search, location.state, navigate])

  useEffect(() => onSnapshot(query(ordersCol, orderBy('requestedAt', 'desc'), limit(500)), (snap) => {
    setOrders(snap.docs.map((doc) => ({ ...doc.data(), id: doc.id }) as Order))
    setLoading(false)
  }, () => setLoading(false)), [])

  const orderCustomerIds = useMemo(() => [...new Set(orders.map((order) => order.customerId))].sort().join(','), [orders])

  useEffect(() => {
    const ids = orderCustomerIds ? orderCustomerIds.split(',') : []
    let current = true
    if (ids.length === 0) {
      setCustomers({})
      return
    }
    const loadCustomers = async () => {
      const next: Record<string, Customer> = {}
      const batches = Array.from({ length: Math.ceil(ids.length / 30) }, (_, index) => ids.slice(index * 30, index * 30 + 30))
      const snapshots = await Promise.all(batches.map((batch) => getDocs(query(customersCol, where(documentId(), 'in', batch)))))
      snapshots.forEach((snap) => {
        snap.docs.forEach((doc) => { next[doc.id] = { ...doc.data(), id: doc.id } as Customer })
      })
      if (current) setCustomers(next)
    }
    void loadCustomers().catch(() => { if (current) setCustomers({}) })
    return () => { current = false }
  }, [orderCustomerIds])

  const orderProductIds = useMemo(() => [...new Set(orders.map((order) => order.productId))].sort().join(','), [orders])

  useEffect(() => {
    const ids = orderProductIds ? orderProductIds.split(',') : []
    let current = true
    if (ids.length === 0) {
      setProducts({})
      return
    }
    const loadProducts = async () => {
      const next: Record<string, Product> = {}
      const batches = Array.from({ length: Math.ceil(ids.length / 30) }, (_, index) => ids.slice(index * 30, index * 30 + 30))
      const snapshots = await Promise.all(batches.map((batch) => getDocs(query(productsCol, where(documentId(), 'in', batch)))))
      snapshots.forEach((snap) => {
        snap.docs.forEach((doc) => { next[doc.id] = { ...doc.data(), id: doc.id } as Product })
      })
      if (current) setProducts(next)
    }
    void loadProducts().catch(() => { if (current) setProducts({}) })
    return () => { current = false }
  }, [orderProductIds])

  const visibleOrders = useMemo(() => {
    const term = search.trim().toLowerCase()
    return orders.filter((order) => {
      if (!inQueue(order, queue)) return false
      if (!term) return true
      const customer = customers[order.customerId]
      return [customer?.name, order.locationName, products[order.productId]?.name, order.id]
        .some((value) => value?.toLowerCase().includes(term))
    })
  }, [orders, customers, products, queue, search])

  const queueCounts = useMemo(() => Object.fromEntries(
    QUEUES.map(({ id }) => [id, orders.filter((order) => inQueue(order, id)).length]),
  ) as Record<Queue, number>, [orders])

  return (
    <div className="orders-workspace">
      <header className="orders-workspace__header">
        <div>
          <p className="orders-workspace__eyebrow">Operations</p>
          <h1>Orders</h1>
          <p className="orders-workspace__intro">One place to move each order from request to delivery.</p>
        </div>
        <Link className="orders-workspace__new" to={`${base}/manage?new=1`} aria-label="Create new order"><CirclePlus size={18} /> <span>New order</span></Link>
      </header>

      <section className="orders-workspace__summary" aria-label="Order overview">
        <div><span className="orders-workspace__summary-icon"><ClipboardList size={18} /></span><strong>{queueCounts.active}</strong><span>Active orders</span></div>
        <div><span className="orders-workspace__summary-icon"><Truck size={18} /></span><strong>{queueCounts.deliveries}</strong><span>On the delivery schedule</span></div>
        <div><span className="orders-workspace__summary-icon"><PackageCheck size={18} /></span><strong>{queueCounts.billing}</strong><span>Ready for invoice batch</span></div>
      </section>

      <section className="orders-workspace__panel">
        <div className="orders-workspace__toolbar">
          <div className="orders-workspace__queues" role="tablist" aria-label="Order queues">
            {QUEUES.map(({ id, label }) => (
              <button key={id} type="button" role="tab" aria-selected={queue === id} className={queue === id ? 'is-active' : ''} onClick={() => setQueue(id)}>
                {label}<span>{queueCounts[id]}</span>
              </button>
            ))}
          </div>
          <label className="orders-workspace__search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a customer or location" aria-label="Find a customer or location" /></label>
        </div>

        {loading ? <div className="orders-workspace__empty">Loading orders…</div> : visibleOrders.length === 0 ? (
          <div className="orders-workspace__empty"><ClipboardList size={28} /><strong>No orders in this queue</strong><span>New and upcoming work will show here.</span></div>
        ) : (
          <div className="orders-workspace__list">
            {visibleOrders.map((order) => (
              <Link key={order.id} className="order-workspace-card" to={`${base}/manage?orderId=${encodeURIComponent(order.id)}`}>
                <span className={`order-workspace-card__status order-workspace-card__status--${order.status.replace(/[^a-z]+/g, '-')}`}>{STATUS_LABEL[order.status]}</span>
                <span className="order-workspace-card__main">
                  <strong>{customers[order.customerId]?.name ?? 'Customer'}</strong>
                  <span>
                    {order.locationName || 'Delivery location to confirm'}
                    {' · '}{products[order.productId]?.name ?? 'Product'}
                    {' · '}{order.quantity} {products[order.productId]?.unit ?? 'gal'}
                  </span>
                </span>
                <span className="order-workspace-card__date"><CalendarDays size={16} />{dateLabel(order)}</span>
                <span className="order-workspace-card__amount">{typeof order.total === 'number' ? order.total.toLocaleString('en-US', { style: 'currency', currency: 'USD' }) : '—'}</span>
                <ArrowRight className="order-workspace-card__arrow" size={18} />
              </Link>
            ))}
          </div>
        )}
        <Link className="orders-workspace__all" to={`${base}/manage`}>Browse all orders and tools <ArrowRight size={16} /></Link>
      </section>
    </div>
  )
}
