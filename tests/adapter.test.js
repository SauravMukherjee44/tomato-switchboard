import test from 'node:test'
import assert from 'node:assert/strict'
process.env.MODE = 'live'
process.env.GROQ_MODEL = 'openai/gpt-oss-120b'
process.env.GROQ_RESERVE_ENABLED = 'true'
process.env.DB_PATH = ':memory:'
process.env.GROQ_API_KEY = 'dummy'
process.env.GEMINI_API_KEY = 'dummy'
const { gateway, health } = await import('../lib/gateway.js')
const { createTeam } = await import('../lib/db.js')
const t = createTeam('unit').id
const request = {
  model: 'groq',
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
      if (url.includes('groq.com')) return new Response('', { status })
      return reply('OK')
    })
    const { trace } = await gateway(t, request)
    assert.deepEqual(hosts, [
      'api.groq.com',
      'api.groq.com',
      'generativelanguage.googleapis.com',
    ])
    assert.equal(trace.tokens, 14)
    assert.equal(trace.fallback, true)
    ctx.mock.restoreAll()
  }
  assert.ok(health.groq.until > 0)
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
test('refund handoff sends verified facts without replaying foreign tool metadata', async (ctx) => {
  const { incident } = await import('../lib/agent.js')
  health.groq.until = 0
  const outbound = []
  ctx.mock.method(globalThis, 'fetch', async (url, { body }) => {
    const b = JSON.parse(body)
    outbound.push(b)
    return Response.json({
      model: b.model,
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            role: 'assistant',
            tool_calls: [
              {
                id: 'mock-call',
                type: 'function',
                extra_content: { private_data: 'provider-only' },
                function: {
                  name: b.tools[0].function.name,
                  arguments: '{"order_id":"T-1042"}',
                },
              },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 12, completion_tokens: 10, total_tokens: 22 },
    })
  })
  const result = await incident(createTeam('handoff').id, {
    primary: 'groq',
    fault: 'outage',
  })
  assert.deepEqual(
    result.steps.map((s) => s.provider),
    ['groq', 'gemini'],
  )
  assert.ok(result.steps[1].fallback)
  assert.match(outbound[1].messages[0].content, /"amount_paise":34900/)
  assert.doesNotMatch(
    JSON.stringify(outbound[1]),
    /provider-only|mock-call|९८७६५/,
  )
  assert.equal(result.receipt.amount, 34900)
})
test('provider tool replies end with the OpenAI tool finish reason in JSON and SSE', async (ctx) => {
  const { send } = await import('../lib/providers.js')
  const calls = [
    {
      id: 'call_123',
      type: 'function',
      function: { name: 'lookup_order', arguments: '{}' },
    },
  ]
  const event = (choices) => 'data: ' + JSON.stringify({ choices }) + '\n\n'
  ctx.mock.method(globalThis, 'fetch', async (_, opts) =>
    JSON.parse(opts.body).stream
      ? new Response(
          event([{ index: 0, delta: { tool_calls: calls } }]) +
            event([{ index: 0, delta: {}, finish_reason: 'stop' }]) +
            'data: [DONE]\n\n',
        )
      : Response.json({
          choices: [{ message: { tool_calls: calls }, finish_reason: 'stop' }],
        }),
  )
  const frames = []
  await send('gemini', request, (frame) => frames.push(frame))
  assert.equal(frames.at(-1).choices[0].finish_reason, 'tool_calls')
  assert.equal(
    (await send('gemini', request)).choices[0].finish_reason,
    'tool_calls',
  )
})

test('a Groq 429 reuses the one retry with the reserve model and its own tariff', async (ctx) => {
  const { price } = await import('../lib/providers.js')
  Object.assign(health.groq, { failures: 0, until: 0, probing: false })
  const seen = []
  ctx.mock.method(globalThis, 'fetch', async (url, { body }) => {
    const { model } = JSON.parse(body)
    seen.push(model)
    if (model === 'openai/gpt-oss-120b')
      return new Response('', { status: 429 })
    return Response.json({
      model,
      choices: [
        {
          message: { role: 'assistant', content: 'OK' },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 },
    })
  })
  const { trace } = await gateway(t, request)
  assert.deepEqual(seen, ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'])
  assert.equal(trace.attempts[0].reason, 'upstream 429')
  assert.equal(trace.model, seen[1])
  assert.equal(trace.cost, price('groq', 11, 3, seen[1]))
  assert.equal(trace.tokens, 14)
  assert.equal(trace.reserveAttempt, true)
})
test('pinned evaluation never switches Groq models, and a zero budget never contacts a provider', async (ctx) => {
  Object.assign(health.groq, { failures: 0, until: 0, probing: false })
  const seen = []
  ctx.mock.method(globalThis, 'fetch', async (url, { body }) => {
    seen.push(JSON.parse(body).model)
    return new Response('', { status: 429 })
  })
  await assert.rejects(
    gateway(t, request, { kind: 'eval', pin: 'groq' }),
    /no_healthy_provider/,
  )
  assert.deepEqual(seen, ['openai/gpt-oss-120b', 'openai/gpt-oss-120b'])
  const limited = createTeam('unit', { budget_inr: 0 })
  await assert.rejects(gateway(limited.id, request), /budget_exhausted/)
  assert.equal(seen.length, 2)
})
test('Hindi shortcut keeps the requested language even after an English receipt', async (ctx) => {
  const { support } = await import('../lib/support.js')
  ctx.mock.method(globalThis, 'fetch', async (url, { body }) => {
    assert.match(JSON.parse(body).messages[0].content, /ONLY in Hindi/)
    return reply('Your refund is being processed.')
  })
  const response = await support(t, {
    order: 'T-1043',
    message: 'मेरे पैसे कब मिलेंगे?',
    history: [{ role: 'assistant', content: 'Refund complete.' }],
  })
  assert.equal(response.source, 'Order policy')
  assert.match(response.answer, /कार्यदिवस/)
  assert.equal(response.paid, true)
})
