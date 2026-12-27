import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
process.env.MODE = 'simulation'
process.env.FAST_SIM = 'true'
process.env.DB_PATH = ':memory:'
process.env.EVAL_HOOKS_ENABLED = 'true'
const { default: app } = await import('../server.js')
const { scrub } = await import('../lib/privacy.js')
const { circuit, health } = await import('../lib/gateway.js')
let base, server
before(async () => {
  server = app.listen(0, '127.0.0.1')
  await new Promise((y) => server.once('listening', y))
  base = 'http://127.0.0.1:' + server.address().port
})
after(() => server.close())
const request = (path, body, headers = {}) =>
  fetch(base + path, {
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
const team = async (body) =>
  (await (await request('/api/eval/team', body || {})).json()).api_key
const chat = (k, s = 'Hi', extra = {}, chaos = '') =>
  request(
    '/v1/chat/completions',
    { model: 'auto', messages: [{ role: 'user', content: s }], ...extra },
    {
      Authorization: 'Bearer ' + k,
      'X-Tomato-Chaos': 'fail-provider=' + chaos,
    },
  )
test('provider discovery, bearer auth, unknown model and both chaos directions', async () => {
  assert.deepEqual(
    (await (await request('/api/eval/providers')).json()).providers,
    ['groq', 'gemini'],
  )
  assert.equal((await chat('fake')).status, 401)
  const key = await team()
  assert.equal((await chat(key, 'Hi', { model: 'tomato-unknown' })).status, 200)
  for (const p of ['groq', 'gemini']) {
    const r = await chat(key, 'Hello', { model: p }, p)
    assert.equal(r.status, 200)
    assert.equal(
      r.headers.get('x-tomato-provider'),
      p === 'groq' ? 'gemini' : 'groq',
    )
  }
})
test('SSE chunks, tool call IDs and usage', async () => {
  for (const model of ['groq', 'gemini']) {
    const r = await chat(await team(), 'Refund T-1042', {
      model,
      stream: true,
      stream_options: { include_usage: true },
      tools: [
        {
          type: 'function',
          function: { name: 'lookup_order', parameters: { type: 'object' } },
        },
      ],
    })
    assert.match(r.headers.get('content-type'), /event-stream/)
    const events = (await r.text())
      .trim()
      .split('\n\n')
      .map((s) => s.slice(6))
    assert.equal(events.pop(), '[DONE]')
    const parts = events.map((x) => JSON.parse(x))
    assert.ok(parts.at(-1).usage.total_tokens)
    const call = parts[1].choices[0].delta.tool_calls[0]
    assert.ok(call.id)
    assert.equal(call.function.name, 'lookup_order')
    assert.equal(JSON.parse(call.function.arguments).order_id, 'T-1042')
  }
})
test('key RPM, zero budget, token allowance and topic denials', async () => {
  const key = await team({ rpm: 1 })
  assert.equal((await chat(key)).status, 200)
  assert.equal((await chat(key)).status, 429)
  for (const c of [{ budget_inr: 0 }, { tokens: 1 }])
    assert.equal((await chat(await team(c))).status, 429)
  assert.equal(
    (await chat(await team({ blocked_topics: ['gambling'] }), 'GAMBLING'))
      .status,
    403,
  )
})
test('redaction covers phone, Aadhaar, PAN, email in mixed script', () => {
  assert.equal(
    scrub(
      'फ़ोन ९८७६५ ४३२१०  ABCDE1234F demo@example.invalid आधार १२३४ ५६७८ ९०१२',
    ),
    'फ़ोन [PHONE]  [PAN] [EMAIL] आधार [AADHAAR]',
  )
  assert.equal(scrub('T-1042 +91 98765-43210'), 'T-1042 [PHONE]')
})
test('circuit opens, skips primary then closes after probe', async () => {
  const k = await team()
  for (let i = 0; i < 3; i++) circuit('groq', false)
  assert.ok(health.groq.until > Date.now())
  assert.equal(
    (await chat(k, 'Hi', { model: 'groq' })).headers.get('x-tomato-provider'),
    'gemini',
  )
  health.groq.until = 1
  assert.equal(
    (await chat(k, 'Hi', { model: 'groq' })).headers.get('x-tomato-provider'),
    'groq',
  )
  assert.equal(health.groq.failures, 0)
})
test('semantic FAQ hit, other tenant miss, personal requests bypass', async () => {
  const k = await team(),
    q = 'How long do refunds take?'
  assert.equal((await chat(k, q)).headers.get('x-cache'), 'miss')
  assert.equal(
    (await chat(k, 'How many days does a refund take?')).headers.get('x-cache'),
    'hit',
  )
  assert.equal((await chat(await team(), q)).headers.get('x-cache'), 'miss')
  assert.equal(
    (await chat(k, 'How long does my refund take?')).headers.get('x-cache'),
    'bypass',
  )
})
test('invalid schema output gets one repair then rejects', async () => {
  const r = await chat(await team(), 'Hello', {
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'sample',
        schema: { type: 'object', required: ['missing'] },
      },
    },
  })
  assert.equal(r.status, 422)
})
test('concurrent refund, confirmation loss and retries leave a unique payment', async () => {
  const s = await request('/ui/state'),
    h = { cookie: s.headers.get('set-cookie').split(';')[0] }
  const call = async (fault) =>
    (
      await request(
        '/ui/incident',
        { primary: 'groq', order: 'T-1042', fault },
        h,
      )
    ).json()
  const first = await call('lost')
  assert.equal(first.lost, true)
  for (const x of await Promise.all([call('outage'), call('outage')]))
    assert.equal(x.receipt.receipt, first.receipt.receipt)
  await request('/ui/reset', {}, h)
  const rows = await Promise.all([call('outage'), call('outage')])
  assert.equal(rows[0].receipt.receipt, rows[1].receipt.receipt)
  const state = await (await request('/ui/state', null, h)).json()
  assert.equal(state.refunds.length, 1)
  assert.equal(state.refunds[0].amount, 34900)
  assert.equal(JSON.stringify(state.traces).includes('98765'), false)
})
test('MCP discover and call a scoped reporting tool', async () => {
  const rpc = async (method, params) =>
    (
      await request(
        '/mcp',
        { jsonrpc: '2.0', id: 1, method, params },
        { accept: 'application/json, text/event-stream' },
      )
    ).json()
  assert.equal(
    (await rpc('tools/list', {})).result.tools[0].name,
    'top_spending_team',
  )
  assert.match(
    (await rpc('tools/call', { name: 'top_spending_team', arguments: {} }))
      .result.content[0].text,
    /No traffic/,
  )
})
test('paired outage replay uses two isolated ledgers and leaves customer state alone', async () => {
  const s = await request('/ui/state'),
    h = { cookie: s.headers.get('set-cookie').split(';')[0] }
  const runs = await (
    await request('/ui/replay', { primary: 'gemini' }, h)
  ).json()
  assert.deepEqual(
    runs.map((r) => [r.fallback, r.amount, r.count, r.retried]),
    [
      [false, 34900, 1, true],
      [true, 34900, 1, true],
    ],
  )
  assert.equal(
    (await (await request('/ui/state', null, h)).json()).refunds.length,
    0,
  )
})
test('all four evaluation cells finish with sixteen predictions each', async () => {
  const s = await request('/ui/state'),
    h = { cookie: s.headers.get('set-cookie').split(';')[0] }
  await request('/ui/eval', {}, h)
  for (let i = 0; i < 100; i++) {
    const data = await (await request('/ui/state', null, h)).json()
    if (data.progress === null) {
      assert.equal(data.report.length, 4)
      assert.ok(data.report.every((r) => r.cases.length === 16 && !r.errors))
      return
    }
    await new Promise((y) => setTimeout(y, 20))
  }
  assert.fail('eval timeout')
})
test('live log stream publishes ordered redacted events and a final receipt', async () => {
  const s = await request('/ui/state'),
    h = { cookie: s.headers.get('set-cookie').split(';')[0] }
  const r = await request(
    '/ui/incident/stream',
    { order: 'T-1042', fault: 'outage', primary: 'gemini' },
    h,
  )
  assert.match(r.headers.get('content-type'), /ndjson/)
  const raw = await r.text()
  assert.doesNotMatch(raw, /९८७६५|98765/)
  const lines = raw.trim().split('\n').map(JSON.parse)
  const seq = lines.map((x) => x.type)
  assert.ok(seq.indexOf('PRIVACY') < seq.indexOf('DISPATCH'))
  assert.ok(seq.indexOf('FAULT') > seq.indexOf('ORDER'))
  assert.equal(lines.at(-1).result.receipt.amount, 34900)
  assert.equal(lines.at(-1).result.steps.at(-1).provider, 'groq')
})
test('support chat checks selected order without creating a new refund', async () => {
  const s = await request('/ui/state'),
    h = { cookie: s.headers.get('set-cookie').split(';')[0] }
  const ask = async (order) =>
    (
      await request('/ui/support', { order, message: 'What is the status?' }, h)
    ).json()
  assert.equal((await ask('T-1043')).paid, true)
  assert.equal((await ask('T-1042')).paid, false)
  assert.equal((await ask('not-mine')).error.code, 400)
  assert.equal(
    (await (await request('/ui/state', null, h)).json()).refunds.length,
    0,
  )
  await request('/ui/incident', { order: 'T-1042', primary: 'groq' }, h)
  assert.equal((await ask('T-1042')).paid, true)
})

