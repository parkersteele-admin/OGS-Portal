/**
 * Review a delivery (workflow step 5, admin/staff). Correct delivered
 * quantities and asset counts with a required reason (the server keeps the
 * originals in the event and appends ledger adjustments), then mark the
 * order Ready to bill.
 */
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Order } from '@ogs/shared'
import { Badge } from '../../components/ui/bits'
import { CountStepper } from '../../components/ui/CountStepper'
import { SheetForm } from '../../components/ui/Sheet'
import { FormError, SelectField, TextAreaField } from '../../components/ui/fields'
import { EmptyState, ErrorState, LoadingState } from '../../components/states/states'
import { useAction } from '../../lib/actions'
import { byName, useAssetTypes, useOrder, type Row } from '../../lib/data'
import { markReadyToBill, reviewDelivery } from '../../lib/functions'
import { BackIcon } from '../../shell/icons'
import { DeliverySummary } from './DeliverySummary'

export default function ReviewDelivery() {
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
  if (!order.data)
    return (
      <>
        {back}
        <EmptyState title="Order not found" />
      </>
    )
  if (order.data.status !== 'delivered_needs_review')
    return (
      <>
        {back}
        <EmptyState title="Nothing to review">
          <p>Only delivered orders waiting for review can be checked here.</p>
        </EmptyState>
      </>
    )
  // Keyed by the stored values, so the form resets after a saved correction.
  return <ReviewForm key={JSON.stringify([order.data.lines, order.data.assetMoves])} order={order.data} back={back} />
}

type Counts = Record<string, { delivered: number; returned: number }>

