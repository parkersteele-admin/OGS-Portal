import { isRouteErrorResponse, useRouteError } from 'react-router'
import { ErrorState } from './states'

/** Router errorElement: catches render and chunk-load errors (e.g. stale deploy). */
export function RouteError() {
  const error = useRouteError()
  if (isRouteErrorResponse(error)) {
    return <ErrorState title={`${error.status} ${error.statusText}`} error={error.data} fullScreen />
  }
  const chunkFailed =
    error instanceof Error && /dynamically imported module|Importing a module script failed/i.test(error.message)
  return (
    <ErrorState
      fullScreen
      title={chunkFailed ? 'A new version is available' : 'Something went wrong'}
      error={chunkFailed ? 'Reload to get the latest version of the app.' : error}
      onRetry={() => window.location.reload()}
    />
  )
}
