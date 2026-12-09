import { Link, useParams, useSearchParams } from 'react-router'
import { centsToInput } from '../../lib/format'
import { EmptyState, ErrorState, LoadingState } from '../../components/states/states'
import { useOrder } from '../../lib/data'
import { BackIcon } from '../../shell/icons'
import { PageHeader } from '../../shell/PageHeader'
import { OrderForm } from './OrderForm'
import { newLine, type LineDraft } from './orderDraft'

export function OrderNewRoute() {
  const [params] = useSearchParams()
  return (
    <>
      <Link to="/orders" className="back-link">
        <BackIcon /> Orders
      </Link>
      <PageHeader title="New order" />
      <OrderForm
        initial={{
          orderId: null,
          customerId: params.get('customerId') ?? '',
          locationId: '',
          requestedDate: '',
          fulfilledBy: 'ogs',
          lines: [newLine()],
        }}
      />
    </>
  )
}

export function OrderEditRoute() {
  const { orderId = '' } = useParams()
  const order = useOrder(orderId)
  const back = (
    <Link to={`/orders/${orderId}`} className="back-link">
      <BackIcon /> Order
    </Link>
  )
  if (order.status === 'loading') return <LoadingState label="Loading order" />
  if (order.status === 'error')
    return (
      <>
        {back}
        <ErrorState title="Could not load order" error={order.error} onRetry={order.retry} />
      </>
    )
  const o = order.data
  if (!o)
    return (
      <>
        {back}
        <EmptyState title="Order not found" />
      </>
    )
  if (o.status !== 'draft')
    return (
      <>
        {back}
        <EmptyState title="This order is no longer a draft">
          <p>Only drafts can be edited here.</p>
        </EmptyState>
      </>
    )

  const lines: LineDraft[] = (o.lines ?? [])
    .filter((l) => !l.isDeliveryFee && l.productId)
    .map((l) => ({
      ...newLine(),
      productId: l.productId ?? '',
      qty: String(l.qty),
      overrideOn: l.priceSource === 'override',
      overridePrice: l.priceSource === 'override' ? centsToInput(l.unitPriceCents) : '',
      overrideReason: l.overrideReason ?? '',
    }))

  return (
    <>
      {back}
      <PageHeader title="Edit draft" subtitle={o.customerSnapshot?.name ?? undefined} />
      <OrderForm
        initial={{
          orderId: o.id,
          customerId: o.customerId,
          locationId: o.locationId,
          requestedDate: o.requestedDate ?? '',
          fulfilledBy: o.fulfilledBy ?? 'ogs',
          lines,
        }}
      />
    </>
  )
}
