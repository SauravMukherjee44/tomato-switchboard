import assert from 'node:assert/strict'
process.env.MODE = 'simulation'
process.env.DB_PATH = ':memory:'
process.env.EVAL_HOOKS_ENABLED = 'true'
process.env.FAST_SIM = 'false'
process.env.BENCHMARK = '1'
const { default: app } = await import('../server.js')
const server = app.listen(0, '127.0.0.1')
await new Promise((y) => server.once('listening', y))
const origin = 'http://127.0.0.1:' + server.address().port
const key = (
  await (
    await fetch(origin + '/api/eval/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rpm: 500, tokens: 500000 }),
    })
  ).json()
).api_key
async function stream() {
  const res = await fetch(origin + '/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + key,
    },
    body: JSON.stringify({
      model: 'auto',
      stream: true,
      messages: [{ role: 'user', content: 'Tell me about order status' }],
    }),
  })
  const body = await res.text()
  assert.ok(body.includes('[DONE]'))
  return JSON.parse(body.split('data: ').at(-2)).benchmark
}
try {
  const wave = () => Promise.all(Array.from({ length: 50 }, stream))
  await wave()
  const results = []
  for (let i = 0; i < 5; i++) results.push(...(await wave()))
  const p95 = (k) =>
    results.map((r) => r[k]).sort((a, b) => a - b)[
      Math.ceil(0.95 * results.length) - 1
    ]
  console.log(
    JSON.stringify({
      requests: results.length,
      peak: Math.max(...results.map((r) => r.concurrent)),
      p95_gateway_ms: p95('gateway'),
      p95_total_ms: p95('total'),
      p95_upstream_ms: p95('upstream'),
    }),
  )
} finally {
  server.close()
}
