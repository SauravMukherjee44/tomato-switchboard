// A random, one-use ticket lets only a job created by the gateway run here.
import { getStore } from '@netlify/blobs'
import { hydrate, snapshot, acquire } from './gateway.mjs'
import { evaluate, jobs } from '../runtime/lib/agent.js'
import { pipe } from '../runtime/lib/db.js'
const pause = (n) => new Promise((r) => setTimeout(r, n))
export default async function work(request) {
  const { ticket } = await request.json()
  if (!/^[0-9a-f]{32}$/.test(ticket)) return
  const store = getStore({ name: 'switchboard', consistency: 'strong' })
  const job = await store.getWithMetadata('ticket-' + ticket, { type: 'json' })
  if (!job || !job.data.key || job.data.expires < Date.now()) return
  const claim = await store.setJSON(
    'ticket-' + ticket,
    { claimed: true },
    { onlyIfMatch: job.etag },
  )
  if (!claim.modified) return
  const { key, t } = job.data
  const progressKey = 'progress-' + t
  let interval,
    pending = Promise.resolve()
  try {
    const data = await store.get(key, { type: 'json' })
    const before = data.teams.find((x) => x.id === t)
    if (!before) return
    hydrate(data)
    const jobPromise = evaluate(t, { groq: 5700, gemini: 6100 })
    interval = setInterval(() => {
      const n = jobs.get(t)
      if (n != null)
        pending = pending.then(() =>
          store
            .setJSON(progressKey, { n, expires: Date.now() + 900000 })
            .catch(() => {}),
        )
    }, 5000)
    await jobPromise
    clearInterval(interval)
    while (pipe.queued) await pause(5)
    const rows = snapshot()
    const original = new Set(data.traces.map((x) => x.id))
    const fresh = rows.traces.filter((x) => x.team === t && !original.has(x.id))
    const after = rows.teams.find((x) => x.id === t)
    const lock = await acquire(store, key, false)
    if (!lock) throw Error('Cannot commit evaluation')
    const current = lock.data
    const team = current.teams.find((x) => x.id === t)
    team.tokens += after.tokens - before.tokens
    team.cost += after.cost - before.cost
    current.evals = current.evals
      .filter((x) => x.team !== t)
      .concat(rows.evals.filter((x) => x.team === t))
    current.traces = [...fresh, ...current.traces]
      .sort((a, b) => b.time - a.time)
      .slice(0, 500)
    for (const usage of rows.usage) {
      const prior = data.usage.find((x) => x.day === usage.day)?.cost || 0
      const row = current.usage.find((x) => x.day === usage.day)
      if (row) row.cost += usage.cost - prior
      else current.usage.push(usage)
    }
    current.lock = 0
    const saved = await store.setJSON(key, current, { onlyIfMatch: lock.etag })
    if (!saved.modified) throw Error('Newer evaluation exists')
  } finally {
    clearInterval(interval)
    await pending
    await store.delete(progressKey)
    await store.delete('ticket-' + ticket)
  }
}
export const config = { background: true }
