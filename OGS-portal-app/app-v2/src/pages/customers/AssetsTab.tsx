/**
 * Customer assets: what the customer holds now, per asset type (and per
 * location when there is more than one), and every ledger movement behind it.
 * Balances are summed from the ledger itself, the source of truth for rent.
 * Admins add opening balances here (recordAssetMovement, reason opening_balance).
 */
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { balancesFromMovements, todayBusinessDate, type AssetMovementReason } from '@ogs/shared'
import { useSignedInUser } from '../../auth/authContext'
import { SheetForm } from '../../components/ui/Sheet'
import { SelectField, TextAreaField, TextField } from '../../components/ui/fields'
import { ErrorState, LoadingState } from '../../components/states/states'
import { useAction } from '../../lib/actions'
import { byName, useAssetTypes, useCustomerMovements, useLocations } from '../../lib/data'
import { formatBusinessDate } from '../../lib/format'
import { recordAssetMovement } from '../../lib/functions'
import { useIsDesktop } from '../../lib/useMediaQuery'
import { PlusIcon } from '../../shell/icons'

const REASON_LABELS: Record<AssetMovementReason, string> = {
  delivery: 'Dropped off',
  return: 'Picked up',
  adjustment: 'Adjustment',
  opening_balance: 'Opening balance',
}

