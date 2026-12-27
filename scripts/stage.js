// Package just the runtime modules. Never copy a local key, database or Git metadata.
import {
  mkdirSync,
  copyFileSync,
  cpSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from 'node:fs'
const out = '.stage'
mkdirSync(out + '/runtime/lib', { recursive: true })
mkdirSync(out + '/functions', { recursive: true })
cpSync('public', out + '/web', { recursive: true })
for (const name of ['inter', 'plus-jakarta-sans']) {
  const path =
    '@fontsource-variable/' +
    name +
    '/files/' +
    name +
    '-latin-wght-normal.woff2'
  mkdirSync(out + '/web/fonts/' + name + '/files', { recursive: true })
  copyFileSync(
    'node_modules/' + path,
    out + '/web/fonts/' + path.split('/').slice(1).join('/'),
  )
}
mkdirSync(out + '/web/icons', { recursive: true })
copyFileSync(
  'node_modules/lucide/dist/umd/lucide.min.js',
  out + '/web/icons/lucide.min.js',
)
for (const f of [
  'server.js',
  ...readdirSync('lib')
    .filter(
      (n) =>
        n.endsWith('.js') &&
        !['trace-writer.js', 'warm.js', 'embedding.js'].includes(n),
    )
    .map((n) => 'lib/' + n),
]) {
  let s = readFileSync(f, 'utf8')
  if (f === 'lib/db.js')
    s = s
      .replace("'better-sqlite3'", "'./hosted-db.js'")
      .replace("mkdirSync('data', { recursive: true })", '')
      .replace("process.env.DB_PATH || 'data/tomato.sqlite'", "':memory:'")
  if (f === 'lib/gateway.js')
    s = s.replace("'./embedding.js'", "'./hosted-embedding.js'")
  if (f === 'lib/orders.js')
    s = s.replace(
      "new URL('../refund-evals.json', import.meta.url)",
      "'refund-evals.json'",
    )
  if (f === 'server.js')
    s = s.split("if (process.argv[1]?.endsWith('/server.js'))")[0]
  writeFileSync(out + '/runtime/' + f, s)
}
copyFileSync('netlify/functions/gateway.mjs', out + '/functions/gateway.mjs')
copyFileSync(
  'netlify/functions/evaluate-background.mjs',
  out + '/functions/evaluate-background.mjs',
)
