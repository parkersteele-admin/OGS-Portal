/** Small shared display pieces: badges, chips, tabs, search, money. */
import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import { formatCents, type CustomerStatus, type OrderStatus } from '@ogs/shared'
import { CUSTOMER_STATUS_LABELS, ORDER_STATUS_LABELS } from '../../lib/format'
import { SearchIcon } from '../../shell/icons'

type Tone = 'accent' | 'dark' | 'outline' | 'muted' | 'danger'

export function Badge({ tone, children, wrap }: { tone: Tone; children: ReactNode; wrap?: boolean }) {
  return <span className={`badge badge--${tone}${wrap ? ' badge--wrap' : ''}`}>{children}</span>
}

const ORDER_TONE: Record<OrderStatus, Tone> = {
  draft: 'muted',
  new: 'accent',
  needs_scheduling: 'accent',
  awaiting_confirmation: 'outline',
  scheduled: 'dark',
  delivered_needs_review: 'accent',
  ready_to_bill: 'dark',
  billed: 'outline',
  cancelled: 'muted',
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={ORDER_TONE[status]}>{ORDER_STATUS_LABELS[status]}</Badge>
}

const CUSTOMER_TONE: Record<CustomerStatus, Tone> = {
  prospect: 'outline',
  onboarding: 'accent',
  active: 'dark',
  on_hold: 'danger',
  inactive: 'muted',
}

export function CustomerStatusBadge({ status }: { status: CustomerStatus }) {
  return <Badge tone={CUSTOMER_TONE[status]}>{CUSTOMER_STATUS_LABELS[status]}</Badge>
}

export function Money({ cents, strong }: { cents: number; strong?: boolean }) {
  return <span className={`money${strong ? ' money--strong' : ''}`}>{formatCents(cents)}</span>
}

export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="search">
      <SearchIcon className="search__icon" />
      <input
        type="search"
        className="field__input search__input"
        placeholder={label}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        enterKeyHint="search"
      />
    </div>
  )
}

/** Filter chips: one selected. The row scrolls sideways inside itself on narrow screens; the page never does. */
export function Chips<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly { value: T; label: string; count?: number }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="chips" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={`chip${o.value === value ? ' is-selected' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count !== undefined ? <span className="chip__count">{o.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

/** Route-backed tabs (each tab is a link, so Back works and tabs are shareable). */
export function TabLinks({ label, tabs }: { label: string; tabs: readonly { to: string; label: string; end?: boolean }[] }) {
  return (
    <nav className="tabs" aria-label={label}>
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end ?? false} className="tab">
          {t.label}
        </NavLink>
      ))}
    </nav>
  )
}
