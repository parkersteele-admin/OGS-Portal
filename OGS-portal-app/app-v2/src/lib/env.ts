/** Typed, validated view of the Vite env. Fails loudly on a misconfigured build. */
const raw = import.meta.env

export const appEnv = raw.VITE_APP_ENV ?? (raw.PROD ? 'production' : 'development')
export const useEmulators = raw.VITE_USE_EMULATORS === 'true'

export const firebaseConfig = {
  apiKey: raw.VITE_FIREBASE_API_KEY ?? '',
  authDomain: raw.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: raw.VITE_FIREBASE_PROJECT_ID ?? '',
  storageBucket: raw.VITE_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: raw.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: raw.VITE_FIREBASE_APP_ID ?? '',
}

export const appCheckKey = raw.VITE_APPCHECK_KEY ?? ''
export const appCheckDebugToken = raw.VITE_APPCHECK_DEBUG_TOKEN ?? ''

/** Returns a list of problems; empty means the config is usable. */
export function configProblems(): string[] {
  const problems: string[] = []
  for (const [key, value] of Object.entries(firebaseConfig)) {
    if (!value) problems.push(`Missing Firebase config: ${key}`)
  }
  // App Check is mandatory outside local development and the emulators.
  if (!useEmulators && raw.PROD && !appCheckKey) {
    problems.push('Missing VITE_APPCHECK_KEY (reCAPTCHA Enterprise site key)')
  }
  return problems
}
