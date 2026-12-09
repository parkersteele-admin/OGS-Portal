/**
 * Create or edit a draft order: customer → location → lines → requested date
 * → fulfilled by → save as draft, or release.
 *
 * The browser never prices anything. As the form changes it asks the server
 * (previewOrder) for the exact lines and totals createOrder would store, and
 * shows those, delivery-fee line included.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import {
  formatCents,
  type FulfilledBy,
  type PreviewOrderRequest,
  type PreviewOrderResponse,
  type ProductKind,
} from '@ogs/shared'
import { CustomerStatusBadge, SearchBox } from '../../components/ui/bits'
import { FormError, MoneyField, Segmented, TextField, Toggle } from '../../components/ui/fields'
import { ErrorState, LoadingState } from '../../components/states/states'
import { toActionError, useAction, type ActionError } from '../../lib/actions'
import { byName, matches, useCustomers, useLocations, useProducts } from '../../lib/data'
import { formatAddress, PRICE_SOURCE_LABELS, PRODUCT_KIND_LABELS } from '../../lib/format'
import { createOrder, previewOrder, releaseOrder, updateOrderDraft } from '../../lib/functions'
import { PlusIcon, TrashIcon } from '../../shell/icons'
import { OrderLines } from './OrderLines'
import { checkLine, newLine, type LineDraft, type OrderFormInitial } from './orderDraft'

const KIND_ORDER: ProductKind[] = ['gas', 'hardgoods', 'rental', 'fee']

export function OrderForm({ initial }: { initial: OrderFormInitial }) {
  const navigate = useNavigate()
  const customers = useCustomers()
  const products = useProducts()

  const [orderId, setOrderId] = useState(initial.orderId)
  const [customerId, setCustomerId] = useState(initial.customerId)
  const [locationId, setLocationId] = useState(initial.locationId)
  const [lines, setLines] = useState<LineDraft[]>(initial.lines.length ? initial.lines : [newLine()])
  const [requestedDate, setRequestedDate] = useState(initial.requestedDate)
  const [fulfilledBy, setFulfilledBy] = useState<FulfilledBy>(initial.fulfilledBy)
  const [customerQuery, setCustomerQuery] = useState('')
  const [showErrors, setShowErrors] = useState(false)

  const create = useAction(createOrder)
  const update = useAction(updateOrderDraft)
  const release = useAction(releaseOrder)
  const pending = create.pending || update.pending || release.pending
  const actionError = release.error ?? update.error ?? create.error

  const locations = useLocations(customerId || null)
  const customer = customers.status === 'ready' ? customers.data.find((c) => c.id === customerId) : undefined
  const activeLocations = locations.status === 'ready' ? locations.data.filter((l) => l.active).sort((a, b) => a.label.localeCompare(b.label)) : []
  // One active location: choose it without an extra tap.
  const effectiveLocationId =
    locationId && activeLocations.some((l) => l.id === locationId) ? locationId : activeLocations.length === 1 ? (activeLocations[0]?.id ?? '') : ''

  const checks = lines.map(checkLine)
  const inputs = checks.flatMap((c) => (c.input ? [c.input] : []))
  const linesValid = lines.length > 0 && checks.every((c) => c.input)

  // ── Server preview ──────────────────────────────────────────────────────────
  const previewRequest: PreviewOrderRequest | null =
    customerId && effectiveLocationId && inputs.length
      ? { customerId, locationId: effectiveLocationId, requestedDate: requestedDate || null, lines: inputs }
      : null
  const previewKey = previewRequest ? JSON.stringify(previewRequest) : null
  const [preview, setPreview] = useState<{ key: string; data?: PreviewOrderResponse; error?: ActionError } | null>(null)
  useEffect(() => {
    if (!previewKey) return
    const timer = setTimeout(() => {
      previewOrder(JSON.parse(previewKey) as PreviewOrderRequest)
        .then((data) => setPreview({ key: previewKey, data }))
        .catch((e: unknown) => setPreview({ key: previewKey, error: toActionError(e) }))
    }, 350)
    return () => clearTimeout(timer)
  }, [previewKey])
  const currentPreview = preview && preview.key === previewKey ? preview : null

  // Map each complete form line to its priced line in the preview (fee line is appended last).
  const pricedByKey = new Map<string, NonNullable<PreviewOrderResponse['lines'][number]>>()
  if (currentPreview?.data) {
    let i = 0
    lines.forEach((l, idx) => {
      if (checks[idx]?.input) {
        const priced = currentPreview.data?.lines[i++]
        if (priced) pricedByKey.set(l.key, priced)
      }
    })
  }

  // ── Products for the picker ───────────────────────────────────────────────
  const feeItemId = customer?.deliveryFee?.enabled ? customer.deliveryFee.qboItemId : null
  const productOptions = useMemo(() => {
    if (products.status !== 'ready') return []
    return products.data
      .filter((p) => p.active && !(feeItemId && p.qboItemId === feeItemId))
      .sort(byName)
  }, [products, feeItemId])

  const setLine = (key: string, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const removeLine = (key: string) => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : [newLine()]))

  const save = async (andRelease: boolean) => {
    setShowErrors(true)
    if (!customerId || !effectiveLocationId || !linesValid) return
    const payload = { customerId, locationId: effectiveLocationId, requestedDate: requestedDate || null, fulfilledBy, lines: inputs }
    let id = orderId
    if (id === null) {
      const res = await create.run(payload)
      if (!res) return
      id = res.orderId
      setOrderId(id)
    } else {
      const res = await update.run({ orderId: id, ...payload })
      if (!res) return
    }
    if (andRelease && !(await release.run({ orderId: id }))) return
    navigate(`/orders/${id}`, { replace: true })
  }

  if (customers.status === 'loading' || products.status === 'loading') return <LoadingState label="Loading order form" />
  if (customers.status === 'error') return <ErrorState title="Could not load customers" error={customers.error} onRetry={customers.retry} />
  if (products.status === 'error') return <ErrorState title="Could not load products" error={products.error} onRetry={products.retry} />

  const pickable = customers.data
    .filter((c) => matches(customerQuery, c.name))
    .sort((a, b) => Number(a.status === 'inactive') - Number(b.status === 'inactive') || byName(a, b))
    .slice(0, 50)

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <FormError error={actionError} />

      {/* 1. Customer */}
      <section className="card stack" aria-labelledby="of-customer">
        <h2 id="of-customer" className="section-title">
          Customer
        </h2>
        {customer ? (
          <div className="row row--between">
            <div className="grow">
              <p className="list-card__title">{customer.name}</p>
              {customer.status !== 'active' ? <CustomerStatusBadge status={customer.status} /> : null}
            </div>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => {
                setCustomerId('')
                setLocationId('')
              }}
            >
              Change
            </button>
          </div>
        ) : (
          <>
            <SearchBox value={customerQuery} onChange={setCustomerQuery} label="Search customers" />
            {pickable.length === 0 ? (
              <p className="inline-empty">
                No customers match. <Link to="/customers">Add a customer</Link>
              </p>
            ) : (
              <ul className="pick-list" aria-label="Customers">
                {pickable.map((c) => (
                  <li key={c.id}>
                    <button type="button" className="pick" onClick={() => (setCustomerId(c.id), setLocationId(''))}>
                      <span className="pick__main">
                        <span className="pick__title">{c.name}</span>
                      </span>
                      {c.status !== 'active' ? <CustomerStatusBadge status={c.status} /> : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {showErrors && !customerId ? <p className="field__error">Choose a customer.</p> : null}
          </>
        )}
      </section>

      {/* 2. Location */}
      {customerId ? (
        <section className="card stack" aria-labelledby="of-location">
          <h2 id="of-location" className="section-title">
            Delivery location
          </h2>
          {locations.status === 'loading' ? (
            <LoadingState label="Loading locations" />
          ) : locations.status === 'error' ? (
            <ErrorState title="Could not load locations" error={locations.error} onRetry={locations.retry} />
          ) : activeLocations.length === 0 ? (
            <p className="notice">
              This customer has no active location. <Link to={`/customers/${customerId}/locations`}>Add a location</Link> first.
            </p>
          ) : (
            <ul className="pick-list" role="radiogroup" aria-label="Delivery location">
              {activeLocations.map((l) => (
                <li key={l.id}>
                  <label className={`pick${l.id === effectiveLocationId ? ' is-selected' : ''}`}>
                    <input type="radio" name="location" checked={l.id === effectiveLocationId} onChange={() => setLocationId(l.id)} />
                    <span className="pick__main">
                      <span className="pick__title">{l.label}</span>
                      <span className="pick__meta">{formatAddress(l)}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* 3. Lines */}
      <section className="card stack" aria-labelledby="of-lines">
        <h2 id="of-lines" className="section-title">
          Products
        </h2>
        {productOptions.length === 0 ? <p className="notice">No active products. An admin can add them under Settings, Products.</p> : null}
        {lines.map((l, idx) => {
          const errs = showErrors ? (checks[idx]?.errors ?? {}) : {}
          const priced = pricedByKey.get(l.key)
          const known = productOptions.some((p) => p.id === l.productId)
          return (
            <fieldset key={l.key} className="order-line">
              <legend className="visually-hidden">Line {idx + 1}</legend>
              <div className="order-line__top">
                <div className="field grow">
                  <label className="field__label" htmlFor={`${l.key}-product`}>
                    Product
                  </label>
                  <select
                    id={`${l.key}-product`}
                    className="field__input field__input--select"
                    value={l.productId}
                    aria-invalid={errs.productId ? true : undefined}
                    onChange={(e) => setLine(l.key, { productId: e.target.value })}
                  >
                    <option value="">Choose a product</option>
                    {!known && l.productId ? <option value={l.productId}>Unavailable product</option> : null}
                    {KIND_ORDER.map((kind) => {
                      const group = productOptions.filter((p) => p.kind === kind)
                      return group.length ? (
                        <optgroup key={kind} label={PRODUCT_KIND_LABELS[kind]}>
                          {group.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                              {p.sku ? ` (${p.sku})` : ''}
                            </option>
                          ))}
                        </optgroup>
                      ) : null
                    })}
                  </select>
                  {errs.productId ? <p className="field__error">{errs.productId}</p> : null}
                </div>
                <button type="button" className="icon-btn order-line__remove" onClick={() => removeLine(l.key)} aria-label={`Remove line ${idx + 1}`}>
                  <TrashIcon />
                </button>
              </div>

              <div className="order-line__qty-row">
                <div className="field">
                  <label className="field__label" htmlFor={`${l.key}-qty`}>
                    Qty
                  </label>
                  <div className="stepper">
                    <button
                      type="button"
                      className="stepper__btn"
                      aria-label="Decrease quantity"
                      onClick={() => setLine(l.key, { qty: String(Math.max(1, (Number(l.qty) || 1) - 1)) })}
                    >
                      −
                    </button>
                    <input
                      id={`${l.key}-qty`}
                      className="field__input stepper__input"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={l.qty}
                      aria-invalid={errs.qty ? true : undefined}
                      onChange={(e) => setLine(l.key, { qty: e.target.value })}
                    />
                    <button
                      type="button"
                      className="stepper__btn"
                      aria-label="Increase quantity"
                      onClick={() => setLine(l.key, { qty: String((Number(l.qty) || 0) + 1) })}
                    >
                      +
                    </button>
                  </div>
                  {errs.qty ? <p className="field__error">{errs.qty}</p> : null}
                </div>
                <div className="order-line__price" aria-live="polite">
                  {priced ? (
                    <>
                      <span className="money money--strong">{formatCents(priced.lineTotalCents)}</span>
                      <span className="small muted">
                        {formatCents(priced.unitPriceCents)} each · {PRICE_SOURCE_LABELS[priced.priceSource]}
                      </span>
                    </>
                  ) : checks[idx]?.input && previewRequest && !currentPreview ? (
                    <span className="small muted">Pricing</span>
                  ) : null}
                </div>
              </div>

              <Toggle label="Override price" checked={l.overrideOn} onChange={(v) => setLine(l.key, { overrideOn: v })} />
              {l.overrideOn ? (
                <div className="form-grid form-grid--2">
                  <MoneyField
                    label="Override unit price"
                    value={l.overridePrice}
                    onChange={(v) => setLine(l.key, { overridePrice: v })}
                    error={errs.overridePrice}
                  />
                  <TextField
                    label="Reason"
                    value={l.overrideReason}
                    onChange={(e) => setLine(l.key, { overrideReason: e.target.value })}
                    placeholder="Quoted by phone"
                    maxLength={500}
                    error={errs.overrideReason}
                  />
                </div>
              ) : null}
            </fieldset>
          )
        })}
        <button type="button" className="btn btn--secondary" onClick={() => setLines((ls) => [...ls, newLine()])}>
          <PlusIcon width={20} height={20} /> Add product
        </button>
      </section>

      {/* 4. Delivery */}
      <section className="card stack" aria-labelledby="of-delivery">
        <h2 id="of-delivery" className="section-title">
          Delivery
        </h2>
        <div className="form-grid form-grid--2">
          <TextField label="Requested date" optional type="date" value={requestedDate} onChange={(e) => setRequestedDate(e.target.value)} />
          <Segmented
            label="Fulfilled by"
            value={fulfilledBy}
            onChange={setFulfilledBy}
            options={[
              { value: 'ogs', label: 'OGS' },
              { value: 'linde', label: 'Linde' },
            ]}
          />
        </div>
      </section>

      {/* Summary: server-priced */}
      <section className="card" aria-labelledby="of-summary" aria-live="polite">
        <h2 id="of-summary" className="card__title">
          Summary
        </h2>
        {!previewRequest ? (
          <p className="muted">Choose a customer, location and at least one complete product line to see prices.</p>
        ) : !currentPreview ? (
          <LoadingState label="Getting prices" />
        ) : currentPreview.error ? (
          <p className="form-msg form-msg--error" role="alert">
            {currentPreview.error.message}
          </p>
        ) : currentPreview.data ? (
          <>
            <OrderLines lines={currentPreview.data.lines} totals={currentPreview.data.totals} />
            <p className="server-note">Prices, the delivery fee and totals are calculated by the server.</p>
            {!linesValid ? <p className="small muted">Incomplete lines are not included yet.</p> : null}
          </>
        ) : null}
      </section>

      <div className="action-bar">
        <button type="button" className="btn btn--secondary" disabled={pending} onClick={() => void save(false)}>
          {create.pending || update.pending ? 'Saving' : 'Save draft'}
        </button>
        <button type="button" className="btn btn--primary" disabled={pending} onClick={() => void save(true)}>
          {release.pending ? 'Releasing' : 'Release order'}
        </button>
      </div>
    </div>
  )
}
