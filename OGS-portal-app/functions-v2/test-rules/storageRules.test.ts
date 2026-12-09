// Storage rules tests for the v2 block in ../../storage.rules.
// Run with the emulator (from functions-v2/):  npm run test:rules
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { afterAll, beforeAll, describe, it } from 'vitest'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-ogs-v2-rules',
    storage: { rules: readFileSync(resolve(__dirname, '../../storage.rules'), 'utf8') },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.storage().ref('ogs-portal/settings/company/logo/logo.png').put(new Uint8Array([0x89, 0x50]), { contentType: 'image/png' })
    await ctx.storage().ref('v2/orders/o1/delivery/r1-bol.jpg').put(new Uint8Array([0xff, 0xd8, 0xff]), { contentType: 'image/jpeg' })
  })
})

afterAll(async () => {
  await env?.cleanup()
})

const as = (uid: string, claims: Record<string, unknown>) => env.authenticatedContext(uid, claims).storage()
const PHOTO = 'v2/orders/o1/delivery/r1-bol.jpg'
const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])

describe('v2/orders/** (BOL photos, signatures): function-only', () => {
  const callers = {
    'appRole admin': () => as('u-admin', { appRole: 'admin' }),
    'appRole staff': () => as('u-staff', { appRole: 'staff' }),
    'appRole driver': () => as('u-driver', { appRole: 'driver' }),
    'legacy admin': () => as('u-legacy', { role: 'admin' }),
    'legacy driver': () => as('u-legacy-driver', { role: 'driver' }),
    anonymous: () => env.unauthenticatedContext().storage(),
  }
  for (const [name, storage] of Object.entries(callers)) {
    it(`${name}: cannot read, upload, overwrite or delete`, async () => {
      await assertFails(storage().ref(PHOTO).getDownloadURL())
      await assertFails(storage().ref(PHOTO).getMetadata())
      await assertFails(storage().ref('v2/orders/o1/delivery/new-bol.jpg').put(bytes, { contentType: 'image/jpeg' }))
      await assertFails(storage().ref(PHOTO).put(bytes, { contentType: 'image/jpeg' }))
      await assertFails(storage().ref(PHOTO).delete())
      await assertFails(storage().ref('v2/orders/o1/delivery').listAll())
    })
  }
})

describe('control: the real rules are loaded and legacy paths are unchanged', () => {
  it('a signed-in user still reads the legacy company logo', async () => {
    await assertSucceeds(as('u-any', { role: 'sales' }).ref('ogs-portal/settings/company/logo/logo.png').getMetadata())
  })
})
