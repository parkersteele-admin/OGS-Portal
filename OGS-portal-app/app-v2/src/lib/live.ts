/**
 * Live Firestore reads for screens: subscribe with onSnapshot, expose
 * loading / error / ready, and a retry. The subscription restarts whenever
 * `key` changes; build() is only called inside the effect.
 */
import { useCallback, useEffect, useState } from 'react'
import type { DocumentReference, Query } from 'firebase/firestore'
import { firestoreClient, type FirestoreClient } from './firestore'

export type Live<T> =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; data: T }

type Keyed<T> = { key: string; value: Live<T> }

function useSubscription<T>(
  key: string | null,
  subscribe: (c: FirestoreClient, emit: (v: Live<T>) => void) => () => void,
): Live<T> & { retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const fullKey = key === null ? null : `${key}#${attempt}`
  const [state, setState] = useState<Keyed<T> | null>(null)

  useEffect(() => {
    if (fullKey === null) return
    let unsubscribe: (() => void) | undefined
    let cancelled = false
    const emit = (value: Live<T>) => {
      if (!cancelled) setState({ key: fullKey, value })
    }
    firestoreClient()
      .then((c) => {
        if (!cancelled) unsubscribe = subscribe(c, emit)
      })
      .catch((error: unknown) => emit({ status: 'error', error }))
    return () => {
      cancelled = true
      unsubscribe?.()
    }
    // subscribe is rebuilt every render; the key captures its inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullKey])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const value: Live<T> = fullKey !== null && state?.key === fullKey ? state.value : { status: 'loading' }
  return { ...value, retry }
}

/** Live query. Pass key=null to wait (e.g. until an id is known). */
export function useLiveQuery<T>(key: string | null, build: (c: FirestoreClient) => Query<T>) {
  return useSubscription<T[]>(key, (c, emit) =>
    c.fs.onSnapshot(
      build(c),
      (snap) => emit({ status: 'ready', data: snap.docs.map((d) => d.data()) }),
      (error) => emit({ status: 'error', error }),
    ),
  )
}

/** Live document; data is null when it does not exist. */
export function useLiveDoc<T>(key: string | null, build: (c: FirestoreClient) => DocumentReference<T>) {
  return useSubscription<T | null>(key, (c, emit) =>
    c.fs.onSnapshot(
      build(c),
      (snap) => emit({ status: 'ready', data: snap.exists() ? snap.data() : null }),
      (error) => emit({ status: 'error', error }),
    ),
  )
}
