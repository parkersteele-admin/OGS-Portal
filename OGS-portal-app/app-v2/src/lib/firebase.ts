/**
 * Firebase client bootstrap for the v2 app.
 *
 * Only firebase/app, firebase/app-check and firebase/auth load on the first
 * screen. Firestore and Functions are loaded on demand (see ./functions.ts and
 * add a matching ./firestore.ts when the first data screen lands) so they stay
 * out of the initial bundle.
 */
import { initializeApp, type FirebaseApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import {
  browserLocalPersistence,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth'
import { appCheckDebugToken, appCheckKey, configProblems, firebaseConfig, useEmulators } from './env'

export class ConfigError extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    super(problems.join('\n'))
    this.name = 'ConfigError'
    this.problems = problems
  }
}

type Firebase = { app: FirebaseApp; auth: Auth }
let instance: Firebase | null = null

declare global {
  // Read by the App Check SDK when present.
  var FIREBASE_APPCHECK_DEBUG_TOKEN: boolean | string | undefined
}

export function getFirebase(): Firebase {
  if (instance) return instance

  const problems = configProblems()
  if (problems.length > 0) throw new ConfigError(problems)

  const app = initializeApp(firebaseConfig)

  // App Check must initialise before any other Firebase service is used.
  if (appCheckKey) {
    if (import.meta.env.DEV) {
      globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN = appCheckDebugToken || true
    }
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(appCheckKey),
      isTokenAutoRefreshEnabled: true,
    })
  }

  // initializeAuth (rather than getAuth) skips the popup/redirect resolver,
  // which the email/password flow does not need. Smaller first bundle.
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  })

  if (useEmulators) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  }

  instance = { app, auth }
  return instance
}
