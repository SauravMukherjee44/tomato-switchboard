import 'dotenv/config'
import { Worker } from 'node:worker_threads'
import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
mkdirSync('data', { recursive: true })
export const db = new Database(process.env.DB_PATH || 'data/tomato.sqlite')
export const id = () => randomBytes(16).toString('hex')
export const hash = (x) => createHash('sha256').update(x).digest('hex')
export const get = (q, ...args) => db.prepare(q).get(...args)
export const all = (q, ...args) => db.prepare(q).all(...args)
export const run = (q, ...args) => db.prepare(q).run(...args)
db.pragma('journal_mode = WAL')
db.exec(`
CREATE TABLE IF NOT EXISTS teams (id TEXT PRIMARY KEY, workspace TEXT, keyhash TEXT UNIQUE, config TEXT, tokens INT DEFAULT 0, cost REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS traces (id TEXT PRIMARY KEY,team TEXT,time INT, body TEXT);
CREATE INDEX IF NOT EXISTS recent ON traces(team,time);
CREATE TABLE IF NOT EXISTS refunds (team TEXT, orderid TEXT,amount INT, receipt TEXT,PRIMARY KEY(team,orderid));
CREATE TABLE IF NOT EXISTS cache (team TEXT, fingerprint TEXT, expiry INT, vector TEXT, body TEXT);
CREATE INDEX IF NOT EXISTS hits ON cache(team,fingerprint,expiry);
CREATE TABLE IF NOT EXISTS prompts (team TEXT,version INTEGER,content TEXT,PRIMARY KEY(team,version));
CREATE TABLE IF NOT EXISTS evals (team TEXT PRIMARY KEY,report TEXT);
CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY,cost REAL);
`)
export const defaults = {
  name: 'Customer Support',
  rpm: 120,
  budget_inr: 25,
  tokens: 100000,
  blocked_topics: [],
  policy: 'fastest',
  threshold: 0.79,
  ttl: 3600,
  active: 1,
  ab: false,
  shadow: false,
}
export function createTeam(workspace, opts = {}) {
  const t = id(),
    key = 'tm_' + id() + id()
  run(
    'INSERT INTO teams(id,workspace,keyhash,config) VALUES(?,?,?,?)',
    t,
    workspace,
    hash(key),
    JSON.stringify({ ...defaults, ...opts }),
  )
  const prompt =
    'You are Tomato support. Speak in {{locale}}. Use the order tools. Only refund verified missing deliveries to the owner for the amount paid. Respect prior refunds. Ask for a missing order ID. Never invent payment confirmations.'
  for (const [i, p] of [
    prompt,
    prompt +
      ' Verify ownership, previous amount, transit status and missing proof first. Escalate partial or unverified cases. Never issue a refund when the customer only wants tracking.',
  ].entries())
    run('INSERT INTO prompts VALUES (?,?,?)', t, i + 1, p)
  return { id: t, api_key: key }
}
export function team(t) {
  const row = get('select * from teams where id=?', t)
  return row && { ...row, c: JSON.parse(row.config) }
}
export const history = (t) =>
  all(
    'select body from traces where team=? order by time desc limit 500',
    t,
  ).map((x) => JSON.parse(x.body))
const writer =
  db.name === ':memory:'
    ? null
    : new Worker(new URL('./trace-writer.js', import.meta.url), {
        workerData: db.name,
      })
export const pipe = { queued: 0, dropped: 0 }
const queue = []
writer?.on('message', ({ n, failed }) => {
  pipe.queued -= n
  if (failed) pipe.dropped += n
})
writer?.on('error', () => console.error('Trace worker stopped'))
writer?.unref()
export function trace(x) {
  if (pipe.queued >= 5000) {
    pipe.dropped++
    return
  }
  queue.push(x)
  pipe.queued++
  if (queue.length === 1) setImmediate(flush)
}
function flush() {
  const batch = queue.splice(0, 100)
  if (writer) writer.postMessage(batch)
  else {
    db.transaction(() => {
      for (const x of batch)
        run(
          'INSERT OR IGNORE INTO traces VALUES(?,?,?,?)',
          x.id,
          x.team,
          x.time,
          JSON.stringify(x),
        )
    })()
    pipe.queued -= batch.length
  }
  if (queue.length) setImmediate(flush)
}
