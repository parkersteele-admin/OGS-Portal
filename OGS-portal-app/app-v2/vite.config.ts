/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

const REQUIRED_IN_CI = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_APPCHECK_KEY',
] as const

export default defineConfig(({ command, mode }) => {
  // Deploy builds (CI, production mode) must never ship without config or App Check.
  if (command === 'build' && mode === 'production' && process.env.CI === 'true') {
    const env = loadEnv(mode, process.cwd(), 'VITE_')
    const missing = REQUIRED_IN_CI.filter((key) => !env[key])
    if (missing.length > 0) {
      throw new Error(`v2 production build is missing: ${missing.join(', ')}`)
    }
  }

  return {
    plugins: [react()],
    resolve: {
      // Types, converters and pure domain rules shared with functions-v2.
      alias: { '@ogs/shared': fileURLToPath(new URL('../packages/shared/src/index.ts', import.meta.url)) },
    },
    define: {
      __APP_VERSION__: JSON.stringify(
        process.env.GITHUB_SHA ? `${pkg.version}+${process.env.GITHUB_SHA.slice(0, 7)}` : pkg.version,
      ),
    },
    server: { port: 5174, strictPort: true },
    preview: { port: 4174 },
    build: {
      target: 'es2022',
      sourcemap: true,
      // firebase-firestore (~560 kB, 165 kB gzip) is the full SDK, needed for live
      // onSnapshot; it loads only when a data screen opens, never on the first screen.
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          // Long-lived vendor chunks: app deploys do not bust their cache on warm loads.
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined
            // Firestore and Functions load on demand (lib/firestore.ts, lib/functions.ts), so
            // keep them out of the first-screen chunk (app + App Check + Auth).
            if (/\/@firebase\/(firestore|webchannel-wrapper)\//.test(id) || id.includes('/firebase/firestore/')) return 'firebase-firestore'
            if (id.includes('/@firebase/functions/') || id.includes('/firebase/functions/')) return 'firebase-functions'
            if (id.includes('/firebase/') || id.includes('/@firebase/')) return 'firebase'
            if (/\/node_modules\/(react|react-dom|react-router|scheduler)\//.test(id)) return 'react'
            return undefined
          },
        },
      },
    },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts'],
    },
  }
})
