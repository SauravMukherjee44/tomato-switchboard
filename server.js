import {catalog} from './lib/orders.js'
import { art } from './lib/art.js'
import express from 'express'
import { connectVoice, mintVoice } from './lib/live.js'
import { support } from './lib/support.js'
import {
  pipe,
  db,
  all,
  get,
  run,
  id,
  team,
  hash,
  history,
  createTeam,
} from './lib/db.js'
import { gateway, health } from './lib/gateway.js'
import { providers, names, live, error } from './lib/providers.js'
import { incident, evaluate, jobs, replay } from './lib/agent.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
const app = express()
if (live && names.some((p) => !providers[p].key))
  throw Error('Live mode needs both GROQ_API_KEY and GEMINI_API_KEY')
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data:; connect-src 'self' wss://generativelanguage.googleapis.com; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  })
  next()
})
app.disable('x-powered-by')
let activeStreams = 0
if (process.env.BENCHMARK === '1' && !live)
  app.use('/v1/chat/completions', (req, res, next) => {
    req.start = performance.now()
    req.concurrent = ++activeStreams
    res.on('close', () => activeStreams--)
    next()
  })
app.use(express.json({ limit: '64kb' }))
app.use(express.static('public'))
app.use('/icons', express.static('node_modules/lucide/dist/umd'))
app.use('/fonts', express.static('node_modules/@fontsource-variable'))
app.get('/healthz', (req, res) =>
  res.json({ ok: true, mode: live ? 'live' : 'simulation' }),
)
const config = (b) => {
  const c = {}
  for (const [k, min, max] of [
    ['rpm', 0, 500],
    ['budget_inr', 0, 10000],
    ['tokens', 0, 10000000],
    ['ttl', 0, 86400],
    ['threshold', 0, 1],
  ]) {
    if (b[k] !== undefined) {
      if (!Number.isFinite(b[k]) || b[k] < min || b[k] > max)
        throw error(400, 'invalid_' + k)
      c[k] = b[k]
    }
  }
  if (b.blocked_topics !== undefined) {
    if (
      !Array.isArray(b.blocked_topics) ||
      !b.blocked_topics.every((w) => typeof w === 'string' && w.length)
    )
      throw error(400, 'invalid_topics')
    c.blocked_topics = b.blocked_topics
  }
  if (typeof b.name === 'string' && b.name.trim())
    c.name = b.name.trim().slice(0, 42)
  if (['quality', 'fastest', 'cheapest'].includes(b.policy)) c.policy = b.policy
  for (const k of ['ab', 'shadow']) if (typeof b[k] === 'boolean') c[k] = b[k]
  return c
}
if (process.env.EVAL_HOOKS_ENABLED === 'true') {
  app.get('/api/eval/providers', (req, res) => res.json({ providers: names }))
  app.post('/api/eval/team', (req, res) =>
    res.json({ api_key: createTeam(id(), config(req.body || {})).api_key }),
  )
}
app.post('/v1/chat/completions', async (req, res) => {
  const key = req.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  const t = key && get('select id from teams where keyhash=?', hash(key))
  if (!t) throw error(401, 'invalid_api_key')
  const chaos = req.get('X-Tomato-Chaos')?.match(/^fail-provider=(\w+)$/)?.[1]
  const emit = (data) => {
    if (!res.headersSent)
      res.set({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
      })
    res.write('data: ' + JSON.stringify(data) + '\n\n')
  }
  const { result, trace } = await gateway(t.id, req.body, { chaos, emit })
  if (req.body.stream) {
    if (req.body.stream_options?.include_usage)
      emit({
        id: result.id,
        created: result.created,
        model: result.model,
        usage: result.usage,
        object: 'chat.completion.chunk',
        choices: [],
      })
    if (req.start) {
      const total = performance.now() - req.start
      emit({
        benchmark: {
          total,
          upstream: trace.upstream,
          gateway: total - trace.upstream,
          concurrent: req.concurrent,
        },
      })
    }
    res.end('data: [DONE]\n\n')
  } else
    res
      .set({
        'X-Trace-Id': trace.id,
        'X-Tomato-Provider': trace.provider,
        'X-Cache': trace.cache,
      })
      .json(result)
})
app.use(['/ui', '/mcp'], (req, res, next) => {
  if (
    req.method === 'POST' &&
    req.get('origin') &&
    new URL(req.get('origin')).host !== req.get('host')
  )
    throw error(403, 'origin_mismatch')
  // A team key must never inherit another team's browser session.
  if (req.baseUrl === '/mcp' && req.get('authorization')) {
    const key = req.get('authorization').match(/^Bearer (.+)$/i)?.[1]
    const t =
      key &&
      get('select id,config,cost,tokens from teams where keyhash=?', hash(key))
    if (!t) throw error(401, 'invalid_api_key')
    req.teams = [{ ...t, config: JSON.parse(t.config) }]
    req.t = t.id
    res.set('Cache-Control', 'no-store')
    return next()
  }
  let ws = req.get('cookie')?.match(/(?:^|; )tomato=([a-f0-9]{32})(?:;|$)/)?.[1]
  if (!ws) {
    ws = id()
    res.cookie('tomato', ws, {
      httpOnly: true,
      sameSite: 'strict',
      maxAge: 86400000 * 14,
    })
  }
  let teams = all(
    'select id,config,cost,tokens from teams where workspace=?',
    ws,
  )
  if (!teams.length) {
    createTeam(ws)
    teams = all('select id,config,cost,tokens from teams where workspace=?', ws)
  }
  req.ws = ws
  req.teams = teams.map((r) => ({ ...r, config: JSON.parse(r.config) }))
  req.t = teams.find((r) => r.id === req.get('x-team'))?.id || teams[0].id
  res.set('Cache-Control', 'no-store')
  next()
})
app.get('/ui/state', (req, res) => {
  const t = req.t
  res.json({
    live,
    catalog,
    pipe,
    teams: req.teams,
    t,
    providers: names.map((p) => ({
      p,
      model: providers[p].model,
      ...health[p],
    })),
    traces: history(t),
    prompts: all('select version,content from prompts where team=?', t),
    report: JSON.parse(
      get('select report from evals where team=?', t)?.report || '[]',
    ),
    progress: jobs.get(t) ?? null,
    refunds: all('select * from refunds where team=?', t),
  })
})
app.post('/ui/team', (req, res) => {
  if (req.teams.length >= 40) throw error(409, 'workspace_limit')
  res.json(createTeam(req.ws, config(req.body)))
})
app.post('/ui/rotate', (req, res) => {
  const key = 'tm_' + id() + id()
  run('update teams set keyhash=? where id=?', hash(key), req.t)
  res.json({ api_key: key })
})
app.post('/ui/settings', (req, res) => {
  const c = { ...team(req.t).c, ...config(req.body) }
  if (
    req.body.active &&
    get(
      'select version from prompts where team=? and version=?',
      req.t,
      req.body.active,
    )
  )
    c.active = req.body.active
  run('update teams set config=? where id=?', JSON.stringify(c), req.t)
  res.json({ ok: true })
})
app.post('/ui/voice-token', async (req, res) => res.json(await mintVoice()))
app.post('/ui/art', async (req, res) => res.json(await art(req.t, req.body)))
app.post('/ui/support', async (req, res) =>
  res.json(await support(req.t, req.body)),
)
app.post('/ui/incident/stream', async (req, res) => {
  res.set({
    'Content-Type': 'application/x-ndjson',
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no',
  })
  res.flushHeaders()
  const send = (data) => {
    if (!res.destroyed) res.write(JSON.stringify(data) + '\n')
  }
  const log = (type, text) => send({ type, text, time: Date.now() })
  try {
    const opts = {
      order: req.body.order,
      primary: req.body.primary === 'groq' ? 'groq' : 'gemini',
      fault: req.body.fault,
    }
    const result = await incident(req.t, opts, req.t, log)
    log('DONE', 'Run complete · ' + result.parent.slice(0, 8))
    send({ result })
  } catch (e) {
    send({
      error: e.trace?.error || (e.status ? e.message : 'incident_failed'),
    })
  }
  res.end()
})
app.post('/ui/incident', async (req, res) =>
  res.json(await incident(req.t, req.body)),
)
app.post('/ui/replay', async (req, res) =>
  res.json(
    await replay(req.t, req.body.primary === 'gemini' ? 'gemini' : 'groq'),
  ),
)
app.post('/ui/reset', (req, res) => {
  run('delete from refunds where team=?', req.t)
  res.json({ ok: true })
})
app.post('/ui/eval', (req, res) => {
  evaluate(req.t, live ? { groq: 5700, gemini: 6100 } : {}).catch(() =>
    console.error('Evaluation failed'),
  )
  res.status(202).json({ ok: true })
})
app.post('/ui/play', async (req, res) => {
  const { message, provider, chaos } = req.body
  if (typeof message !== 'string' || !message.trim())
    throw error(400, 'missing_message')
  res.json(
    await gateway(
      req.t,
      { model: provider, messages: [{ role: 'user', content: message }] },
      { chaos },
    ),
  )
})
app.post('/mcp', async (req, res) => {
  const server = new McpServer({ name: 'tomato', version: '1.0' })
  server.registerTool(
    'top_spending_team',
    {
      description: 'Highest spend visible to this session yesterday in IST',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const start =
        Math.floor((Date.now() + 19800000) / 86400000) * 86400000 - 19800000
      const rows = req.teams
        .map((t) => ({
          team: t.config.name,
          inr: get(
            "select sum(json_extract(body,'$.cost')) as n from traces where team=? and time>=? and time<?",
            t.id,
            start - 86400000,
            start,
          ).n,
        }))
        .filter((t) => t.inr !== null)
        .sort((a, b) => b.inr - a.inr)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              rows[0] || { message: 'No traffic yesterday' },
            ),
          },
        ],
      }
    },
  )
  const tool = (name, description, read) =>
    server.registerTool(
      name,
      {
        description,
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async () => ({
        content: [{ type: 'text', text: JSON.stringify(read()) }],
      }),
    )
  const selected = req.teams.find((t) => t.id === req.t)
  tool(
    'trace_summary',
    'Summarize up to 500 recent requests for the selected team over the last 24 hours.',
    () => {
      const rows = history(req.t).filter((t) => t.time >= Date.now() - 86400000)
      return {
        team: selected.config.name,
        period: '24h',
        requests: rows.length,
        errors: rows.filter((t) => t.status >= 400).length,
        fallbacks: rows.filter((t) => t.fallback).length,
        cache_hits: rows.filter((t) => t.cache === 'hit').length,
        estimated_inr: Number(rows.reduce((s, t) => s + t.cost, 0).toFixed(6)),
      }
    },
  )
  tool(
    'refund_status',
    'Check mock order T-1042 in this team’s ledger. No payment is issued.',
    () => {
      const row = get(
        'select amount from refunds where team=? and orderid=?',
        req.t,
        'T-1042',
      )
      return {
        team: selected.config.name,
        order: 'T-1042',
        mock: true,
        payments: row ? 1 : 0,
        amount_inr: row ? row.amount / 100 : 0,
      }
    },
  )
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  res.on('close', () => server.close())
  await server.connect(transport)
  await transport.handleRequest(req, res, req.body)
})
app.use((e, req, res, next) => {
  const status = e.status || 500
  const err = {
    error: {
      message:
        e.trace?.error || (e.status && !e.type ? e.message : 'invalid_request'),
      type: 'gateway_error',
      code: status,
    },
  }
  if (res.headersSent) return res.end('data: ' + JSON.stringify(err) + '\n\n')
  if (status === 429) res.set('Retry-After', '60')
  res.status(status).json(err)
})
export default app
if (process.argv[1]?.endsWith('/server.js'))
  connectVoice(
    app.listen(
      Number(process.env.PORT || 4317),
      process.env.HOST || '127.0.0.1',
      () => console.log('Tomato ready', live ? 'live' : 'simulation'),
    ),
  )
