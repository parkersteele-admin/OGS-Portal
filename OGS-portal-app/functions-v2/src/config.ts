/**
 * Secrets and fixed settings for the email + confirmation-link functions.
 *
 * Secrets (Secret Manager, project ogs-portal):
 *   RESEND_API_KEY        existing; the legacy codebase already uses it.
 *   V2_LINK_SIGNING_KEY   NEW: HMAC key for the Confirm / Request change links.
 *                         Create once before the first deploy of these functions:
 *                           openssl rand -base64 48 | firebase functions:secrets:set V2_LINK_SIGNING_KEY --data-file=- --project ogs-portal
 *
 * In the Functions emulator no secret is bound or read: emails are logged and
 * recorded in v2_messages instead of sent, and links are signed with a fixed
 * emulator-only key.
 */
import { defineSecret } from 'firebase-functions/params'

export const RESEND_API_KEY = defineSecret('RESEND_API_KEY')
export const LINK_SIGNING_KEY = defineSecret('V2_LINK_SIGNING_KEY')

export const IN_EMULATOR = process.env.FUNCTIONS_EMULATOR === 'true'

/** Bind these on every function that sends email or signs/verifies links. Empty in the emulator. */
export const EMAIL_SECRETS = IN_EMULATOR ? [] : [RESEND_API_KEY, LINK_SIGNING_KEY]

/** Exported for the integration tests, which sign links the emulator accepts. */
export const EMULATOR_LINK_KEY = 'emulator-only-link-signing-key-not-secret'

export function linkSigningKey(): string {
  if (IN_EMULATOR) return EMULATOR_LINK_KEY
  const key = LINK_SIGNING_KEY.value()
  if (!key) throw new Error('V2_LINK_SIGNING_KEY is not configured. Run: firebase functions:secrets:set V2_LINK_SIGNING_KEY')
  return key
}

/**
 * Public base URL of the v2 app. The Confirm / Request change buttons point at
 * `${PUBLIC_BASE_URL}/r`, which v2 Hosting rewrites to the orderLink function
 * (firebase.json). Change to https://app.ohiogassupply.com at cutover.
 */
export const PUBLIC_BASE_URL = process.env.V2_PUBLIC_BASE_URL ?? 'https://ogs-app-v2.web.app'

/** The same sender the legacy app uses (the domain is verified in Resend for it). */
export const EMAIL_FROM = 'Ohio Gas Supply <noreply@ohiogassupply.com>'
/** Customer replies and change-request fallbacks go to dispatch (the legacy dispatch inbox). */
export const DISPATCH_EMAIL = 'dispatch@ohiogassupply.com'
