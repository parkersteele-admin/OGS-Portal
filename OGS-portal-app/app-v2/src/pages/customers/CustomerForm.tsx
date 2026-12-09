import { useState } from 'react'
import { CUSTOMER_STATUSES, validateCustomerInput, type Customer } from '@ogs/shared'
import { SheetForm } from '../../components/ui/Sheet'
import { MoneyField, SelectField, TextAreaField, TextField, Toggle } from '../../components/ui/fields'
import { useAction } from '../../lib/actions'
import { useProducts, type Row } from '../../lib/data'
import { centsToInput, CUSTOMER_STATUS_LABELS } from '../../lib/format'
import { saveCustomer } from '../../lib/functions'
import { parseMoney } from '../../lib/money'
import { useAppUsers, userLabel } from '../../lib/users'

export function CustomerForm({
  customer,
  onClose,
  onSaved,
}: {
  customer?: Row<Customer>
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const { users } = useAppUsers()
  const products = useProducts()
  const action = useAction(saveCustomer)

  const [name, setName] = useState(customer?.name ?? '')
  const [status, setStatus] = useState(customer?.status ?? 'prospect')
  const [reason, setReason] = useState('')
  const [owner, setOwner] = useState(customer?.accountOwnerUid ?? '')
  const [terms, setTerms] = useState(customer?.termsLabel ?? '')
  const [feeOn, setFeeOn] = useState(customer?.deliveryFee?.enabled ?? false)
  const [feeAmount, setFeeAmount] = useState(centsToInput(customer?.deliveryFee?.amountCents ?? null))
  const [feeItem, setFeeItem] = useState(customer?.deliveryFee?.qboItemId ?? '')
  const [notes, setNotes] = useState(customer?.notes ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const office = users.filter((u) => (u.role === 'admin' || u.role === 'staff') && !u.disabled)
  const feeProducts =
    products.status === 'ready' ? products.data.filter((p) => p.kind === 'fee' && p.active && p.qboItemId) : []
  const statusChanged = customer !== undefined && status !== customer.status

  const submit = async () => {
    const amount = parseMoney(feeAmount)
    const input = {
      name,
      status,
      accountOwnerUid: owner || null,
      termsLabel: terms || null,
      deliveryFee: {
        enabled: feeOn,
        amountCents: amount.cents ?? (feeOn ? null : 0),
        qboItemId: feeItem || null,
      },
      notes: notes || null,
    }
    const checked = validateCustomerInput(input)
    const local = checked.ok ? {} : { ...checked.errors }
    if (amount.error && feeOn) local['deliveryFee.amountCents'] = amount.error
    setErrors(local)
    if (!checked.ok || Object.keys(local).length) return
    const res = await action.run({
      ...checked.value,
      ...(customer ? { customerId: customer.id } : {}),
      ...(statusChanged && reason.trim() ? { reason: reason.trim() } : {}),
    })
    if (res) onSaved(res.id)
  }

  const err = (k: string) => errors[k] ?? action.error?.fields[k]

  return (
    <SheetForm
      title={customer ? 'Edit customer' : 'Add customer'}
      submitLabel={customer ? 'Save changes' : 'Add customer'}
      onClose={onClose}
      onSubmit={() => void submit()}
      pending={action.pending}
      error={action.error}
    >
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} error={err('name')} autoComplete="organization" required />
      <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} error={err('status')}>
        {CUSTOMER_STATUSES.map((s) => (
          <option key={s} value={s}>
            {CUSTOMER_STATUS_LABELS[s]}
          </option>
        ))}
      </SelectField>
      {statusChanged ? (
        <TextField
          label="Reason for status change"
          optional
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          hint="Saved with the status change in the customer's activity."
          maxLength={500}
        />
      ) : null}
      <SelectField label="Account owner" optional value={owner} onChange={(e) => setOwner(e.target.value)} error={err('accountOwnerUid')}>
        <option value="">No owner</option>
        {owner && !office.some((u) => u.uid === owner) ? <option value={owner}>{userLabel(undefined, owner)}</option> : null}
        {office.map((u) => (
          <option key={u.uid} value={u.uid}>
            {userLabel(u, u.uid)}
          </option>
        ))}
      </SelectField>
      <TextField label="Terms" optional value={terms} onChange={(e) => setTerms(e.target.value)} placeholder="Net 30" error={err('termsLabel')} />

      <div className="stack stack--tight">
        <Toggle label="Charge a delivery fee" checked={feeOn} onChange={setFeeOn} hint="Added once to every order as its own line." />
        {feeOn ? (
          <div className="form-grid form-grid--2">
            <MoneyField label="Fee amount" value={feeAmount} onChange={setFeeAmount} error={err('deliveryFee.amountCents')} />
            {feeProducts.length > 0 ? (
              <SelectField label="Fee product" value={feeItem} onChange={(e) => setFeeItem(e.target.value)} error={err('deliveryFee.qboItemId')}>
                <option value="">Choose</option>
                {feeProducts.map((p) => (
                  <option key={p.id} value={p.qboItemId ?? ''}>
                    {p.name}
                  </option>
                ))}
              </SelectField>
            ) : (
              <p className="notice span-all">
                {products.status === 'loading'
                  ? 'Loading fee products.'
                  : 'No fee product yet. An admin can add one (kind Fee, with a QuickBooks item ID) under Settings, Products.'}
              </p>
            )}
          </div>
        ) : null}
      </div>

      <TextAreaField label="Notes" optional value={notes} onChange={(e) => setNotes(e.target.value)} error={err('notes')} maxLength={2000} />
    </SheetForm>
  )
}
