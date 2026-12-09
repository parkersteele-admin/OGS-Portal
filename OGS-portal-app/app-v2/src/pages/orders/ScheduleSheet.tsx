/** Schedule / reschedule an order, mark it confirmed by phone, and small schedule display pieces. */
import { useState } from 'react'
import {
  LINDE_ASSIGNEE,
  SCHEDULE_WINDOWS,
  todayBusinessDate,
  validateScheduleInput,
  type Order,
  type ScheduleWindow,
  type WithId,
} from '@ogs/shared'
import { Badge } from '../../components/ui/bits'
import { SheetForm } from '../../components/ui/Sheet'
import { Segmented, SelectField, TextAreaField, TextField } from '../../components/ui/fields'
import { useAction } from '../../lib/actions'
import { CONFIRMATION_LABELS, SCHEDULE_WINDOW_LABELS } from '../../lib/format'
import { confirmByPhone, scheduleOrder } from '../../lib/functions'
import { useAppUsers, userLabel } from '../../lib/users'

export function ConfirmationBadge({ order }: { order: Pick<Order, 'status' | 'confirmation'> }) {
  if (order.status !== 'awaiting_confirmation' && order.status !== 'scheduled') return null
  const state = order.confirmation?.state
  if (!state) return null
  const tone = state === 'change_requested' || state === 'no_response' ? 'danger' : state === 'pending' ? 'outline' : 'muted'
  return <Badge tone={tone}>{CONFIRMATION_LABELS[state]}</Badge>
}

export function ScheduleSheet({ order, onClose }: { order: WithId<Order>; onClose: () => void }) {
  const action = useAction(scheduleOrder)
  const { users, failed } = useAppUsers()
  const today = todayBusinessDate()
  const rescheduling = (order.schedule?.version ?? 0) > 0
  const initialDate = order.schedule?.date ?? (order.requestedDate && order.requestedDate >= today ? order.requestedDate : today)
  const [date, setDate] = useState(initialDate)
  const [window, setWindow] = useState<ScheduleWindow>((order.schedule?.window as ScheduleWindow | null) ?? 'anytime')
  const [assignee, setAssignee] = useState(order.fulfilledBy === 'linde' && rescheduling ? LINDE_ASSIGNEE : (order.schedule?.assignedUid ?? ''))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const err = (k: string) => errors[k] ?? action.error?.fields[k]

  const submit = async () => {
    const checked = validateScheduleInput({ date, window, assignee }, today)
    setErrors(checked.ok ? {} : checked.errors)
    if (!checked.ok) return
    const res = await action.run({ orderId: order.id, ...checked.value })
    if (res) onClose()
  }

  const people = users.filter((u) => !u.disabled)
  return (
    <SheetForm
      title={rescheduling ? `Reschedule ${order.number ?? 'order'}` : `Schedule ${order.number ?? 'order'}`}
      submitLabel={rescheduling ? 'Reschedule and email' : 'Schedule and email'}
      onClose={onClose}
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
    >
      <TextField label="Delivery date" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} error={err('date')} />
      <Segmented
        label="Window"
        value={window}
        onChange={setWindow}
        options={SCHEDULE_WINDOWS.map((w) => ({ value: w, label: SCHEDULE_WINDOW_LABELS[w] }))}
      />
      {err('window') ? <p className="field__error">{err('window')}</p> : null}
      <SelectField
        label="Who delivers"
        value={assignee}
        onChange={(e) => setAssignee(e.target.value)}
        error={err('assignee')}
        hint={failed ? 'Could not load users; only Linde is available.' : 'Linde deliveries are recorded by an admin.'}
      >
        <option value="">Choose…</option>
        {people.map((u) => (
          <option key={u.uid} value={u.uid}>
            {userLabel(u, u.uid)}
          </option>
        ))}
        <option value={LINDE_ASSIGNEE}>Linde</option>
      </SelectField>
      <p className="notice">
        {rescheduling
          ? 'The customer gets a new confirmation email. The buttons in the earlier email stop working.'
          : "The customer's ordering contact gets an email with Confirm and Request change buttons."}
      </p>
    </SheetForm>
  )
}

export function ConfirmByPhoneSheet({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const action = useAction(confirmByPhone)
  const [note, setNote] = useState('')
  return (
    <SheetForm
      title="Confirmed by phone?"
      submitLabel="Mark confirmed"
      onClose={onClose}
      pending={action.pending}
      error={action.error}
      onSubmit={() => void action.run({ orderId, note: note.trim() || null }).then((r) => r && onClose())}
    >
      <p>Use this when the customer confirmed the date and window by phone or text. The order moves to Scheduled.</p>
      <TextAreaField label="Note" optional value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Spoke to Pat at 2pm" />
    </SheetForm>
  )
}
