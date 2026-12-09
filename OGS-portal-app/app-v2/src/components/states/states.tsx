/**
 * Shared screen states. Every section uses these rather than ad-hoc markup:
 * LoadingState, ErrorState, EmptyState, OfflineBanner/OfflineState,
 * PermissionDenied.
 */
import type { ComponentType, ReactNode } from 'react'
import { AlertIcon, LockIcon, OfflineIcon } from '../../shell/icons'
import { useOnlineStatus } from './useOnlineStatus'
import './states.css'

type Action = { label: string; onClick: () => void; variant?: 'primary' | 'secondary' }

function Actions({ actions }: { actions: readonly Action[] | undefined }) {
  if (!actions || actions.length === 0) return null
  return (
    <div className="state__actions">
      {actions.map((a) => (
        <button
          key={a.label}
          type="button"
          className={a.variant === 'secondary' ? 'btn btn--secondary' : 'btn btn--primary'}
          onClick={a.onClick}
        >
          {a.label}
        </button>
      ))}
    </div>
  )
}

type StateProps = {
  icon?: ComponentType<{ className?: string }>
  title: string
  children?: ReactNode
  actions?: readonly Action[]
  tone?: 'neutral' | 'danger'
  /** Fill the viewport (used outside the app shell). */
  fullScreen?: boolean
  role?: 'alert' | 'status'
}

function StateFrame({ icon: Icon, title, children, actions, tone = 'neutral', fullScreen, role }: StateProps) {
  return (
    <section
      className={`state state--${tone}${fullScreen ? ' state--full' : ''}`}
      role={role}
      aria-labelledby="state-title"
    >
      {Icon ? (
        <div className="state__icon">
          <Icon />
        </div>
      ) : null}
      <h2 id="state-title" className="state__title">
        {title}
      </h2>
      {children ? <div className="state__body">{children}</div> : null}
      <Actions actions={actions} />
    </section>
  )
}

export function LoadingState({ label = 'Loading', fullScreen = false }: { label?: string; fullScreen?: boolean }) {
  if (fullScreen) {
    // Matches the inline boot screen in index.html so there is no flash.
    return (
      <div className="boot" role="status" aria-live="polite">
        <img src="/brand/ogs-logo-on-dark.svg" alt="Ohio Gas Supply" width="160" height="63" />
        <span className="boot__bar" />
        <span className="visually-hidden">{label}</span>
      </div>
    )
  }
  return (
    <div className="loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span className="loading__label">{label}</span>
    </div>
  )
}

export function ErrorState({
  title = 'Something went wrong',
  error,
  onRetry,
  fullScreen,
}: {
  title?: string
  error?: unknown
  onRetry?: () => void
  fullScreen?: boolean
}) {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : null
  return (
    <StateFrame
      icon={AlertIcon}
      title={title}
      tone="danger"
      role="alert"
      fullScreen={fullScreen ?? false}
      actions={onRetry ? [{ label: 'Try again', onClick: onRetry }] : []}
    >
      <p>{message ?? 'An unexpected error occurred. Try again, and contact an admin if it keeps happening.'}</p>
    </StateFrame>
  )
}

export function EmptyState({
  icon,
  title,
  children,
  actions,
}: {
  icon?: ComponentType<{ className?: string }>
  title: string
  children?: ReactNode
  actions?: readonly Action[]
}) {
  return (
    <StateFrame {...(icon ? { icon } : {})} title={title} {...(actions ? { actions } : {})}>
      {children}
    </StateFrame>
  )
}

export function PermissionDenied({
  title = 'No access',
  children,
  onRefresh,
  onSignOut,
  fullScreen,
}: {
  title?: string
  children?: ReactNode
  onRefresh?: () => void
  onSignOut?: () => void
  fullScreen?: boolean
}) {
  const actions: Action[] = []
  if (onRefresh) actions.push({ label: 'Check again', onClick: onRefresh })
  if (onSignOut) actions.push({ label: 'Sign out', onClick: onSignOut, variant: 'secondary' })
  return (
    <StateFrame icon={LockIcon} title={title} role="alert" fullScreen={fullScreen ?? false} actions={actions}>
      {children ?? <p>Your role does not include this section. Ask an admin if you need it.</p>}
    </StateFrame>
  )
}

export function OfflineState({ onRetry }: { onRetry?: () => void }) {
  return (
    <StateFrame
      icon={OfflineIcon}
      title="You're offline"
      role="status"
      actions={onRetry ? [{ label: 'Try again', onClick: onRetry }] : []}
    >
      <p>Check your connection. This screen will work again once you're back online.</p>
    </StateFrame>
  )
}

/** Thin banner shown across the shell while the device is offline. */
export function OfflineBanner() {
  const online = useOnlineStatus()
  if (online) return null
  return (
    <div className="offline-banner" role="status" aria-live="polite">
      <OfflineIcon width={18} height={18} />
      <span>Offline. Changes can't be saved until you reconnect.</span>
    </div>
  )
}
