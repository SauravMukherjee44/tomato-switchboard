import Ajv from 'ajv'
import { hash, id, team, trace, db, run, get, all } from './db.js'
import {
  send,
  names,
  providers,
  price,
  error,
  chunk,
  live,
} from './providers.js'
import { sanitize, scrub } from './privacy.js'
import { embed } from './embedding.js'
export const shadows = new Set()
export const rpm = new Map()
const holds = new Map()
export const health = Object.fromEntries(
  names.map((p) => [p, { failures: 0, until: 0, latency: 0 }]),
)
const day = () => new Date().toISOString().slice(0, 10)
const delay = (ms) => new Promise((r) => setTimeout(r, ms))

function reserve(t, count, cost) {
  const a = team(t),
    h = holds.get(t) || { count: 0, cost: 0 }
  if (a.cost + h.cost + cost > a.c.budget_inr)
    throw error(429, 'budget_exhausted')
  if (a.tokens + h.count + count > a.c.tokens) throw error(429, 'token_limit')
  const total =
    (get('select cost from usage where day=?', day())?.cost || 0) +
    [...holds.values()].reduce((s, x) => s + x.cost, 0)
  if (live && total + cost > Number(process.env.MAX_DAILY_INR || 100))
    throw error(429, 'daily_limit')
  h.cost += cost
  h.count += count
  holds.set(t, h)
  return (n = 0, v = 0) => {
    h.cost -= cost
    h.count -= count
    if (!h.count) holds.delete(t)
    if (n)
      db.transaction(() => {
        run('update teams set tokens=tokens+?,cost=cost+? where id=?', n, v, t)
        run(
          'insert into usage values(?,?) on conflict(day) do update set cost=cost+excluded.cost',
          day(),
          v,
        )
      })()
  }
}
export function circuit(p, ok) {
  const h = health[p]
  h.probing = false
  if (ok) {
    h.failures = 0
    h.until = 0
  } else if (++h.failures >= 3) h.until = Date.now() + 30000
}
function rank(t, b, ctx) {
  const active = names.slice(),
    policy = t.c.policy
  const requested = active.find((p) =>
    [p, providers[p].model].includes(b.model),
  )
  const report =
    policy === 'quality' && get('select report from evals where team=?', t.id)
  const score = (p) =>
    policy === 'cheapest'
      ? price(
          p,
          Math.ceil(Buffer.byteLength(JSON.stringify(b.messages)) / 3),
          b.max_completion_tokens || b.max_tokens || 512,
        )
      : policy === 'quality'
        ? -(
            (report &&
              JSON.parse(report.report).find(
                (r) => r.provider === p && r.version === t.c.active,
              )?.correct) ||
            0
          )
        : health[p].latency || 500
  active.sort((a, b) => score(a) - score(b))
  const first = ctx.pin || requested || active[0]
  return ctx.pin ? [first] : [first, ...active.filter((p) => p !== first)]
}
async function cacheInfo(t, b, x, ctx) {
  const s = b.messages[0]?.content
  if (
    ctx.pin ||
    ctx.chaos ||
    ctx.parent ||
    b.messages.length !== 1 ||
    b.messages[0].role !== 'user' ||
    typeof s !== 'string' ||
    s.length > 400 ||
    x.redactions.length ||
    b.tools ||
    b.response_format ||
    b.stream ||
    /\d|\b(not|no|never|my|before|after|don't|cannot)\b/i.test(s) ||
    !t.c.ttl
  )
    return
  const intent =
    /refund/i.test(s) && /long|time|when|days|arrive|take/i.test(s)
      ? 'duration'
      : /refund/i.test(s) && /policy|eligible|eligibility/i.test(s)
        ? 'policy'
        : null
  if (!intent) return
  const fp = hash(
    JSON.stringify({
      ...b,
      live,
      models: names.map((p) => providers[p].model),
      messages: intent,
      version: t.c.active,
      policy: t.c.policy,
    }),
  )
  try {
    const vec = await Promise.race([
      embed(s),
      delay(2200).then(() => {
        throw Error()
      }),
    ])
    const entries = all(
      'select * from cache where team=? and fingerprint=? and expiry>? order by expiry desc limit 100',
      t.id,
      fp,
      Date.now(),
    )
    x.cache = 'miss'
    for (const e of entries) {
      const score = JSON.parse(e.vector).reduce((a, v, i) => a + v * vec[i], 0)
      x.similarity = Math.max(x.similarity || 0, score)
      if (score >= t.c.threshold) {
        x.cache = 'hit'
        return { answer: JSON.parse(e.body) }
      }
    }
    return { fp, vec }
  } catch {
    x.cache = 'embedding unavailable'
  }
}
export async function gateway(teamId, body, ctx = {}) {
  const t = team(teamId),
    x = {
      id: id(),
      team: teamId,
      time: Date.now(),
      route: t.c.policy,
      attempts: [],
      provider: null,
      tokens: 0,
      cost: 0,
      cache: 'bypass',
      status: 200,
      kind: ctx.kind || 'chat',
      parent: ctx.parent,
      version: ctx.version,
      arm: ctx.arm,
      live,
    }
  let started = false
  try {
    const bucket = (rpm.get(t.keyhash) || []).filter((n) => n > x.time - 60000)
    if (bucket.length >= t.c.rpm) throw error(429, 'rpm_limit')
    bucket.push(x.time)
    rpm.set(t.keyhash, bucket)
    if (!Array.isArray(body.messages) || !body.messages.length)
      throw error(400, 'invalid_messages')
    const found = new Set(),
      b = sanitize(body, found)
    x.redactions = [...found]
    ctx.log?.(
      'PRIVACY',
      found.size
        ? 'Masked ' + [...found].join(', ') + ' before routing'
        : 'No PII matches',
    )
    const text = JSON.stringify(b.messages).toLowerCase()
    if (t.c.blocked_topics.some((w) => text.includes(w.toLowerCase())))
      throw error(403, 'blocked_topic')
    const max = b.max_completion_tokens ?? b.max_tokens ?? 512
    if (!Number.isInteger(max) || max < 1 || max > 4096 || (b.n && b.n !== 1))
      throw error(400, 'invalid_limits')
    if (!b.max_completion_tokens) b.max_tokens = max
    if (b.max_tokens && b.max_completion_tokens)
      throw error(400, 'conflicting_limits')
    for (const k of Object.keys(b))
      if (
        ![
          'messages',
          'model',
          'tools',
          'tool_choice',
          'temperature',
          'top_p',
          'stream',
          'stream_options',
          'response_format',
          'max_tokens',
          'max_completion_tokens',
          'parallel_tool_calls',
          'stop',
        ].includes(k)
      )
        delete b[k]
    let validate
    if (b.response_format?.type === 'json_schema') {
      try {
        const schema = b.response_format.json_schema.schema
        if (JSON.stringify(schema).length > 8192) throw Error()
        validate = new Ajv({ strict: false, addUsedSchema: false }).compile(
          schema,
        )
      } catch {
        throw error(400, 'invalid_schema')
      }
    }
    const info = await cacheInfo(t, b, x, ctx)
    if (info?.answer) {
      x.provider = 'cache'
      return {
        result: {
          ...info.answer,
          id: 'chatcmpl-' + id(),
          usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        },
        trace: x,
      }
    }
    const stream =
      ctx.emit && b.stream && !validate
        ? (event) => {
            started = true
            ctx.emit(event)
          }
        : null
    const order = rank(t, b, ctx)
    ctx.log?.('ROUTE', order.join(' → ') + ' · cache ' + x.cache)
    let repair = false
    for (const p of order) {
      const h = health[p]
      if (ctx.chaos === p) {
        ctx.log?.('FAULT', p + ' · injected outage, switching provider')
        x.attempts.push({ p, reason: 'injected failure' })
        continue
      }
      if (h.until > Date.now() || h.probing) {
        ctx.log?.('SKIP', p + ' · circuit open')
        x.attempts.push({ p, reason: 'circuit open' })
        continue
      }
      let model = providers[p].model
      for (let attempt = 0; attempt < 2; attempt++) {
        const input = Buffer.byteLength(JSON.stringify(b)) + 32,
          release = reserve(t.id, input + max, price(p, input, max, model))
        if (h.until) h.probing = true
        const start = Date.now(),
          a = { p, model }
        ctx.log?.('DISPATCH', p + ' · ' + model + ' · attempt ' + (attempt + 1))
        x.attempts.push(a)
        let result
        try {
          const tick = performance.now()
          result = await send(p, b, stream, model)
          if (process.env.BENCHMARK) x.upstream = performance.now() - tick
        } catch (e) {
          release()
          a.reason = e.status ? 'upstream ' + e.status : 'timeout or network'
          ctx.log?.('ERROR', p + ' · ' + a.reason)
          a.ms = Date.now() - start
          if (
            started ||
            (e.status && e.status < 500 && e.status !== 429 && e.status !== 408)
          ) {
            h.probing = false
            throw error(502, 'upstream_rejected')
          }
          if (attempt === 0 && !h.probing && !repair) {
            // Spend the existing retry on a different model only for a provider 429.
            // Pinned tests, local budget denials and committed streams never switch models.
            if (
              e.status === 429 &&
              p === 'groq' &&
              model === 'openai/gpt-oss-120b' &&
              providers.groq.reserveModel &&
              !ctx.pin &&
              ctx.kind !== 'eval'
            ) {
              model = providers.groq.reserveModel
              x.reserveAttempt = true
              ctx.log?.('ROUTE', 'Groq rate limit · retrying with ' + model)
            }
            await delay(80 + Math.random() * 80)
            continue
          }
          circuit(p, false)
          if (repair) throw error(502, 'repair_failed')
          break
        }
        circuit(p, true)
        a.ms = Date.now() - start
        h.latency = Math.round(h.latency ? h.latency * 0.8 + a.ms * 0.2 : a.ms)
        x.provider = p
        x.model = result.model
        const u = result.usage
        a.input = u?.prompt_tokens ?? input
        a.output = u?.completion_tokens ?? max
        a.estimated = !u || !live
        a.tokens = u?.total_tokens ?? a.input + a.output
        a.cost = price(p, a.input, a.output, model)
        release(a.tokens, a.cost)
        ctx.log?.(
          'USAGE',
          p +
            ' · ' +
            a.ms +
            ' ms · ' +
            a.tokens +
            ' tokens · ₹' +
            a.cost.toFixed(5),
        )
        x.cost += a.cost
        x.tokens += a.tokens
        if (validate) {
          let valid = false
          try {
            valid = validate(JSON.parse(result.choices[0].message.content))
          } catch {}
          if (!valid) {
            if (repair) throw error(422, 'invalid_model_output')
            b.messages.push(
              {
                role: 'assistant',
                content: scrub(String(result.choices[0].message.content)),
              },
              {
                role: 'user',
                content:
                  'Repair your JSON to match the supplied schema. Only return valid JSON.',
              },
            )
            x.repair = repair = true
            attempt--
            continue
          }
          if (b.stream && ctx.emit) {
            ctx.emit(chunk(result, result.choices[0].message))
            ctx.emit(chunk(result, {}, 'stop'))
          }
        }
        if (
          info?.vec &&
          !x.reserveAttempt &&
          result.choices[0].finish_reason === 'stop' &&
          !result.choices[0].message.tool_calls
        ) {
          run(
            'insert into cache values(?,?,?,?,?)',
            t.id,
            info.fp,
            Date.now() + t.c.ttl * 1000,
            JSON.stringify(info.vec),
            JSON.stringify(sanitize(result, new Set())),
          )
        }
        if (
          t.c.shadow &&
          !ctx.pin &&
          !ctx.parent &&
          !b.tools &&
          !b.stream &&
          !found.size &&
          !ctx.chaos
        ) {
          const other = names.find((n) => n !== p)
          const task = new Promise((resolve) => setImmediate(resolve))
            .then(() =>
              gateway(t.id, b, {
                kind: 'shadow',
                pin: other,
                parent: x.id,
              }),
            )
            .catch(() => {})
          shadows.add(task)
          task.finally(() => shadows.delete(task))
        }
        return { result, trace: x }
      }
    }
    throw error(503, 'no_healthy_provider')
  } catch (e) {
    x.status = e.status || 500
    x.error = e.status ? e.message : 'internal_error'
    e.trace = x
    throw e
  } finally {
    x.ms = Date.now() - x.time
    x.fallback = new Set(x.attempts.map((a) => a.p)).size > 1
    trace(x)
  }
}
