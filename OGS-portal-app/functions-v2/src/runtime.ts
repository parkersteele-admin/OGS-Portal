/**
 * Global options for every v2 function. EVERY module that defines a function
 * must `import './runtime'` (or '../runtime') as its FIRST import, so these
 * options are applied before the function is defined, whatever order the
 * bundler evaluates modules in. src/region.test.ts fails if any exported
 * function is not in us-east5.
 *
 * us-east5 = the Firestore database's region. All legacy functions are in
 * us-central1; identity is region + name, so v2 names can't collide with them.
 */
import { setGlobalOptions } from 'firebase-functions/v2'

export const V2_REGION = 'us-east5'
setGlobalOptions({ region: V2_REGION })

/**
 * App Check is enforced in every deployed environment. The Functions emulator
 * sets FUNCTIONS_EMULATOR=true and the app has no App Check token in emulator
 * mode, so enforcement is skipped only there.
 */
export const ENFORCE_APP_CHECK = process.env.FUNCTIONS_EMULATOR !== 'true'
