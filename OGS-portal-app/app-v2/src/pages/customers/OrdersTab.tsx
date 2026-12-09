import { Link } from 'react-router'
import { ErrorState, LoadingState } from '../../components/states/states'
import { useCustomerOrders } from '../../lib/data'
import { OrderCards } from '../orders/OrderCards'
import { sortOrdersNewestFirst } from '../orders/queue'

export function OrdersTab({ customerId }: { customerId: string }) {
  const orders = useCustomerOrders(customerId)
  let body
  if (orders.status === 'loading') body = <LoadingState label="Loading orders" />
  else if (orders.status === 'error') body = <ErrorState title="Could not load orders" error={orders.error} onRetry={orders.retry} />
  else if (orders.data.length === 0) body = <p className="inline-empty">No orders for this customer yet.</p>
  else body = <OrderCards orders={sortOrdersNewestFirst(orders.data)} showCustomer={false} />

  return (
    <section className="stack" aria-label="Orders">
      <div className="row row--between">
        <h2 className="section-title">Orders</h2>
        <Link to={`/orders/new?customerId=${encodeURIComponent(customerId)}`} className="btn btn--secondary btn--sm">
          New order
        </Link>
      </div>
      {body}
    </section>
  )
}
