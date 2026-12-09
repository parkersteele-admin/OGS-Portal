import { useMemo, useState } from 'react'
import { formatCents, todayBusinessDate, validateCustomerPriceInput, type CustomerPrice, type Product } from '@ogs/shared'
import { Badge, SearchBox } from '../../components/ui/bits'
import { SheetForm } from '../../components/ui/Sheet'
import { MoneyField, TextField } from '../../components/ui/fields'
import { ErrorState, LoadingState } from '../../components/states/states'
import { useAction } from '../../lib/actions'
import { byName, matches, usePrices, useProducts, type Row } from '../../lib/data'
import { centsToInput, formatBusinessDate } from '../../lib/format'
import { setCustomerPrice } from '../../lib/functions'
import { parseMoney } from '../../lib/money'
import { useIsDesktop } from '../../lib/useMediaQuery'
import { ChevronRightIcon } from '../../shell/icons'

type Item = { product: Row<Product>; price: Row<CustomerPrice> | undefined }

export function PricingTab({ customerId }: { customerId: string }) {
  const products = useProducts()
  const prices = usePrices(customerId)
  const isDesktop = useIsDesktop()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Item | null>(null)
  const today = todayBusinessDate()

  const items = useMemo<Item[]>(() => {
    if (products.status !== 'ready' || prices.status !== 'ready') return []
    const byProduct = new Map(prices.data.map((p) => [p.id, p]))
    return products.data
      .filter((p) => p.kind !== 'fee' && (p.active || byProduct.has(p.id)))
      .sort(byName)
      .map((product) => ({ product, price: byProduct.get(product.id) }))
  }, [products, prices])
  const visible = items.filter((i) => matches(query, i.product.name, i.product.sku))

  if (products.status === 'loading' || prices.status === 'loading') return <LoadingState label="Loading prices" />
  if (products.status === 'error') return <ErrorState title="Could not load products" error={products.error} onRetry={products.retry} />
  if (prices.status === 'error') return <ErrorState title="Could not load prices" error={prices.error} onRetry={prices.retry} />

  const customPrice = (i: Item) =>
    i.price ? (
      <>
        <span className="money money--strong">{formatCents(i.price.unitPriceCents)}</span>
        {i.price.effectiveFrom > today ? <span className="small muted"> from {formatBusinessDate(i.price.effectiveFrom)}</span> : null}
      </>
    ) : (
      <span className="muted">Standard</span>
    )
  const standard = (p: Product) => (p.standardRateCents === null ? 'No rate' : formatCents(p.standardRateCents))

  let list
  if (items.length === 0) list = <p className="inline-empty">No products yet. An admin can add them under Settings, Products.</p>
  else if (visible.length === 0) list = <p className="inline-empty">No products match "{query}".</p>
  else if (isDesktop)
    list = (
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col" className="num">Standard rate</th>
              <th scope="col" className="num">Customer price</th>
              <th scope="col">
                <span className="visually-hidden">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((i) => (
              <tr key={i.product.id}>
                <td>
                  {i.product.name} {i.product.active ? null : <Badge tone="muted">Inactive</Badge>}
                  {i.product.sku ? <div className="small muted">{i.product.sku}</div> : null}
                </td>
                <td className="num money">{standard(i.product)}</td>
                <td className="num">{customPrice(i)}</td>
                <td className="num">
                  <button type="button" className="btn btn--secondary btn--sm" onClick={() => setEditing(i)}>
                    {i.price ? 'Change' : 'Set price'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  else
    list = (
      <ul className="card-list">
        {visible.map((i) => (
          <li key={i.product.id}>
            <button type="button" className="list-card" onClick={() => setEditing(i)}>
              <div className="list-card__main">
                <span className="list-card__title">{i.product.name}</span>
                <span className="list-card__meta">Standard {standard(i.product)}</span>
              </div>
              <div className="list-card__side">{customPrice(i)}</div>
              <ChevronRightIcon className="list-card__chevron" />
            </button>
          </li>
        ))}
      </ul>
    )

  return (
    <section className="stack" aria-label="Pricing">
      <div>
        <h2 className="section-title">Customer prices</h2>
        <p className="small muted">A customer price replaces the standard rate on orders from its effective date.</p>
      </div>
      {items.length > 8 ? <SearchBox value={query} onChange={setQuery} label="Search products" /> : null}
      {list}
      {editing ? <PriceForm customerId={customerId} item={editing} onClose={() => setEditing(null)} /> : null}
    </section>
  )
}

function PriceForm({ customerId, item, onClose }: { customerId: string; item: Item; onClose: () => void }) {
  const action = useAction(setCustomerPrice)
  const [amount, setAmount] = useState(centsToInput(item.price?.unitPriceCents ?? null))
  const [effectiveFrom, setEffectiveFrom] = useState(item.price?.effectiveFrom ?? todayBusinessDate())
  const [note, setNote] = useState(item.price?.note ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const send = async (unitPriceCents: number | null) => {
    const checked = validateCustomerPriceInput({ productId: item.product.id, unitPriceCents, effectiveFrom, note })
    setErrors(checked.ok ? {} : checked.errors)
    if (!checked.ok) return
    const res = await action.run({ ...checked.value, customerId })
    if (res) onClose()
  }

  const submit = () => {
    const parsed = parseMoney(amount)
    if (parsed.error || parsed.cents === null) {
      setErrors({ unitPriceCents: parsed.error ?? 'Enter a price.' })
      return
    }
    void send(parsed.cents)
  }
  const err = (k: string) => errors[k] ?? action.error?.fields[k]
  const std = item.product.standardRateCents

  return (
    <SheetForm
      title={`Price: ${item.product.name}`}
      submitLabel="Save price"
      onClose={onClose}
      onSubmit={submit}
      pending={action.pending}
      error={action.error}
      secondary={
        item.price ? (
          <button type="button" className="btn btn--danger" disabled={action.pending} onClick={() => void send(null)}>
            Remove
          </button>
        ) : undefined
      }
    >
      <p className="small muted">Standard rate: {std === null ? 'none set' : formatCents(std)}</p>
      <MoneyField label="Customer price" value={amount} onChange={setAmount} error={err('unitPriceCents')} />
      <TextField label="Effective from" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} error={err('effectiveFrom')} />
      <TextField label="Note" optional value={note} onChange={(e) => setNote(e.target.value)} placeholder="2027 contract" maxLength={500} error={err('note')} />
    </SheetForm>
  )
}
