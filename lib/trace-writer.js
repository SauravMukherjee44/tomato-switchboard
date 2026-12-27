import { parentPort, workerData } from 'node:worker_threads'
import Database from 'better-sqlite3'
const db = new Database(workerData)
const save = db.prepare('insert or ignore into traces values (?,?,?,?)')
const flush = db.transaction((batch) => {
  for (const x of batch) save.run(x.id, x.team, x.time, JSON.stringify(x))
})
parentPort.on('message', (batch) => {
  try {
    flush(batch)
    parentPort.postMessage({ n: batch.length, failed: false })
  } catch {
    parentPort.postMessage({ n: batch.length, failed: true })
  }
})
