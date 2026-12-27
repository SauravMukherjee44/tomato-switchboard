// Exercise only a fresh sandbox on a deployment you control. No secret output.
import assert from 'node:assert/strict'
const base = new URL(process.argv[2] || 'http://127.0.0.1:4317')
assert.ok(['http:', 'https:'].includes(base.protocol))
assert.ok(!base.username && !base.password)
const origin = base.origin
const post = (path, body, headers = {}) =>
  fetch(origin + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  })
async function newTeam(config) {
  const response = await post('/api/eval/team', config)
  assert.equal(response.status, 200)
  const { api_key } = await response.json()
  assert.ok(api_key)
  return api_key
}
function chat(key, message = 'Say OK', extra = {}, headers = {}) {
  return post(
    '/v1/chat/completions',
    {
      model: 'auto',
      messages: [{ role: 'user', content: message }],
      ...extra,
    },
    { authorization: 'Bearer ' + key, ...headers },
  )
}
async function expectError(response, status, reason) {
  assert.equal(response.status, status)
  assert.equal((await response.json()).error.message, reason)
  console.log('PASS', status, reason)
}
const discovery = await fetch(origin + '/api/eval/providers')
assert.deepEqual((await discovery.json()).providers.sort(), ['gemini', 'groq'])
await expectError(await chat('bad'), 401, 'invalid_api_key')
const limited = await newTeam({ rpm: 1, blocked_topics: ['gambling'] })
await expectError(await chat(limited, 'gambling'), 403, 'blocked_topic')
await expectError(await chat(limited), 429, 'rpm_limit')
await expectError(
  await chat(await newTeam({ budget_inr: 0 })),
  429,
  'budget_exhausted',
)
await expectError(await chat(await newTeam({ tokens: 0 })), 429, 'token_limit')
const session = await fetch(origin + '/ui/state')
const cookie = session.headers.get('set-cookie').split(';')[0]
const state = await session.json()
const headers = { cookie, 'x-team': state.t }
const previous = (await (await post('/ui/rotate', {}, headers)).json()).api_key
assert.equal((await post('/ui/rotate', {}, headers)).status, 200)
await expectError(await chat(previous), 401, 'invalid_api_key')
if (process.argv.includes('--inference')) {
  const key = await newTeam({})
  for (const { p } of state.providers) {
    const other = state.providers.find((row) => row.p !== p)
    const response = await chat(
      key,
      'Say OK.',
      { model: p, stream: true, stream_options: { include_usage: true } },
      { 'x-tomato-chaos': 'fail-provider=' + p },
    )
    assert.equal(response.status, 200)
    assert.ok(
      response.headers.get('content-type')?.includes('text/event-stream'),
    )
    const frames = (await response.text())
      .trim()
      .split('\n')
      .filter((x) => x.startsWith('data: '))
      .map((s) => s.slice(6))
    assert.equal(frames.pop(), '[DONE]')
    const data = frames.map((line) => JSON.parse(line))
    assert.ok(data.some((x) => x.choices?.[0]?.delta?.content))
    assert.ok(data.some((x) => x.usage?.total_tokens > 0))
    assert.ok(data.some((x) => x.model?.includes(other.model)))
    console.log('PASS', p, 'outage →', other.p, 'stream, usage and terminator')
  }
}
