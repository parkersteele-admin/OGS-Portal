/** The recorded delivery: outcome, date, who, notes, asset counts, and the BOL photo / signature on demand. */
import { useEffect, useState } from 'react'
import type { Order, WithId } from '@ogs/shared'
import { Badge } from '../../components/ui/bits'
import { useAssetTypes } from '../../lib/data'
import { DELIVERY_OUTCOME_LABELS, formatBusinessDate, formatTimestamp } from '../../lib/format'
import { getDeliveryFile } from '../../lib/functions'
import { base64ToObjectUrl } from '../../lib/image'
import { useAppUsers, userLabel } from '../../lib/users'

export function DeliverySummary({ order, office }: { order: WithId<Order>; office: boolean }) {
  const d = order.delivery
  const { byUid } = useAppUsers(office)
  const types = useAssetTypes()
  if (!d) return null
  const typeName = (id: string) => (types.status === 'ready' ? types.data.find((t) => t.id === id)?.name : undefined) ?? id
  return (
    <section className="card" aria-labelledby="od-delivery">
      <h2 id="od-delivery" className="card__title">
        Delivery
      </h2>
      <dl className="kv kv--2">
        <div>
          <dt>Outcome</dt>
          <dd>
            {d.outcome === 'delivered' ? DELIVERY_OUTCOME_LABELS[d.outcome] : <Badge tone="danger">{DELIVERY_OUTCOME_LABELS[d.outcome]}</Badge>}
          </dd>
        </div>
        <div>
          <dt>Delivered on</dt>
          <dd>{formatBusinessDate(d.deliveredOn ?? null)}</dd>
        </div>
        <div>
          <dt>Recorded by</dt>
          <dd>
            {office ? userLabel(byUid.get(d.recordedBy ?? ''), d.recordedBy) : 'You'} · {formatTimestamp(d.completedAt)}
          </dd>
        </div>
        {d.notes ? (
          <div>
            <dt>Notes</dt>
            <dd>{d.notes}</dd>
          </div>
        ) : null}
      </dl>
      {order.assetMoves?.length ? (
        <table className="table" style={{ marginTop: 'var(--space-4)' }}>
          <thead>
            <tr>
              <th scope="col">Asset type</th>
              <th scope="col" className="num">
                Dropped off
              </th>
              <th scope="col" className="num">
                Picked up
              </th>
            </tr>
          </thead>
          <tbody>
            {order.assetMoves.map((m) => (
              <tr key={m.assetTypeId}>
                <td>{typeName(m.assetTypeId)}</td>
                <td className="num">{m.delivered}</td>
                <td className="num">{m.returned}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="small muted" style={{ marginTop: 'var(--space-3)' }}>
          No cylinders, cages or dollies moved.
        </p>
      )}
      {d.bolPath || d.signaturePath ? (
        <div className="row" style={{ marginTop: 'var(--space-4)', alignItems: 'flex-start' }}>
          {d.bolPath ? <DeliveryFile orderId={order.id} kind="bol" label="BOL photo" /> : null}
          {d.signaturePath ? <DeliveryFile orderId={order.id} kind="signature" label="Signature" /> : null}
        </div>
      ) : null}
    </section>
  )
}

function DeliveryFile({ orderId, kind, label }: { orderId: string; kind: 'bol' | 'signature'; label: string }) {
  const [state, setState] = useState<{ url: string } | { error: true } | 'idle' | 'loading'>('idle')
  useEffect(
    () => () => {
      if (typeof state === 'object' && 'url' in state) URL.revokeObjectURL(state.url)
    },
    [state],
  )
  const load = () => {
    setState('loading')
    getDeliveryFile({ orderId, kind })
      .then((f) => setState({ url: base64ToObjectUrl(f.base64, f.contentType) }))
      .catch(() => setState({ error: true }))
  }
  if (typeof state === 'object' && 'url' in state)
    return (
      <figure style={{ margin: 0, display: 'grid', gap: 4 }}>
        <img src={state.url} alt={label} className="photo-preview" />
        <figcaption className="small muted">{label}</figcaption>
      </figure>
    )
  return (
    <button type="button" className="btn btn--secondary btn--sm" onClick={load} disabled={state === 'loading'}>
      {state === 'loading' ? 'Loading' : typeof state === 'object' ? `Retry ${label.toLowerCase()}` : `View ${label.toLowerCase()}`}
    </button>
  )
}
