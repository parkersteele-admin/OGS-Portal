import { useState } from 'react'
import { validateLocationInput, type Location } from '@ogs/shared'
import { Badge } from '../../components/ui/bits'
import { SheetForm } from '../../components/ui/Sheet'
import { TextAreaField, TextField, Toggle } from '../../components/ui/fields'
import { ErrorState, LoadingState } from '../../components/states/states'
import { useAction } from '../../lib/actions'
import { useLocations, type Row } from '../../lib/data'
import { formatAddress } from '../../lib/format'
import { saveLocation } from '../../lib/functions'
import { ChevronRightIcon, PlusIcon } from '../../shell/icons'

export function LocationsTab({ customerId }: { customerId: string }) {
  const locations = useLocations(customerId)
  const [editing, setEditing] = useState<Row<Location> | 'new' | null>(null)

  let body
  if (locations.status === 'loading') body = <LoadingState label="Loading locations" />
  else if (locations.status === 'error') body = <ErrorState title="Could not load locations" error={locations.error} onRetry={locations.retry} />
  else if (locations.data.length === 0) body = <p className="inline-empty">No locations yet. Orders need a delivery location.</p>
  else
    body = (
      <ul className="card-list">
        {[...locations.data]
          .sort((a, b) => Number(b.active) - Number(a.active) || a.label.localeCompare(b.label))
          .map((l) => (
            <li key={l.id}>
              <button type="button" className="list-card" onClick={() => setEditing(l)}>
                <div className="list-card__main">
                  <span className="list-card__title">
                    {l.label} {l.active ? null : <Badge tone="muted">Inactive</Badge>}
                  </span>
                  <span className="list-card__meta">{formatAddress(l)}</span>
                  {l.deliveryNotes ? <span className="list-card__meta">Notes: {l.deliveryNotes}</span> : null}
                </div>
                <ChevronRightIcon className="list-card__chevron" />
              </button>
            </li>
          ))}
      </ul>
    )

  return (
    <section className="stack" aria-label="Locations">
      <div className="row row--between">
        <h2 className="section-title">Locations</h2>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => setEditing('new')}>
          <PlusIcon width={18} height={18} /> Add location
        </button>
      </div>
      {body}
      {editing ? (
        <LocationForm customerId={customerId} location={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      ) : null}
    </section>
  )
}

function LocationForm({ customerId, location, onClose }: { customerId: string; location: Row<Location> | undefined; onClose: () => void }) {
  const action = useAction(saveLocation)
  const [label, setLabel] = useState(location?.label ?? '')
  const [street, setStreet] = useState(location?.street ?? '')
  const [city, setCity] = useState(location?.city ?? '')
  const [state, setState] = useState(location?.state ?? 'OH')
  const [zip, setZip] = useState(location?.zip ?? '')
  const [deliveryNotes, setNotes] = useState(location?.deliveryNotes ?? '')
  const [active, setActive] = useState(location?.active ?? true)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = async () => {
    const checked = validateLocationInput({ label, street, city, state, zip, deliveryNotes, active })
    setErrors(checked.ok ? {} : checked.errors)
    if (!checked.ok) return
    const res = await action.run({ ...checked.value, customerId, ...(location ? { locationId: location.id } : {}) })
    if (res) onClose()
  }
  const err = (k: string) => errors[k] ?? action.error?.fields[k]

  return (
    <SheetForm
      title={location ? 'Edit location' : 'Add location'}
      submitLabel={location ? 'Save location' : 'Add location'}
      onClose={onClose}
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
    >
      <TextField label="Label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Main shop" error={err('label')} />
      <TextField label="Street" value={street} onChange={(e) => setStreet(e.target.value)} autoComplete="address-line1" error={err('street')} />
      <div className="form-grid form-grid--3">
        <TextField label="City" value={city} onChange={(e) => setCity(e.target.value)} autoComplete="address-level2" error={err('city')} />
        <TextField label="State" value={state} onChange={(e) => setState(e.target.value)} autoComplete="address-level1" maxLength={2} error={err('state')} />
        <TextField label="ZIP" value={zip} onChange={(e) => setZip(e.target.value)} inputMode="numeric" autoComplete="postal-code" maxLength={10} error={err('zip')} />
      </div>
      <TextAreaField
        label="Delivery notes"
        optional
        value={deliveryNotes}
        onChange={(e) => setNotes(e.target.value)}
        hint="Shown to the driver: gate codes, dock, hours."
        maxLength={2000}
        error={err('deliveryNotes')}
      />
      <Toggle label="Active" checked={active} onChange={setActive} hint="Inactive locations cannot receive new orders." />
    </SheetForm>
  )
}
