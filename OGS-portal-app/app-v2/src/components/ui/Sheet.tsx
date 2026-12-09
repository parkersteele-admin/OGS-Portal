/**
 * Modal form sheet on a native <dialog>: focus is trapped and Escape closes
 * it. Phone: full-width sheet from the bottom. Desktop: centred panel.
 * Mount it to open it; unmount (via onClose) to close it.
 */
import { useEffect, useRef, type FormEvent, type ReactNode } from 'react'
import type { ActionError } from '../../lib/actions'
import { CloseIcon } from '../../shell/icons'
import { FormError } from './fields'

export function SheetForm({
  title,
  onClose,
  onSubmit,
  submitLabel,
  pending,
  error,
  children,
  secondary,
}: {
  title: string
  onClose: () => void
  onSubmit: () => void
  submitLabel: string
  pending: boolean
  error: ActionError | null
  children: ReactNode
  /** Extra action shown left of Cancel (e.g. Remove). */
  secondary?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!pending) onSubmit()
  }

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="sheet-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!pending) onClose()
      }}
    >
      <form className="sheet__form" onSubmit={submit} noValidate>
        <header className="sheet__header">
          <h2 id="sheet-title" className="sheet__title">
            {title}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} disabled={pending} aria-label="Close">
            <CloseIcon />
          </button>
        </header>
        <div className="sheet__body">
          <FormError error={error} />
          {children}
        </div>
        <footer className="sheet__footer">
          {secondary}
          <button type="button" className="btn btn--secondary" onClick={onClose} disabled={pending}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={pending}>
            {pending ? 'Saving' : submitLabel}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
