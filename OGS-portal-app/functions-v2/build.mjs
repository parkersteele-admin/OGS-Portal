// Bundles src/index.ts (and the @ogs/shared code it imports) into lib/index.js.
// Cloud Functions uploads only this folder, so shared code must be inlined.
// Runtime dependencies (package.json "dependencies") stay external and are
// installed by Cloud Build as usual.
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

rmSync(new URL('./lib', import.meta.url), { recursive: true, force: true })

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  tsconfig: 'tsconfig.json', // resolves the @ogs/shared path alias
  external: Object.keys(pkg.dependencies ?? {}).flatMap((d) => [d, `${d}/*`]),
  logLevel: 'warning',
})
