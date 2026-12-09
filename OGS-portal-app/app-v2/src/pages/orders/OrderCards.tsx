import { Link, useNavigate } from 'react-router'
import type { Order, WithId } from '@ogs/shared'
import { Badge, Money, OrderStatusBadge } from '../../components/ui/bits'
import { formatBusinessDate } from '../../lib/format'
import { useIsDesktop } from '../../lib/useMediaQuery'
import { ChevronRightIcon } from '../../shell/icons'

const title = (o: Order) => o.number ?? 'Draft'

/** Orders as cards on phone, a table on desktop. Totals are the server-computed values stored on the order. */
export function OrderCards({ orders, showCustomer = true }: { orders: readonly WithId<Order>[]; showCustomer?: boolean }) {
  const isDesktop = useIsDesktop()
  const navigate = useNavigate()
  const to = (o: WithId<Order>) => `/orders/${o.id}`

  if (isDesktop)
    return (
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Order</th>
              {showCustomer ? <th scope="col">Customer</th> : null}
              <th scope="col">Location</th>
              <th scope="col">Requested</th>
              <th scope="col">Status</th>
              <th scope="col" className="num">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="is-link" onClick={() => navigate(to(o))}>
                <td className="nowrap">
                  <Link to={to(o)} onClick={(e) => e.stopPropagation()}>
                    {title(o)}
                  </Link>
                </td>
                {showCustomer ? <td>{o.customerSnapshot?.name ?? 'Unknown'}</td> : null}
                <td>{o.customerSnapshot?.locationLabel ?? ''}</td>
                <td className="nowrap">{o.requestedDate ? formatBusinessDate(o.requestedDate) : 'Not set'}</td>
                <td>
                  <span className="row" style={{ gap: 'var(--space-1)' }}>
                    <OrderStatusBadge status={o.status} />
                    {o.exception?.active ? <Badge tone="danger">Exception</Badge> : null}
                  </span>
                </td>
                <td className="num">
                  <Money cents={o.totals?.totalCents ?? 0} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )

  return (
    <ul className="card-list">
      {orders.map((o) => (
        <li key={o.id}>
          <Link to={to(o)} className="list-card">
            <div className="list-card__main">
              <span className="list-card__title">
                {title(o)}
                {showCustomer ? ` · ${o.customerSnapshot?.name ?? 'Unknown'}` : ''}
              </span>
              <span className="list-card__meta">
                {o.customerSnapshot?.locationLabel ?? ''} · {o.requestedDate ? formatBusinessDate(o.requestedDate) : 'No date'}
              </span>
              <span className="row" style={{ gap: 'var(--space-1)', marginTop: 4 }}>
                <OrderStatusBadge status={o.status} />
                {o.exception?.active ? <Badge tone="danger">Exception</Badge> : null}
              </span>
            </div>
            <div className="list-card__side">
              <Money cents={o.totals?.totalCents ?? 0} strong />
            </div>
            <ChevronRightIcon className="list-card__chevron" />
          </Link>
        </li>
      ))}
    </ul>
  )
}
