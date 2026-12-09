/**
 * Record a delivery (workflow step 4). Phone-first: one column, big targets,
 * the submit button stays reachable at the bottom. Admin/staff, or the driver
 * assigned to the order (the server checks again).
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  DELIVERABLE_STATUSES,
  DELIVERY_OUTCOMES,
  todayBusinessDate,
  validateDeliveryInput,
  type DeliveryOutcome,
  type Order,
  type UploadedFile,
} from '@ogs/shared'
import { useSignedInUser } from '../../auth/authContext'
import { CountStepper } from '../../components/ui/CountStepper'
import { SignaturePad } from '../../components/ui/SignaturePad'
import { FormError, TextAreaField, TextField } from '../../components/ui/fields'
import { EmptyState, ErrorState, LoadingState } from '../../components/states/states'
import { useAction } from '../../lib/actions'
import { byName, useAssetTypes, useOrder, type Row } from '../../lib/data'
import { DELIVERY_OUTCOME_LABELS, formatShortDate, SCHEDULE_WINDOW_LABELS } from '../../lib/format'
import { recordDelivery } from '../../lib/functions'
import { resizePhoto } from '../../lib/image'
import { BackIcon } from '../../shell/icons'

type Counts = Record<string, { delivered: number; returned: number }>

export default function RecordDelivery() {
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
        <EmptyState title="Order not found">
          <p>It may not exist, or it is not assigned to you.</p>
        </EmptyState>
      </>
    )
  if (!DELIVERABLE_STATUSES.includes(order.data.status))
    return (
      <>
        {back}
        <EmptyState title="Nothing to record">
          <p>A delivery can be recorded once the order is scheduled. This order is past that point or not scheduled yet.</p>
        </EmptyState>
      </>
    )
  return <DeliveryForm order={order.data} back={back} />
}

function DeliveryForm({ order, back }: { order: Row<Order>; back: ReactNode }) {
  const navigate = useNavigate()
  const { role } = useSignedInUser()
  const office = role === 'admin' || role === 'staff'
  const action = useAction(recordDelivery)
  const assetTypes = useAssetTypes()
  const today = todayBusinessDate()

  const productLines = useMemo(() => order.lines.map((l, index) => ({ l, index })).filter(({ l }) => !l.isDeliveryFee), [order.lines])
  const [outcome, setOutcome] = useState<DeliveryOutcome>('delivered')
  const [qty, setQty] = useState<Record<number, number>>(() => Object.fromEntries(productLines.map(({ l, index }) => [index, l.qty])))
  const [counts, setCounts] = useState<Counts>({})
  const [deliveredOn, setDeliveredOn] = useState(today)
  const [notes, setNotes] = useState('')
  const [photo, setPhoto] = useState<(UploadedFile & { previewUrl: string }) | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const err = (k: string) => errors[k] ?? action.error?.fields[k]

  const chooseOutcome = (o: DeliveryOutcome) => {
    setOutcome(o)
    if (o === 'unable') {
      setQty(Object.fromEntries(productLines.map(({ index }) => [index, 0])))
      setCounts((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, { ...v, delivered: 0 }])))
    }
  }

  const types = assetTypes.status === 'ready' ? assetTypes.data.filter((t) => t.active).sort(byName) : []
  const setCount = (id: string, key: 'delivered' | 'returned', v: number) =>
    setCounts((c) => ({ ...c, [id]: { delivered: 0, returned: 0, ...c[id], [key]: v } }))

  const onPhoto = async (file: File | undefined) => {
    setPhotoError(null)
    if (!file) return
    try {
      setPhoto(await resizePhoto(file))
    } catch {
      setPhotoError('Could not read that photo. Try again or skip it.')
    }
  }

  const submit = async () => {
    const payload = {
      outcome,
      deliveredOn,
      notes: notes.trim() || null,
      lines: productLines.map(({ index }) => ({ index, deliveredQty: qty[index] ?? 0 })),
      assets: Object.entries(counts).map(([assetTypeId, c]) => ({ assetTypeId, ...c })),
    }
    const checked = validateDeliveryInput(payload, order.lines, today)
    setErrors(checked.ok ? {} : checked.errors)
    if (!checked.ok) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    const res = await action.run({
      orderId: order.id,
      ...checked.value,
      bolPhoto: photo ? { contentType: photo.contentType, base64: photo.base64 } : null,
      signature: signature ? { contentType: 'image/png', base64: signature } : null,
    })
    if (res) navigate(`/orders/${order.id}`, { replace: true })
  }

  const window_ = order.schedule?.window && order.schedule.window in SCHEDULE_WINDOW_LABELS ? SCHEDULE_WINDOW_LABELS[order.schedule.window as keyof typeof SCHEDULE_WINDOW_LABELS] : ''
  const fieldErrors = Object.keys(errors).length > 0

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!action.pending) void submit()
      }}
      noValidate
    >
      {back}
      <header className="page-header">
        <div className="grow">
          <h1 className="page-header__title">Record delivery</h1>
          <p className="page-header__subtitle">
            {order.number} · {order.customerSnapshot?.name} · {formatShortDate(order.schedule?.date)} {window_}
          </p>
        </div>
      </header>

      <div className="stack">
        <FormError error={action.error} />
        {fieldErrors && !action.error ? (
          <p className="form-msg form-msg--error" role="alert">
            Check the highlighted fields.
          </p>
        ) : null}

        <section className="card">
          <fieldset className="outcome-grid">
            <legend className="field__label">Outcome</legend>
            {DELIVERY_OUTCOMES.map((o) => (
              <label key={o} className={`outcome${o === outcome ? ' is-selected' : ''}`}>
                <input type="radio" name="outcome" value={o} checked={o === outcome} onChange={() => chooseOutcome(o)} />
                {DELIVERY_OUTCOME_LABELS[o]}
              </label>
            ))}
          </fieldset>
          {err('outcome') ? <p className="field__error">{err('outcome')}</p> : null}
          <p className="small muted" style={{ marginTop: 'var(--space-2)' }}>
            {order.customerSnapshot?.locationLabel} · {order.customerSnapshot?.address}
          </p>
        </section>

        <section className="card" aria-labelledby="rd-items">
          <h2 id="rd-items" className="card__title">
            Delivered quantities
          </h2>
          {err('lines') ? <p className="field__error">{err('lines')}</p> : null}
          {productLines.map(({ l, index }) => (
            <div key={index} className="count-row">
              <div className="count-row__label">
                <span className="count-row__name">{l.description}</span>
                <span className="count-row__meta">Ordered {l.qty}</span>
                {err(`lines.${index}`) ? <span className="field__error">{err(`lines.${index}`)}</span> : null}
              </div>
              <CountStepper label={`${l.description} delivered`} value={qty[index] ?? 0} onChange={(v) => setQty((q) => ({ ...q, [index]: v }))} changed={(qty[index] ?? 0) !== l.qty} />
            </div>
          ))}
        </section>

        <section className="card" aria-labelledby="rd-assets">
          <h2 id="rd-assets" className="card__title">
            Cylinders, cages and dollies
          </h2>
          {err('assets') ? <p className="field__error">{err('assets')}</p> : null}
          {assetTypes.status === 'loading' ? <LoadingState label="Loading asset types" /> : null}
          {assetTypes.status === 'error' ? <ErrorState title="Could not load asset types" error={assetTypes.error} onRetry={assetTypes.retry} /> : null}
          {assetTypes.status === 'ready' && types.length === 0 ? <p className="inline-empty">No asset types are set up.</p> : null}
          {types.map((t) => {
            const c = counts[t.id] ?? { delivered: 0, returned: 0 }
            return (
              <div key={t.id} className="count-row">
                <div className="count-row__label">
                  <span className="count-row__name">{t.name}</span>
                  {err(`assets.${t.id}`) ? <span className="field__error">{err(`assets.${t.id}`)}</span> : null}
                </div>
                <div className="count-row__controls">
                  <div className="count-field">
                    <span className="count-field__label">Dropped off</span>
                    <CountStepper label={`${t.name} dropped off`} value={c.delivered} onChange={(v) => setCount(t.id, 'delivered', v)} />
                  </div>
                  <div className="count-field">
                    <span className="count-field__label">Picked up</span>
                    <CountStepper label={`${t.name} picked up`} value={c.returned} onChange={(v) => setCount(t.id, 'returned', v)} />
                  </div>
                </div>
              </div>
            )
          })}
        </section>

        <section className="card stack" aria-labelledby="rd-notes">
          <h2 id="rd-notes" className="card__title" style={{ marginBottom: 0 }}>
            Notes and proof
          </h2>
          <TextAreaField
            label="Notes"
            optional={outcome === 'delivered'}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={2000}
            hint={outcome === 'delivered' ? 'Anything the office should know.' : 'Required: say what happened.'}
            error={err('notes')}
          />
          {office ? (
            <TextField
              label="Delivery date"
              type="date"
              max={today}
              value={deliveredOn}
              onChange={(e) => setDeliveredOn(e.target.value)}
              hint="Change only when recording a delivery after the fact (e.g. a Linde run)."
              error={err('deliveredOn')}
            />
          ) : null}
          <div className="field">
            <span className="field__label">
              BOL photo <span className="field__optional">(optional)</span>
            </span>
            {photo ? <img src={photo.previewUrl} alt="BOL photo preview" className="photo-preview" /> : null}
            <div className="row">
              <label className="btn btn--secondary file-pick">
                {photo ? 'Retake photo' : 'Take or choose photo'}
                <input type="file" accept="image/*" capture="environment" onChange={(e) => void onPhoto(e.target.files?.[0])} />
              </label>
              {photo ? (
                <button type="button" className="btn btn--link" onClick={() => setPhoto(null)}>
                  Remove
                </button>
              ) : null}
            </div>
            {photoError || err('bolPhoto') ? <p className="field__error">{photoError ?? err('bolPhoto')}</p> : null}
          </div>
          <div className="field">
            <span className="field__label">
              Customer signature <span className="field__optional">(optional)</span>
            </span>
            <SignaturePad onChange={setSignature} />
            {err('signature') ? <p className="field__error">{err('signature')}</p> : null}
          </div>
        </section>
      </div>

      <div className="action-bar">
        <Link to={`/orders/${order.id}`} className="btn btn--secondary">
          Cancel
        </Link>
        <button type="submit" className="btn btn--primary" disabled={action.pending}>
          {action.pending ? 'Saving' : 'Save delivery'}
        </button>
      </div>
    </form>
  )
}
