// Netlify function entry, staged by scripts/stage.js alongside the same app as localhost.
import { getStore } from '@netlify/blobs'
import { once } from 'node:events'
import app from '../runtime/server.js'
import { db, run, all, hash, id, pipe, createTeam } from '../runtime/lib/db.js'

import { shadows, rpm } from '../runtime/lib/gateway.js'
export const config = {
  path: ['/ui/*', '/mcp', '/healthz', '/api/eval/*', '/v1/*'],
}
const tables = [
  'teams',
  'prompts',
  'traces',
  'refunds',
  'cache',
  'evals',
  'usage',
]
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const json = (status, message) =>
  Response.json(
    { error: { code: status, message } },
    { status, headers: { 'Cache-Control': 'no-store' } },
  )
let server
const port = async () => {
  if (!server) {
    server = app.listen(0, '127.0.0.1')
    server.unref()
    await once(server, 'listening')
  }
  return server.address().port
}
export function hydrate(data) {
  rpm.clear()
  for (const [hash, hits] of Object.entries(data.requestTimes || {}))
    rpm.set(
      hash,
      hits.filter((n) => Date.now() - n < 60000),
    )
  for (const table of tables) {
    run('delete from ' + table)
    const rows = data[table] || []
    if (rows.length) {
      const insert = db.prepare(
        'insert into ' +
          table +
          ' values(' +
          Object.keys(rows[0])
            .map(() => '?')
            .join(',') +
          ')',
      )
      for (const row of rows) insert.run(...Object.values(row))
    }
  }
}
export function snapshot() {
  run('delete from cache where expiry<?', Date.now())
  return Object.fromEntries(
    tables.map((k) => [
      k,
      all(
        'select * from ' +
          k +
          (k === 'traces'
            ? ' order by time desc limit 500'
            : k === 'cache'
              ? ' order by expiry desc limit 120'
              : ''),
      ),
    ]),
  )
}
export async function acquire(store, key, readOnly) {
  const until = Date.now() + 16500
  do {
    const old = await store.getWithMetadata(key, { type: 'json' })
    const data = old?.data || {}
    if (readOnly && old) return { data }
    if (!data.lock || data.lock < Date.now()) {
      const result = await store.setJSON(
        key,
        { ...data, lock: Date.now() + 65000 },
        old ? { onlyIfMatch: old.etag } : { onlyIfNew: true },
      )
      if (result.modified) return { data, etag: result.etag }
    }
    await sleep(220 + Math.random() * 160)
  } while (Date.now() < until)
}
async function handle(req, ctx) {
  const path = new URL(req.url).pathname.replace(/\/$/, '').toLowerCase(),
    post = req.method === 'POST'
  if (!['GET', 'POST'].includes(req.method))
    return json(405, 'Unsupported method')
  if (!process.env.GEMINI_API_KEY || !process.env.GROQ_API_KEY)
    return json(503, 'Provider configuration missing')
  if (path === '/healthz')
    return Response.json({ ok: true, mode: process.env.MODE, storage: 'blobs' })
  if (
    path.startsWith('/api/eval/') &&
    process.env.EVAL_HOOKS_ENABLED !== 'true'
  )
    return json(404, 'Unavailable')
  if (path === '/api/eval/providers')
    return Response.json({ providers: ['groq', 'gemini'] })
  const origin = req.headers.get('origin')
  if (origin && new URL(origin).host !== new URL(req.url).host)
    return json(403, 'Origin mismatch')
  const store = getStore({ name: 'switchboard', consistency: 'strong' })
  // Throttle costly operations across cookie resets without storing raw addresses.
  if (
    post &&
    ['/ui/voice-token', '/ui/eval', '/api/eval/team'].includes(path)
  ) {
    const issue = path === '/api/eval/team'
    const voice = path.toLowerCase().includes('voice')
    const quota =
      'throttle-' +
      hash(
        (ctx.ip || 'anonymous') + (issue ? 'issue' : voice ? 'voice' : 'eval'),
      )
    const prev = await store.getWithMetadata(quota, { type: 'json' })
    const now = Date.now()
    const recent = (prev?.data || []).filter(
      (t) => now - t < (issue || voice ? 60000 : 3600000),
    )
    if (recent.length >= (issue ? 90 : voice ? 10 : 4))
      return json(429, 'Please try again later')
    const written = await store.setJSON(
      quota,
      [...recent, now],
      prev ? { onlyIfMatch: prev.etag } : { onlyIfNew: true },
    )
    if (!written.modified) return json(429, 'Please try again shortly')
  }
  const creating = path === '/api/eval/team'
  const auth = req.headers.get('authorization') || ''
  const cookie = req.headers
    .get('cookie')
    ?.match(/(?:^|; )tomato=([a-f0-9]{32})(?:;|$)/)?.[1]
  let ws = creating ? id() : cookie || id()
  const keyAccess = path.startsWith('/v1/') || (path === '/mcp' && !!auth)
  if (keyAccess) {
    const key = auth.match(/^Bearer (.+)$/i)?.[1]
    if (!key) return json(401, 'invalid_api_key')
    ws = await store.get('api-' + hash(key))
    if (!ws) return json(401, 'invalid_api_key')
  }
  const key = 'ws-' + ws
  const text = post ? await req.text() : undefined
  if (text?.length > 64000) return json(413, 'Request too large')
  const readOnly = !post && !!cookie
  const lease = await acquire(store, key, readOnly)
  if (!lease) return json(429, 'Workspace busy. Retry shortly.')
  const { data, etag } = lease
  let settled = false
  async function save() {
    if (settled || !etag) return
    settled = true
    if (shadows.size) await Promise.allSettled([...shadows])
    while (pipe.queued) await sleep(2)
    const rows = snapshot()
    const saved = await store.setJSON(
      key,
      {
        ...rows,
        requestTimes: Object.fromEntries(
          [...rpm].filter(([k]) => rows.teams.some((t) => t.keyhash === k)),
        ),
        limits: data.limits || {},
      },
      { onlyIfMatch: etag },
    )
    if (!saved.modified) throw Error('Workspace changed')
    const prior = new Set((data.teams || []).map((t) => t.keyhash))
    for (const row of rows.teams)
      if (!prior.has(row.keyhash)) await store.set('api-' + row.keyhash, ws)
  }
  try {
    hydrate(data)
    if (!data.teams?.length && !creating) createTeam(ws)
    if (post) {
      const limits = (data.limits ??= {})
      const now = Date.now()
      const group =
        path === '/ui/voice-token'
          ? 'voice'
          : path === '/ui/eval'
            ? 'eval'
            : path === '/ui/art'
              ? 'art'
              : 'requests'
      const hits = (limits[group] || []).filter((n) => n > now - 60000)
      if (hits.length >= { voice: 6, eval: 2, art: 2, requests: 180 }[group]) {
        await save()
        return json(429, 'Rate limit reached')
      }
      limits[group] = [...hits, now]
    }
    const t =
      data.teams?.find((x) => x.id === req.headers.get('x-team'))?.id ||
      data.teams?.[0]?.id
    if (post && /^\/ui\/eval\/?$/i.test(path)) {
      if (!t) {
        await save()
        return json(409, 'Open a workspace first')
      }
      const ticket = id()
      const current = await store.get('progress-' + t, { type: 'json' })
      if (!current || current.expires < Date.now()) {
        await store.setJSON('ticket-' + ticket, {
          key,
          t,
          expires: Date.now() + 60000,
        })
        await store.setJSON('progress-' + t, {
          n: 0,
          expires: Date.now() + 900000,
        })
        const job = await fetch(
          new URL(
            '/.netlify/functions/evaluate-background',
            process.env.URL || 'https://tomato-switchboard.netlify.app',
          ),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ticket }),
          },
        )
        if (!job.ok) {
          await store.delete('progress-' + t)
          await save()
          return json(503, 'Eval queue unavailable')
        }
      }
      await save()
      return Response.json({ ok: true }, { status: 202 })
    }
    const headers = {
      'Content-Type': 'application/json',
      cookie: 'tomato=' + ws,
      accept: req.headers.get('accept') || '*/*',
      authorization: auth,
    }
    for (const h of [
      'x-team',
      'x-tomato-chaos',
      'mcp-protocol-version',
      'mcp-session-id',
    ])
      if (req.headers.has(h)) headers[h] = req.headers.get(h)
    const result = await fetch('http://127.0.0.1:' + (await port()) + path, {
      method: req.method,
      body: text,
      headers,
    })
    const responseHeaders = new Headers({
      'Cache-Control': 'no-store, no-transform',
    })
    for (const h of [
      'content-type',
      'x-trace-id',
      'x-cache',
      'x-tomato-provider',
      'retry-after',
    ])
      if (result.headers.has(h)) responseHeaders.set(h, result.headers.get(h))
    if (!cookie && !creating && !keyAccess)
      responseHeaders.set(
        'Set-Cookie',
        'tomato=' +
          ws +
          '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=1209600',
      )
    if (creating) {
      // The evaluation endpoint generates a separate key. Attach its team to this isolated scope.
      run('update teams set workspace=?', ws)
    }
    const options = { status: result.status, headers: responseHeaders }
    if (result.headers.get('content-type')?.match(/event-stream|ndjson/)) {
      const reader = result.body.getReader()
      let cancelled = false
      return new Response(
        new ReadableStream({
          cancel() {
            cancelled = true
          },
          async start(controller) {
            try {
              for (;;) {
                const { done, value } = await reader.read()
                if (done) break
                if (!cancelled) controller.enqueue(value)
              }
              await save()
              if (!cancelled) controller.close()
            } catch (e) {
              await save()
              if (!cancelled) controller.error(e)
            }
          },
        }),
        options,
      )
    }
    if (path === '/ui/state' && t && result.ok) {
      const body = await result.json()
      const progress = await store.get('progress-' + t, { type: 'json' })
      if (progress && progress.expires > Date.now()) body.progress = progress.n
      await save()
      return Response.json(body, options)
    }
    const body = await result.arrayBuffer()
    await save()
    return new Response(
      [204, 205, 304].includes(result.status) ? null : body,
      options,
    )
  } catch (e) {
    console.error(
      'Request failed',
      path,
      e.name,
      String(e.message).slice(0, 90),
    )
    if (!settled && etag)
      await store.setJSON(key, { ...data, lock: 0 }, { onlyIfMatch: etag })
    return json(503, 'Workspace storage unavailable')
  }
}
export default handle
