/** A whole-number stepper (0 or more) with large − / + buttons for gloved, one-handed use. */
import { useId } from 'react'

export function CountStepper({
  label,
  value,
  onChange,
  changed,
  max = 10_000,
}: {
  /** Accessible name, e.g. "Argon 300 delivered". */
  label: string
  value: number
  onChange: (v: number) => void
  /** Highlight a value that differs from the original (review screen). */
  changed?: boolean
  max?: number
}) {
  const id = useId()
  const set = (v: number) => onChange(Math.min(max, Math.max(0, Math.trunc(v) || 0)))
  return (
    <div className="stepper" role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} hidden>
        {label}
      </span>
      <button type="button" className="stepper__btn" aria-label={`Decrease ${label}`} onClick={() => set(value - 1)} disabled={value <= 0}>
        −
      </button>
      <input
        className={`field__input stepper__input${changed ? ' stepper__input--changed' : ''}`}
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={label}
        value={String(value)}
        onChange={(e) => set(Number(e.target.value.replace(/\D/g, '')))}
        onFocus={(e) => e.target.select()}
      />
      <button type="button" className="stepper__btn" aria-label={`Increase ${label}`} onClick={() => set(value + 1)} disabled={value >= max}>
        +
      </button>
    </div>
  )
}
