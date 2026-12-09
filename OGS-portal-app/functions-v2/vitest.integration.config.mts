import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Runs inside `firebase emulators:exec` (see the test:integration script),
// against the built lib/index.js loaded by the Functions emulator.
export default defineConfig({
  resolve: {
    alias: { '@ogs/shared': fileURLToPath(new URL('../packages/shared/src/index.ts', import.meta.url)) },
  },
  test: {
    include: ['test-integration/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    // Code imported in-process (the confirmation sweep) captures emails and
    // signs links with the emulator key, exactly like the Functions emulator.
    env: { FUNCTIONS_EMULATOR: 'true' },
  },
})
