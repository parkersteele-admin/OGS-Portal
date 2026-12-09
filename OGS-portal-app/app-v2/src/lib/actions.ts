/**
 * Running a callable from a form: pending state, a readable error with
 * per-field messages, and a requestId that is reused on retry (so a retry
 * after a dropped connection is never applied twice) and renewed after the
 * server definitely rejected the request.
 */
import { useCallback, useState } from 'react'
import { newRequestId } from './functions'

export type ActionError = { message: string; fields: Record<string, string>; code: string }

/** Network-ish failures: the call may have been applied, so keep the requestId. */
const MAYBE_APPLIED = new Set(['unavailable', 'deadline-exceeded', 'internal', 'unknown', 'cancelled'])

export function toActionError(error: unknown): ActionError {
  const e = error as { code?: string; message?: string; details?: { fields?: Record<string, string> } }
  const code = (e?.code ?? 'unknown').replace(/^functions\//, '')
  const fields = e?.details?.fields ?? {}
  let message = e?.message ?? 'Something went wrong.'
  // Server messages for field errors look like "name: Required."; show the field text instead.
  if (Object.keys(fields).length > 0) message = 'Check the highlighted fields.'
  if (code === 'unavailable') message = 'Could not reach the server. Check your connection and try again.'
  if (code === 'permission-denied') message = e?.message ?? 'Your role does not allow this.'
  return { message, fields, code }
}

export function useAction<Req extends { requestId: string }, R>(fn: (input: Req) => Promise<R>) {
  const [requestId, setRequestId] = useState(newRequestId)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ActionError | null>(null)

  const run = useCallback(
    async (input: Omit<Req, 'requestId'>): Promise<R | null> => {
      setPending(true)
      setError(null)
      try {
        const result = await fn({ ...input, requestId } as Req)
        setRequestId(newRequestId())
        return result
      } catch (e) {
        const err = toActionError(e)
        if (!MAYBE_APPLIED.has(err.code)) setRequestId(newRequestId())
        setError(err)
        return null
      } finally {
        setPending(false)
      }
    },
    [fn, requestId],
  )

  return { run, pending, error, clearError: () => setError(null) }
}
