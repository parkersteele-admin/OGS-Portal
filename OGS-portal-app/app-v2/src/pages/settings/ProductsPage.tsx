import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { formatCents, PRODUCT_KINDS, validateProductInput, type Product, type ProductKind } from '@ogs/shared'
import { Badge, Chips, SearchBox } from '../../components/ui/bits'
import { SheetForm } from '../../components/ui/Sheet'
import { MoneyField, SelectField, TextField, Toggle } from '../../components/ui/fields'
import { EmptyState, ErrorState, LoadingState } from '../../components/states/states'
import { useAction } from '../../lib/actions'
import { byName, matches, useAssetTypes, useProducts, type Row } from '../../lib/data'
import { centsToInput, PRODUCT_KIND_LABELS } from '../../lib/format'
import { saveProduct } from '../../lib/functions'
import { parseMoney } from '../../lib/money'
import { useIsDesktop } from '../../lib/useMediaQuery'
import { BackIcon, ChevronRightIcon, PlusIcon } from '../../shell/icons'
import { PageHeader } from '../../shell/PageHeader'

type Filter = 'all' | ProductKind | 'inactive'

export default function ProductsPage() {
  const products = useProducts()
  const assetTypes = useAssetTypes()
  const isDesktop = useIsDesktop()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [editing, setEditing] = useState<Row<Product> | 'new' | null>(null)

  const all = useMemo(() => (products.status === 'ready' ? [...products.data].sort(byName) : []), [products])
  const typeName = (id: string | null) =>
    id && assetTypes.status === 'ready' ? (assetTypes.data.find((t) => t.id === id)?.name ?? 'Unknown') : null
  const visible = all.filter(
    (p) =>
      (filter === 'all' ? p.active : filter === 'inactive' ? !p.active : p.active && p.kind === filter) &&
      matches(query, p.name, p.sku, p.qboItemId),
  )
  const rate = (p: Product) => (p.standardRateCents === null ? 'No rate' : formatCents(p.standardRateCents))

  let body
  if (products.status === 'loading') body = <LoadingState label="Loading products" />
  else if (products.status === 'error') body = <ErrorState title="Could not load products" error={products.error} onRetry={products.retry} />
  else if (all.length === 0)
    body = (
      <EmptyState title="No products yet" actions={[{ label: 'Add product', onClick: () => setEditing('new') }]}>
        <p>Add products by hand for now. QuickBooks sync will keep them up to date later.</p>
      </EmptyState>
    )
  else if (visible.length === 0) body = <p className="inline-empty">No products in this view.</p>
  else if (isDesktop)
    body = (
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">SKU</th>
              <th scope="col">Kind</th>
              <th scope="col">Unit</th>
              <th scope="col">Asset type</th>
              <th scope="col" className="num">Standard rate</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((p) => (
              <tr key={p.id} className="is-link" onClick={() => setEditing(p)}>
                <td>
                  <button type="button" className="btn--link" style={{ padding: 0, fontWeight: 600 }} onClick={(e) => (e.stopPropagation(), setEditing(p))}>
                    {p.name}
                  </button>{' '}
                  {p.active ? null : <Badge tone="muted">Inactive</Badge>}
                </td>
                <td>{p.sku ?? ''}</td>
                <td>{PRODUCT_KIND_LABELS[p.kind]}</td>
                <td>{p.unit ?? ''}</td>
                <td>{typeName(p.assetTypeId) ?? ''}</td>
                <td className="num money">{rate(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  else
    body = (
      <ul className="card-list">
        {visible.map((p) => (
          <li key={p.id}>
            <button type="button" className="list-card" onClick={() => setEditing(p)}>
              <div className="list-card__main">
                <span className="list-card__title">{p.name}</span>
                <span className="list-card__meta">
                  {[PRODUCT_KIND_LABELS[p.kind], p.sku, typeName(p.assetTypeId)].filter(Boolean).join(' · ')}
                </span>
              </div>
              <div className="list-card__side">
                <span className="money money--strong">{rate(p)}</span>
                {p.active ? null : <Badge tone="muted">Inactive</Badge>}
              </div>
              <ChevronRightIcon className="list-card__chevron" />
            </button>
          </li>
        ))}
      </ul>
    )

  return (
    <>
      <Link to="/settings" className="back-link">
        <BackIcon /> Settings
      </Link>
      <PageHeader
        title="Products"
        subtitle="Manual entry until QuickBooks sync is connected"
        actions={
          <button type="button" className="btn btn--primary" onClick={() => setEditing('new')}>
            <PlusIcon width={20} height={20} /> Add product
          </button>
        }
      />
      {all.length > 0 ? (
        <div className="stack" style={{ marginBottom: 'var(--space-4)' }}>
          <SearchBox value={query} onChange={setQuery} label="Search name, SKU or QuickBooks ID" />
          <Chips
            label="Filter products"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'Active' },
              ...PRODUCT_KINDS.map((k) => ({ value: k, label: PRODUCT_KIND_LABELS[k] })),
              { value: 'inactive', label: 'Inactive' },
            ]}
          />
        </div>
      ) : null}
      {body}
      {editing ? (
        <ProductForm
          product={editing === 'new' ? undefined : editing}
          assetTypes={assetTypes.status === 'ready' ? assetTypes.data : []}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  )
}

function ProductForm({
  product,
  assetTypes,
  onClose,
}: {
  product: Row<Product> | undefined
  assetTypes: readonly { id: string; name: string; active: boolean }[]
  onClose: () => void
}) {
  const action = useAction(saveProduct)
  const [name, setName] = useState(product?.name ?? '')
  const [sku, setSku] = useState(product?.sku ?? '')
  const [unit, setUnit] = useState(product?.unit ?? '')
  const [kind, setKind] = useState<ProductKind>(product?.kind ?? 'gas')
  const [rate, setRate] = useState(centsToInput(product?.standardRateCents ?? null))
  const [assetTypeId, setAssetTypeId] = useState(product?.assetTypeId ?? '')
  const [qboItemId, setQboItemId] = useState(product?.qboItemId ?? '')
  const [active, setActive] = useState(product?.active ?? true)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = async () => {
    const parsed = parseMoney(rate)
    const checked = validateProductInput({
      name,
      sku,
      unit,
      kind,
      standardRateCents: parsed.cents,
      assetTypeId: assetTypeId || null,
      qboItemId,
      active,
    })
    const local = checked.ok ? {} : { ...checked.errors }
    if (parsed.error) local.standardRateCents = parsed.error
    setErrors(local)
    if (!checked.ok || parsed.error) return
    const res = await action.run({ ...checked.value, ...(product ? { productId: product.id } : {}) })
    if (res) onClose()
  }
  const err = (k: string) => errors[k] ?? action.error?.fields[k]

  return (
    <SheetForm
      title={product ? 'Edit product' : 'Add product'}
      submitLabel={product ? 'Save product' : 'Add product'}
      onClose={onClose}
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
    >
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} error={err('name')} />
      <div className="form-grid form-grid--2">
        <TextField label="SKU" optional value={sku} onChange={(e) => setSku(e.target.value)} error={err('sku')} />
        <TextField label="Unit" optional value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="cyl, ea, lb" error={err('unit')} />
      </div>
      <div className="form-grid form-grid--2">
        <SelectField label="Kind" value={kind} onChange={(e) => setKind(e.target.value as ProductKind)} error={err('kind')}>
          {PRODUCT_KINDS.map((k) => (
            <option key={k} value={k}>
              {PRODUCT_KIND_LABELS[k]}
            </option>
          ))}
        </SelectField>
        <MoneyField
          label="Standard rate"
          optional
          value={rate}
          onChange={setRate}
          error={err('standardRateCents')}
          hint="Leave blank if every customer needs their own price."
        />
      </div>
      <SelectField
        label="Asset type"
        optional
        value={assetTypeId}
        onChange={(e) => setAssetTypeId(e.target.value)}
        error={err('assetTypeId')}
        hint="Set when selling or swapping this product moves a cylinder, cage or dolly."
      >
        <option value="">None</option>
        {assetTypes
          .filter((t) => t.active || t.id === assetTypeId)
          .map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
      </SelectField>
      <TextField
        label="QuickBooks item ID"
        optional
        value={qboItemId}
        onChange={(e) => setQboItemId(e.target.value)}
        error={err('qboItemId')}
        hint={kind === 'fee' ? 'Required for a delivery-fee product. Must be unique.' : 'Must be unique.'}
      />
      <Toggle label="Active" checked={active} onChange={setActive} hint="Inactive products cannot be added to orders." />
    </SheetForm>
  )
}
