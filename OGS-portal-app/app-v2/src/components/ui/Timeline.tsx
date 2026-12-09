import type { AuditEvent, WithId } from '@ogs/shared'
import { describeEvent } from '../../lib/events'
import { formatTimestamp } from '../../lib/format'
import type { Live } from '../../lib/live'
import { useAppUsers, userLabel } from '../../lib/users'
import { ErrorState, LoadingState } from '../states/states'

export function Timeline({ events, onRetry }: { events: Live<WithId<AuditEvent>[]>; onRetry: () => void }) {
  const { byUid } = useAppUsers()
  if (events.status === 'loading') return <LoadingState label="Loading activity" />
  if (events.status === 'error') return <ErrorState title="Could not load activity" error={events.error} onRetry={onRetry} />
  if (events.data.length === 0) return <p className="inline-empty">No activity yet.</p>
  return (
    <ol className="timeline">
      {events.data.map((ev) => {
        const { title, detail } = describeEvent(ev)
        return (
          <li key={ev.id} className="timeline__item">
            <p className="timeline__title">{title}</p>
            <p className="timeline__meta">
              {formatTimestamp(ev.at)} · {userLabel(byUid.get(ev.actorUid), ev.actorUid)}
            </p>
            {detail ? <p className="timeline__detail">{detail}</p> : null}
          </li>
        )
      })}
    </ol>
  )
}