function ReviewForm({ order, back }: { order: Row<Order>; back: React.ReactNode }) {
  const navigate = useNavigate()
  const save = useAction(reviewDelivery)
  const assetTypes = useAssetTypes()
  const [readyOpen, setReadyOpen] = useState(false)

  const productLines = useMemo(() => order.lines.map((l, index) => ({ l, index })).filter(({ l }) => !l.isDeliveryFee), [order.lines])
  const originalQty = useMemo(() => Object.fromEntries(productLines.map(({ l, index }) => [index, l.deliveredQty ?? 0])), [productLines])
  const originalCounts = useMemo<Counts>(
    () => Object.fromEntries((order.assetMoves ?? []).map((m) => [m.assetTypeId, { delivered: m.delivered, returned: m.returned }])),
    [order.assetMoves],
  )
  const [qty, setQty] = useState<Record<number, number>>(originalQty)
  const [counts, setCounts] = useState<Counts>(originalCounts)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)

  const changedLines = productLines.filter(({ index }) => (qty[index] ?? 0) !== originalQty[index])
  const changedAssets = Object.entries(counts).filter(([id, c]) => {
    const o = originalCounts[id] ?? { delivered: 0, returned: 0 }
    return o.delivered !== c.delivered || o.returned !== c.returned
  })
  const dirty = changedLines.length > 0 || changedAssets.length > 0

  const types = assetTypes.status === 'ready' ? [...assetTypes.data].sort(byName) : []
  const name = (id: string) => types.find((t) => t.id === id)?.name ?? id
  const shown = Object.keys(counts)
  const addable = types.filter((t) => t.active && !shown.includes(t.id))
  const setCount = (id: string, key: 'delivered' | 'returned', v: number) => setCounts((c) => ({ ...c, [id]: { delivered: 0, returned: 0, ...c[id], [key]: v } }))

  const submit = async () => {
    if (!reason.trim()) {
      setReasonError('Give a reason for the correction.')
      return
    }
    setReasonError(null)
    await save.run({
      orderId: order.id,
      reason: reason.trim(),
      lines: changedLines.map(({ index }) => ({ index, deliveredQty: qty[index] ?? 0 })),
      assets: changedAssets.map(([assetTypeId, c]) => ({ assetTypeId, ...c })),
    })
  }

  return (
    <>
      {back}
      <header className="page-header">
        <div className="grow">
          <h1 className="page-header__title">Review delivery</h1>
          <p className="page-header__subtitle">
            {order.number} · {order.customerSnapshot?.name}
          </p>
          {order.exception?.active ? (
            <div className="row" style={{ marginTop: 'var(--space-2)' }}>
              <Badge tone="danger" wrap>Exception: {order.exception.reason}</Badge>
            </div>
          ) : null}
        </div>
      </header>

      <div className="stack">
        <DeliverySummary order={order} office />

        <section className="card" aria-labelledby="rv-lines">
          <h2 id="rv-lines" className="card__title">
            Delivered quantities
          </h2>
          {productLines.map(({ l, index }) => (
            <div key={index} className="count-row">
              <div className="count-row__label">
                <span className="count-row__name">{l.description}</span>
                <span className="count-row__meta">
                  Ordered {l.qty} · recorded {originalQty[index]}
                </span>
              </div>
              <CountStepper
                label={`${l.description} delivered`}
                value={qty[index] ?? 0}
                onChange={(v) => setQty((q) => ({ ...q, [index]: v }))}
                changed={(qty[index] ?? 0) !== originalQty[index]}
              />
            </div>
          ))}
          {save.error?.fields && Object.keys(save.error.fields).some((k) => k.startsWith('lines')) ? <p className="field__error">Check the quantities.</p> : null}
        </section>

        <section className="card" aria-labelledby="rv-assets">
          <h2 id="rv-assets" className="card__title">
            Cylinders, cages and dollies
          </h2>
          {shown.length === 0 ? <p className="small muted">None recorded.</p> : null}
          {shown.map((id) => {
            const c = counts[id] ?? { delivered: 0, returned: 0 }
            const o = originalCounts[id] ?? { delivered: 0, returned: 0 }
            return (
              <div key={id} className="count-row">
                <div className="count-row__label">
                  <span className="count-row__name">{name(id)}</span>
                  <span className="count-row__meta">
                    Recorded: {o.delivered} dropped off, {o.returned} picked up
                  </span>
                </div>
                <div className="count-row__controls">
                  <div className="count-field">
                    <span className="count-field__label">Dropped off</span>
                    <CountStepper label={`${name(id)} dropped off`} value={c.delivered} onChange={(v) => setCount(id, 'delivered', v)} changed={c.delivered !== o.delivered} />
                  </div>
                  <div className="count-field">
                    <span className="count-field__label">Picked up</span>
                    <CountStepper label={`${name(id)} picked up`} value={c.returned} onChange={(v) => setCount(id, 'returned', v)} changed={c.returned !== o.returned} />
                  </div>
                </div>
              </div>
            )
          })}
          {addable.length > 0 ? (
            <div style={{ marginTop: 'var(--space-3)' }}>
              <SelectField label="Add an asset type" optional value="" onChange={(e) => e.target.value && setCount(e.target.value, 'delivered', 0)}>
                <option value="">Choose…</option>
                {addable.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </SelectField>
            </div>
          ) : null}
        </section>

        {dirty ? (
          <section className="card stack" aria-labelledby="rv-reason">
            <h2 id="rv-reason" className="card__title" style={{ marginBottom: 0 }}>
              Reason for the correction
            </h2>
            <FormError error={save.error} />
            <TextAreaField
              label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={1000}
              placeholder="BOL shows 3 empties picked up, not 2"
              hint="Kept with the original values in the order's timeline."
              error={reasonError ?? save.error?.fields.reason}
            />
            <p className="small muted">Asset changes are added to the ledger as adjustments dated on the delivery date. The original entries are kept.</p>
          </section>
        ) : null}
      </div>

      <div className="action-bar">
        {dirty ? (
          <>
            <button type="button" className="btn btn--secondary" onClick={() => { setQty(originalQty); setCounts(originalCounts); setReason('') }} disabled={save.pending}>
              Discard changes
            </button>
            <button type="button" className="btn btn--primary" onClick={() => void submit()} disabled={save.pending}>
              {save.pending ? 'Saving' : 'Save corrections'}
            </button>
          </>
        ) : (
          <button type="button" className="btn btn--primary" onClick={() => setReadyOpen(true)}>
            Mark ready to bill
          </button>
        )}
      </div>

      {readyOpen ? <ReadyToBillSheet order={order} onClose={() => setReadyOpen(false)} onDone={() => navigate(`/orders/${order.id}`)} /> : null}
    </>
  )
}

function ReadyToBillSheet({ order, onClose, onDone }: { order: Row<Order>; onClose: () => void; onDone: () => void }) {
  const action = useAction(markReadyToBill)
  const exception = order.exception?.active === true
  const [resolution, setResolution] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    if (exception && !resolution.trim()) {
      setError('Say how the exception was resolved.')
      return
    }
    const res = await action.run({ orderId: order.id, resolution: resolution.trim() || null })
    if (res) onDone()
  }
  return (
    <SheetForm title="Mark ready to bill?" submitLabel="Mark ready to bill" onClose={onClose} onSubmit={() => void submit()} pending={action.pending} error={action.error}>
      <p>The quantities and counts above are final for billing. After this, the delivery can no longer be corrected here.</p>
      {exception ? (
        <TextAreaField
          label="How was the exception resolved?"
          value={resolution}
          onChange={(e) => setResolution(e.target.value)}
          maxLength={1000}
          hint={`Exception: ${order.exception.reason ?? ''}. Saving clears it.`}
          error={error ?? action.error?.fields.resolution}
        />
      ) : null}
    </SheetForm>
  )
}
