import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ASSET_OWNERS, formatCents, validateAssetTypeInput, type AssetOwner, type AssetType } from '@ogs/shared'
import { Badge } from '../../components/ui/bits'
import { SheetForm } from '../../components/ui/Sheet'
import { MoneyField, Segmented, SelectField, TextField, Toggle } from '../../components/ui/fields'
import { EmptyState, ErrorState, LoadingState } from '../../components/states/states'
import { useAction } from '../../lib/actions'
import { byName, useAssetTypes, useProducts, type Row } from '../../lib/data'
import { centsToInput, OWNER_LABELS } from '../../lib/format'
import { saveAssetType } from '../../lib/functions'
import { parseMoney } from '../../lib/money'
import { BackIcon, ChevronRightIcon, PlusIcon } from '../../shell/icons'
import { PageHeader } from '../../shell/PageHeader'

export default function AssetTypesPage() {
  const assetTypes = useAssetTypes()
  const products = useProducts()
  const [editing, setEditing] = useState<Row<AssetType> | 'new' | null>(null)
  const list = useMemo(
    () => (assetTypes.status === 'ready' ? [...assetTypes.data].sort((a, b) => Number(b.active) - Number(a.active) || byName(a, b)) : []),
    [assetTypes],
  )

  let body
  if (assetTypes.status === 'loading') body = <LoadingState label="Loading asset types" />
  else if (assetTypes.status === 'error') body = <ErrorState title="Could not load asset types" error={assetTypes.error} onRetry={assetTypes.retry} />
  else if (list.length === 0)
    body = (
      <EmptyState title="No asset types yet" actions={[{ label: 'Add asset type', onClick: () => setEditing('new') }]}>
        <p>Asset types are the cylinders, cages and dollies customers hold and pay daily rent on.</p>
      </EmptyState>
    )
  else
    body = (
      <ul className="card-list">
        {list.map((t) => (
          <li key={t.id}>
            <button type="button" className="list-card" onClick={() => setEditing(t)}>
              <div className="list-card__main">
                <span className="list-card__title">
                  {t.name} {t.active ? null : <Badge tone="muted">Inactive</Badge>}
                </span>
                <span className="list-card__meta">Owner: {OWNER_LABELS[t.owner]}</span>
              </div>
              <div className="list-card__side">
                <span className="money money--strong">{formatCents(t.dailyRateCents)}</span>
                <span className="small muted">per day</span>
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
        title="Asset types"
        subtitle="One daily rate for all customers, no free days"
        actions={
          <button type="button" className="btn btn--primary" onClick={() => setEditing('new')}>
            <PlusIcon width={20} height={20} /> Add asset type
          </button>
        }
      />
      {body}
      {editing ? (
        <AssetTypeForm
          assetType={editing === 'new' ? undefined : editing}
          rentProducts={products.status === 'ready' ? products.data.filter((p) => p.kind === 'rental').sort(byName) : []}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  )
}

function AssetTypeForm({
  assetType,
  rentProducts,
  onClose,
}: {
  assetType: Row<AssetType> | undefined
  rentProducts: readonly { id: string; name: string }[]
  onClose: () => void
}) {
  const action = useAction(saveAssetType)
  const [name, setName] = useState(assetType?.name ?? '')
  const [rate, setRate] = useState(centsToInput(assetType?.dailyRateCents ?? null))
  const [owner, setOwner] = useState<AssetOwner>(assetType?.owner ?? 'linde')
  const [rentProductId, setRentProductId] = useState(assetType?.rentProductId ?? '')
  const [active, setActive] = useState(assetType?.active ?? true)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = async () => {
    const parsed = parseMoney(rate)
    const checked = validateAssetTypeInput({ name, dailyRateCents: parsed.cents, owner, rentProductId: rentProductId || null, active })
    const local = checked.ok ? {} : { ...checked.errors }
    if (parsed.error) local.dailyRateCents = parsed.error
    setErrors(local)
    if (!checked.ok || parsed.error) return
    const res = await action.run({ ...checked.value, ...(assetType ? { assetTypeId: assetType.id } : {}) })
    if (res) onClose()
  }
  const err = (k: string) => errors[k] ?? action.error?.fields[k]

  return (
    <SheetForm
      title={assetType ? 'Edit asset type' : 'Add asset type'}
      submitLabel={assetType ? 'Save asset type' : 'Add asset type'}
      onClose={onClose}
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
    >
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Argon 300" error={err('name')} />
      <MoneyField label="Daily rate" value={rate} onChange={setRate} error={err('dailyRateCents')} hint="Charged per unit for each day the customer holds it at end of day." />
      <Segmented
        label="Owner"
        value={owner}
        onChange={setOwner}
        options={ASSET_OWNERS.map((o) => ({ value: o, label: OWNER_LABELS[o] }))}
      />
      <SelectField
        label="Rent product"
        optional
        value={rentProductId}
        onChange={(e) => setRentProductId(e.target.value)}
        error={err('rentProductId')}
        hint="The QuickBooks item used for the rent line (products of kind Rental)."
      >
        <option value="">None</option>
        {rentProducts.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </SelectField>
      <Toggle label="Active" checked={active} onChange={setActive} />
    </SheetForm>
  )
}
