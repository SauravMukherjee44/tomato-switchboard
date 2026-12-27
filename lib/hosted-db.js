import { DatabaseSync } from 'node:sqlite'
export default class HostedDB extends DatabaseSync {
  get name() {
    return ':memory:'
  }
  pragma() {}
  transaction(fn) {
    return (...args) => {
      this.exec('begin immediate')
      try {
        const out = fn(...args)
        this.exec('commit')
        return out
      } catch (e) {
        this.exec('rollback')
        throw e
      }
    }
  }
}