export function AssetsTab({ customerId }: { customerId: string }) {
  const { role } = useSignedInUser()
  const movements = useCustomerMovements(customerId)
  const types = useAssetTypes()
  const locations = useLocations(customerId)
  const isDesktop = useIsDesktop()
  const [adding, setAdding] = useState(false)

  const typeName = useMemo(() => {
    const m = new Map(types.status === 'ready' ? types.data.map((t) => [t.id, t.name]) : [])
    return (id: string) => m.get(id) ?? id
  }, [types])
  const locationLabel = useMemo(() => {
    const m = new Map(locations.status === 'ready' ? locations.data.map((l) => [l.id, l.label]) : [])
    return (id: string) => m.get(id) ?? 'Unknown location'
  }, [locations])

  const ledger = useMemo(
    () =>
      movements.status === 'ready'
        ? [...movements.data].sort((a, b) => b.businessDate.localeCompare(a.businessDate) || b.id.localeCompare(a.id))
        : [],
    [movements],
  )
  const perLocation = useMemo(() => balancesFromMovements(ledger), [ledger])
  const totals = useMemo(() => {
    const t = new Map<string, number>()
    for (const r of perLocation) t.set(r.assetTypeId, (t.get(r.assetTypeId) ?? 0) + r.qty)
    return [...t].map(([assetTypeId, qty]) => ({ assetTypeId, qty })).sort((a, b) => typeName(a.assetTypeId).localeCompare(typeName(b.assetTypeId)))
  }, [perLocation, typeName])
  const multiLocation = new Set(perLocation.map((r) => r.locationId)).size > 1

  if (movements.status === 'loading') return <LoadingState label="Loading assets" />
  if (movements.status === 'error') return <ErrorState title="Could not load assets" error={movements.error} onRetry={movements.retry} />

  return (
    <section className="stack" aria-label="Assets">
      <div className="row row--between">
        <h2 className="section-title">Current balance</h2>
        {role === 'admin' ? (
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => setAdding(true)}>
            <PlusIcon width={18} height={18} /> Opening balance
          </button>
        ) : null}
      </div>
      {totals.length === 0 ? (
        <p className="inline-empty">This customer holds no cylinders, cages or dollies.</p>
      ) : (
        <div className="balance-grid">
          {totals.map((t) => (
            <div key={t.assetTypeId} className="balance">
              <span className={`balance__qty${t.qty < 0 ? ' qty-neg' : ''}`}>{t.qty}</span>
              <span className="balance__name">{typeName(t.assetTypeId)}</span>
              {multiLocation ? (
                <span className="balance__meta">
                  {perLocation
                    .filter((r) => r.assetTypeId === t.assetTypeId)
                    .map((r) => `${locationLabel(r.locationId)}: ${r.qty}`)
                    .join(' · ')}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      )}
      {totals.some((t) => t.qty < 0) ? (
        <p className="notice">A negative balance means more were picked up than the ledger shows were delivered. Add an opening balance or review the deliveries.</p>
      ) : null}

      <h2 className="section-title">Movement history</h2>
      {ledger.length === 0 ? (
        <p className="inline-empty">No movements yet.</p>
      ) : isDesktop ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Asset type</th>
                <th scope="col">Location</th>
                <th scope="col">Type</th>
                <th scope="col" className="num">
                  Qty
                </th>
                <th scope="col">Order / note</th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((m) => (
                <tr key={m.id}>
                  <td className="nowrap">{formatBusinessDate(m.businessDate)}</td>
                  <td>{typeName(m.assetTypeId)}</td>
                  <td>{locationLabel(m.locationId)}</td>
                  <td>{REASON_LABELS[m.reason] ?? m.reason}</td>
                  <td className={`num ${m.qty < 0 ? 'qty-neg' : 'qty-pos'}`}>{m.qty > 0 ? `+${m.qty}` : m.qty}</td>
                  <td>
                    {m.orderId ? <Link to={`/orders/${m.orderId}`}>Order</Link> : null}
                    {m.orderId && m.note ? ' · ' : null}
                    {m.note ? <span className="small">{m.note}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="card-list">
          {ledger.map((m) => (
            <li key={m.id} className="list-card" style={{ cursor: 'default' }}>
              <div className="list-card__main">
                <span className="list-card__title">{typeName(m.assetTypeId)}</span>
                <span className="list-card__meta">
                  {formatBusinessDate(m.businessDate)} · {REASON_LABELS[m.reason] ?? m.reason}
                  {multiLocation ? ` · ${locationLabel(m.locationId)}` : ''}
                </span>
                {m.note ? <span className="list-card__meta">{m.note}</span> : null}
                {m.orderId ? (
                  <Link to={`/orders/${m.orderId}`} className="small">
                    View order
                  </Link>
                ) : null}
              </div>
              <div className="list-card__side">
                <span className={m.qty < 0 ? 'qty-neg' : 'qty-pos'}>{m.qty > 0 ? `+${m.qty}` : m.qty}</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {adding ? <OpeningBalanceForm customerId={customerId} onClose={() => setAdding(false)} /> : null}
    </section>
  )
}

function OpeningBalanceForm({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const action = useAction(recordAssetMovement)
  const locations = useLocations(customerId)
  const types = useAssetTypes()
  const activeLocations = locations.status === 'ready' ? locations.data.filter((l) => l.active).sort((a, b) => a.label.localeCompare(b.label)) : []
  const activeTypes = types.status === 'ready' ? types.data.filter((t) => t.active).sort(byName) : []
  const [locationId, setLocationId] = useState('')
  const [assetTypeId, setAssetTypeId] = useState('')
  const [qty, setQty] = useState('')
  const [businessDate, setDate] = useState(todayBusinessDate())
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const loc = locationId || (activeLocations.length === 1 ? (activeLocations[0]?.id ?? '') : '')
  const err = (k: string) => errors[k] ?? action.error?.fields[k]

  const submit = async () => {
    const n = Number(qty)
    const e: Record<string, string> = {}
    if (!loc) e.locationId = 'Choose a location.'
    if (!assetTypeId) e.assetTypeId = 'Choose an asset type.'
    if (!/^\d+$/.test(qty.trim()) || n < 1 || n > 10_000) e.qty = 'Enter a whole number from 1 to 10,000.'
    if (!businessDate) e.businessDate = 'Choose a date.'
    setErrors(e)
    if (Object.keys(e).length) return
    const res = await action.run({ customerId, locationId: loc, assetTypeId, qty: n, businessDate, reason: 'opening_balance', note: note.trim() || null })
    if (res) onClose()
  }

  return (
    <SheetForm title="Add opening balance" submitLabel="Add to ledger" onClose={onClose} onSubmit={() => void submit()} pending={action.pending} error={action.error}>
      <p className="small muted">What the customer already holds before the app started tracking it. Rent counts from this date.</p>
      <SelectField label="Location" value={loc} onChange={(e) => setLocationId(e.target.value)} error={err('locationId')}>
        <option value="">Choose…</option>
        {activeLocations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </SelectField>
      <SelectField label="Asset type" value={assetTypeId} onChange={(e) => setAssetTypeId(e.target.value)} error={err('assetTypeId')}>
        <option value="">Choose…</option>
        {activeTypes.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </SelectField>
      <div className="form-grid form-grid--2">
        <TextField label="Quantity held" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} error={err('qty')} />
        <TextField label="As of" type="date" max={todayBusinessDate()} value={businessDate} onChange={(e) => setDate(e.target.value)} error={err('businessDate')} />
      </div>
      <TextAreaField label="Note" optional value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="Count from the Dec 2026 audit" />
    </SheetForm>
  )
}
