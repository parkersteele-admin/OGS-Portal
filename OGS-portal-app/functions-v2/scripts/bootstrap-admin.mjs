#!/usr/bin/env node
/**
 * One-time bootstrap: grant appRole=admin to a user by email.
 * setUserRole is admin-only, so the very first admin has to be created here.
 *
 * Merges claims (never overwrites). Uses Application Default Credentials:
 *   gcloud auth application-default login
 *   GOOGLE_CLOUD_PROJECT=ogs-portal node scripts/bootstrap-admin.mjs someone@example.com --dry-run
 *   GOOGLE_CLOUD_PROJECT=ogs-portal node scripts/bootstrap-admin.mjs someone@example.com
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const email = args.find((a) => !a.startsWith('--'))
if (!email) {
  console.error('Usage: node scripts/bootstrap-admin.mjs <email> [--dry-run]')
  process.exit(1)
}
const projectId = process.env.GOOGLE_CLOUD_PROJECT
if (!projectId) {
  console.error('Set GOOGLE_CLOUD_PROJECT (e.g. ogs-portal).')
  process.exit(1)
}

initializeApp({
  ...(process.env.FIREBASE_AUTH_EMULATOR_HOST ? {} : { credential: applicationDefault() }),
  projectId,
})
const auth = getAuth()
const user = await auth.getUserByEmail(email.toLowerCase())
const before = user.customClaims ?? {}
const after = { ...before, appRole: 'admin' }

console.log(`Project: ${projectId}${process.env.FIREBASE_AUTH_EMULATOR_HOST ? ' [AUTH EMULATOR]' : ''}`)
console.log(`User:    ${user.uid} <${user.email}>`)
console.log('Before: ', JSON.stringify(before))
console.log('After:  ', JSON.stringify(after))

if (dryRun) {
  console.log('Dry run: nothing written.')
} else {
  await auth.setCustomUserClaims(user.uid, after)
  console.log('Done. The user must sign out and back in (or tap "Refresh access").')
}
