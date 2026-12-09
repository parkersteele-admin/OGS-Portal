import { useState } from 'react'
import { validateContactInput, type Contact } from '@ogs/shared'
import { Badge } from '../../components/ui/bits'
import { SheetForm } from '../../components/ui/Sheet'
import { TextField, Toggle } from '../../components/ui/fields'
import { ErrorState, LoadingState } from '../../components/states/states'
import { useAction } from '../../lib/actions'
import { byName, useContacts, type Row } from '../../lib/data'
import { saveContact } from '../../lib/functions'
import { ChevronRightIcon, PlusIcon } from '../../shell/icons'

export function ContactsTab({ customerId }: { customerId: string }) {
  const contacts = useContacts(customerId)
  const [editing, setEditing] = useState<Row<Contact> | 'new' | null>(null)

  let body
  if (contacts.status === 'loading') body = <LoadingState label="Loading contacts" />
  else if (contacts.status === 'error') body = <ErrorState title="Could not load contacts" error={contacts.error} onRetry={contacts.retry} />
  else if (contacts.data.length === 0) body = <p className="inline-empty">No contacts yet. Add the person who places orders and the one who pays invoices.</p>
  else
    body = (
      <ul className="card-list">
        {[...contacts.data].sort(byName).map((ct) => (
          <li key={ct.id}>
            <button type="button" className="list-card" onClick={() => setEditing(ct)}>
              <div className="list-card__main">
                <span className="list-card__title">{ct.name}</span>
                <span className="list-card__meta">{[ct.role, ct.email, ct.phone].filter(Boolean).join(' · ') || 'No contact details'}</span>
                <span className="row" style={{ gap: 'var(--space-1)', marginTop: 4 }}>
                  {ct.isOrdering ? <Badge tone="dark">Ordering</Badge> : null}
                  {ct.isBilling ? <Badge tone="accent">Billing</Badge> : null}
                  {ct.emailOptOut ? <Badge tone="muted">No email</Badge> : null}
                </span>
              </div>
              <ChevronRightIcon className="list-card__chevron" />
            </button>
          </li>
        ))}
      </ul>
    )

  return (
    <section className="stack" aria-label="Contacts">
      <div className="row row--between">
        <h2 className="section-title">Contacts</h2>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => setEditing('new')}>
          <PlusIcon width={18} height={18} /> Add contact
        </button>
      </div>
      {body}
      {editing ? (
        <ContactForm customerId={customerId} contact={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      ) : null}
    </section>
  )
}

function ContactForm({ customerId, contact, onClose }: { customerId: string; contact: Row<Contact> | undefined; onClose: () => void }) {
  const action = useAction(saveContact)
  const [name, setName] = useState(contact?.name ?? '')
  const [role, setRole] = useState(contact?.role ?? '')
  const [email, setEmail] = useState(contact?.email ?? '')
  const [phone, setPhone] = useState(contact?.phone ?? '')
  const [isOrdering, setOrdering] = useState(contact?.isOrdering ?? false)
  const [isBilling, setBilling] = useState(contact?.isBilling ?? false)
  const [emailOptOut, setOptOut] = useState(contact?.emailOptOut ?? false)
  const [optOutReason, setOptOutReason] = useState(contact?.optOutReason ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = async () => {
    const checked = validateContactInput({ name, role, email, phone, isOrdering, isBilling, emailOptOut, optOutReason })
    setErrors(checked.ok ? {} : checked.errors)
    if (!checked.ok) return
    const res = await action.run({ ...checked.value, customerId, ...(contact ? { contactId: contact.id } : {}) })
    if (res) onClose()
  }
  const err = (k: string) => errors[k] ?? action.error?.fields[k]

  return (
    <SheetForm
      title={contact ? 'Edit contact' : 'Add contact'}
      submitLabel={contact ? 'Save contact' : 'Add contact'}
      onClose={onClose}
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
    >
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} error={err('name')} autoComplete="name" />
      <TextField label="Role" optional value={role} onChange={(e) => setRole(e.target.value)} placeholder="Shop manager" error={err('role')} />
      <TextField label="Email" optional type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={err('email')} />
      <TextField label="Phone" optional type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} error={err('phone')} />
      <Toggle label="Ordering contact" checked={isOrdering} onChange={setOrdering} hint="Places orders and receives delivery confirmations." />
      <Toggle label="Billing contact" checked={isBilling} onChange={setBilling} hint="Receives invoices." />
      <Toggle label="Opted out of email" checked={emailOptOut} onChange={setOptOut} />
      {emailOptOut ? (
        <TextField label="Opt-out reason" optional value={optOutReason} onChange={(e) => setOptOutReason(e.target.value)} error={err('optOutReason')} />
      ) : null}
    </SheetForm>
  )
}
