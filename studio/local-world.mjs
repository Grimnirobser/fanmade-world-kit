// Optional single-process development host. All data lives alongside the
// local inbox. Real platforms can inject their own transactional adapter.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { sampleProject, saveProject } from '../src/index.mjs'
import { expect } from './inbox.mjs'

export function localWorld(dir, inbox, zh = false) {
  const project = sampleProject(zh)
  project.parts = project.parts.slice(0, 2)
  project.links = project.links.slice(0, 1)
  project.title = 'Community spaces'
  const slots = [
    { slot: 'north', exit: 'hall/north', label: 'North', cn: '北门' },
    { slot: 'east', exit: 'hall/east', label: 'East', cn: '东门' }
  ]
  const store = join(dir, 'local-entrances.json')
  const operator = { review: true, id: 'local-entrances' }
  let events = existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) : []
  expect(Array.isArray(events), 'corrupt', 500)
  function latest(slot) {
    expect(
      slots.some((s) => s.slot === slot),
      'missing',
      404
    )
    return events.findLast((e) => e.slot === slot)?.after ?? { revision: 0, id: null, entry: null }
  }
  function commit(changes) {
    if (!changes.length) return
    const data = events.concat(changes)
    const pending = store + '.' + randomUUID() + '.tmp'
    writeFileSync(pending, JSON.stringify(data), { mode: 0o600, flag: 'wx' })
    renameSync(pending, store)
    events = data
  }
  function edit(slot, id, entry, action) {
    const before = latest(slot)
    return { slot, at: Date.now(), action, before, after: { id, entry, revision: before.revision + 1 } }
  }
  function directory() {
    const rows = new Map(inbox.list(operator).map((r) => [r.id, r]))
    return slots.map(({ slot }) => {
      const { revision, id, entry } = latest(slot)
      const r = rows.get(id)
      if (r?.state === 'accepted' && r.share === true)
        return { slot, revision, id, entry, title: r.title, digest: r.digest }
      return { slot, revision, id: null, entry: null, title: null, digest: null }
    })
  }
  const box = {
    ...inbox,
    decide(actor, input) {
      const result = inbox.decide(actor, input)
      // The receipt is revoked first. Even if this process is interrupted,
      // directory() and resolveMount() can never show a withdrawn item.
      if (input.action === 'withdraw')
        commit(
          slots
            .filter((q) => latest(q.slot).id === input.id)
            .map((q) => edit(q.slot, null, null, 'withdraw'))
        )
      return result
    },
    mounts(actor) {
      expect(actor.review, 'forbidden', 403)
      return directory()
    },
    mount(actor, { slot, id, entry, revision }) {
      expect(actor.review, 'forbidden', 403)
      const prev = latest(slot)
      expect(prev.revision === revision && (prev.id !== id || prev.entry !== entry), 'conflict', 409)
      if (id !== null) {
        const row = inbox.list(actor).find((q) => q.id === id)
        expect(row?.state === 'accepted' && row.share === true, 'unshared', 409)
        inbox.read(actor, id)
      }
      commit([edit(slot, id, entry, id === null ? 'clear' : 'mount')])
      return directory().find((q) => q.slot === slot)
    },
    mountHistory(actor, slot) {
      expect(actor.review, 'forbidden', 403)
      latest(slot)
      return events.filter((e) => e.slot === slot)
    },
    resolveMount(slot, revision) {
      const row = directory().find((q) => q.slot === slot)
      expect(row && row.revision === revision, 'conflict', 409)
      expect(row.id, 'not_found', 404)
      return { ...row, bytes: inbox.read(operator, row.id) }
    }
  }
  return { box, world: { slots, catalog: directory, host: saveProject(project) } }
}