test('MCP client can list and call read-only tools, and a bearer key isolates teams', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { StreamableHTTPClientTransport } =
    await import('@modelcontextprotocol/sdk/client/streamableHttp.js')
  const cookie = (await request('/ui/state')).headers
    .get('set-cookie')
    .split(';')[0]
  const { api_key, id } = await (
    await request('/ui/team', { name: 'MCP sandbox' }, { cookie })
  ).json()
  const client = new Client({ name: 'unit', version: '1' })
  const headers = { authorization: 'Bearer ' + api_key, cookie }
  const endpoint = new URL(base + '/mcp')
  try {
    await client.connect(
      new StreamableHTTPClientTransport(endpoint, { requestInit: { headers } }),
    )
    const names = (await client.listTools()).tools.map((t) => t.name)
    assert.deepEqual(names.sort(), [
      'refund_status',
      'top_spending_team',
      'trace_summary',
    ])
    const read = async (name) =>
      JSON.parse(
        (await client.callTool({ name, arguments: {} })).content[0].text,
      )
    assert.equal((await read('trace_summary')).team, 'MCP sandbox')
    assert.equal((await read('refund_status')).payments, 0)
    await request(
      '/ui/incident',
      { order: 'T-1042', primary: 'groq' },
      { cookie },
    )
    assert.equal((await read('refund_status')).payments, 0)
    await request(
      '/ui/incident',
      { order: 'T-1042', primary: 'groq' },
      { cookie, 'x-team': id },
    )
    assert.equal((await read('refund_status')).amount_inr, 349)
    assert.equal((await read('trace_summary')).requests, 2)
    assert.equal(
      (await read('top_spending_team')).message,
      'No traffic yesterday',
    )
    await request('/ui/rotate', {}, { cookie, 'x-team': id })
    assert.equal((await request('/mcp', {}, { ...headers })).status, 401)
  } finally {
    await client.close()
  }
})

test('review, tracking and denied incidents cannot pay, eligible amounts come from fixtures', async () => {
  const session = await request('/ui/state')
  const headers = { cookie: session.headers.get('set-cookie').split(';')[0] }
  const check = async (order) =>
    (
      await request(
        '/ui/incident',
        { order, primary: 'gemini', fault: 'none' },
        headers,
      )
    ).json()
  for (const [order, decision] of Object.entries({
    'T-1049': 'In transit',
    'T-1044': 'Proof needed',
    'T-1050': 'Partial refund',
    'T-1056': 'Tracking only',
    'T-9999': 'Unavailable',
    'T-1048': 'Unavailable',
  })) {
    const result = await check(order)
    assert.equal(result.decision, decision)
    assert.equal(result.steps.length, 1)
    assert.equal(result.amount, 0)
  }
  assert.equal((await check('T-1043')).prior, true)
  const status = async () =>
    (await (await request('/ui/state', null, headers)).json()).refunds
  assert.equal((await status()).length, 0)
  assert.equal((await check('T-1053')).receipt.amount, 38150)
  assert.equal((await check('T-1053')).prior, true)
  assert.equal((await status()).length, 1)
})
