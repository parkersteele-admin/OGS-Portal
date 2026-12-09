import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { CUSTOMER_STATUSES, formatCents, type Customer, type CustomerStatus } from '@ogs/shared'
import { Chips, CustomerStatusBadge, SearchBox } from '../../components/ui/bits'
import { EmptyState, ErrorState, LoadingState } from '../../components/states/states'
import { byName, matches, useCustomers, type Row } from '../../lib/data'
import { CUSTOMER_STATUS_LABELS } from '../../lib/format'
import { useIsDesktop } from '../../lib/useMediaQuery'
import { useAppUsers, userLabel } from '../../lib/users'
import { ChevronRightIcon, CustomersIcon, PlusIcon } from '../../shell/icons'
import { PageHeader } from '../../shell/PageHeader'
import { CustomerForm } from './CustomerForm'

type Filter = 'all' | CustomerStatus

function feeText(c: Customer): string {
  return c.deliveryFee?.enabled ? `Fee ${formatCents(c.deliveryFee.amountCents)}` : 'No delivery fee'
}

export default function CustomerList() {
  const customers = useCustomers()
  const { byUid } = useAppUsers()
  const isDesktop = useIsDesktop()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [creating, setCreating] = useState(false)

  const all = useMemo(() => (customers.status === 'ready' ? [...customers.data].sort(byName) : []), [customers])
  const visible = all.filter((c) => (filter === 'all' || c.status === filter) && matches(query, c.name))
  const chipOptions = [
    { value: 'all' as const, label: 'All', count: all.length },
    ...CUSTOMER_STATUSES.map((s) => ({ value: s, label: CUSTOMER_STATUS_LABELS[s], count: all.filter((c) => c.status === s).length })),
  ]

  const owner = (c: Row<Customer>) => (c.accountOwnerUid ? userLabel(byUid.get(c.accountOwnerUid), c.accountOwnerUid) : 'No owner')

  let body
  if (customers.status === 'loading') body = <LoadingState label="Loading customers" />
  else if (customers.status === 'error')
    body = <ErrorState title="Could not load customers" error={customers.error} onRetry={customers.retry} />
  else if (all.length === 0)
    body = (
      <EmptyState icon={CustomersIcon} title="No customers yet" actions={[{ label: 'Add customer', onClick: () => setCreating(true) }]}>
        <p>Add your first customer to start taking orders.</p>
      </EmptyState>
    )
  else if (visible.length === 0)
    body = (
      <EmptyState title="No matching customers" actions={[{ label: 'Clear filters', variant: 'secondary', onClick: () => (setQuery(''), setFilter('all')) }]}>
        <p>Try a different name or status.</p>
      </EmptyState>
    )
  else if (isDesktop)
    body = (
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Status</th>
              <th scope="col">Account owner</th>
              <th scope="col">Delivery fee</th>
              <th scope="col">Terms</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((c) => (
              <tr key={c.id} className="is-link" onClick={() => navigate(c.id)}>
                <td>
                  <Link to={c.id} onClick={(e) => e.stopPropagation()}>
                    {c.name}
                  </Link>
                </td>
                <td>
                  <CustomerStatusBadge status={c.status} />
                </td>
                <td>{owner(c)}</td>
                <td className="money">{c.deliveryFee?.enabled ? formatCents(c.deliveryFee.amountCents) : 'None'}</td>
                <td>{c.termsLabel ?? 'Not set'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  else
    body = (
      <ul className="card-list">
        {visible.map((c) => (
          <li key={c.id}>
            <Link to={c.id} className="list-card">
              <div className="list-card__main">
                <span className="list-card__title">{c.name}</span>
                <span className="list-card__meta">
                  {owner(c)} · {feeText(c)}
                </span>
              </div>
              <div className="list-card__side">
                <CustomerStatusBadge status={c.status} />
              </div>
              <ChevronRightIcon className="list-card__chevron" />
            </Link>
          </li>
        ))}
      </ul>
    )

  return (
    <>
      <PageHeader
        title="Customers"
        actions={
          <button type="button" className="btn btn--primary" onClick={() => setCreating(true)}>
            <PlusIcon width={20} height={20} /> Add customer
          </button>
        }
      />
      {all.length > 0 ? (
        <div className="stack" style={{ marginBottom: 'var(--space-4)' }}>
          <SearchBox value={query} onChange={setQuery} label="Search customers by name" />
          <Chips label="Filter by status" value={filter} options={chipOptions} onChange={setFilter} />
        </div>
      ) : null}
      {customers.status === 'ready' && all.length > 0 && visible.length > 0 ? (
        <p className="count-line" aria-live="polite">
          {visible.length} of {all.length} customers
        </p>
      ) : null}
      {body}
      {creating ? (
        <CustomerForm
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false)
            navigate(id)
          }}
        />
      ) : null}
    </>
  )
}
