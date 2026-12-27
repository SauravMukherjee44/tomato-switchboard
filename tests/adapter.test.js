import test from 'node:test'
import assert from 'node:assert/strict'
process.env.MODE = 'live'
process.env.DB_PATH = ':memory:'
process.env.OPENAI_API_KEY = 'dummy'
process.env.GEMINI_API_KEY = 'dummy'
const { gateway, health } = await import('../lib/gateway.js')
const { createTeam } = await import('../lib/db.js')
const t = createTeam('unit').id
const request = {
  model: 'openai',
  messages: [{ role: 'user', content: 'मेरा फ़ोन ९८७६५ ४३२१० है।' }],
}
const reply = (content) =>
  Response.json({
    model: 'model',
    choices: [
      { message: { role: 'assistant', content }, finish_reason: 'stop' },
    ],
    usage: { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 },
  })
test('outbound requests are masked across retries and attempts are accounted', async (ctx) => {
  for (const status of [429, 503, 408]) {
    const hosts = []
    ctx.mock.method(globalThis, 'fetch', async (url, { body }) => {
      hosts.push(new URL(url).hostname)
      assert.ok(body.includes('[PHONE]'))
      assert.ok(!body.includes('९८७६५'))
      if (url.includes('openai.com')) return new Response('', { status })
      return reply('OK')
    })
    const { trace } = await gateway(t, request)
    assert.deepEqual(hosts, [
      'api.openai.com',
      'api.openai.com',
      'generativelanguage.googleapis.com',
    ])
    assert.equal(trace.tokens, 14)
    assert.equal(trace.fallback, true)
    ctx.mock.restoreAll()
  }
  assert.ok(health.openai.until > 0)
})
test('schema repair is validated and charged for both completions', async (ctx) => {
  let n = 0
  ctx.mock.method(globalThis, 'fetch', async () =>
    reply(++n === 1 ? 'bad' : '{"approved":true}'),
  )
  const { trace } = await gateway(t, {
    ...request,
    model: 'gemini',
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'result',
        schema: { type: 'object', required: ['approved'] },
      },
    },
  })
  assert.equal(n, 2)
  assert.equal(trace.repair, true)
  assert.equal(trace.tokens, 28)
})
