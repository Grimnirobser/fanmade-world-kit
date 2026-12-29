import { expect, field } from './inbox.mjs'
import { budgets } from '../src/index.mjs'

// Mount support is opt-in. The caller supplies the catalog capability.
// Browser sessions cannot mint a reviewer or enumerate pending work.
export function gateway(box, config, check) {
  if (!config) return null
  const slots = config.slots
  expect(
    Array.isArray(slots) &&
      slots.length > 0 &&
      slots.length <= 6 &&
      slots.every(
        (s) =>
          /^[a-z][a-z0-9-]{0,47}$/.test(s.slot) &&
          typeof s.exit === 'string' &&
          field(s.label, 64) &&
          field(s.cn, 64)
      ) &&
      new Set(slots.map((s) => s.slot)).size === slots.length &&
      new Set(slots.map((s) => s.exit)).size === slots.length &&
      typeof config.catalog === 'function' &&
      config.host instanceof Uint8Array &&
      config.host.length <= budgets.project,
    'config'
  )
  for (const fn of ['mount', 'mounts', 'resolveMount', 'mountHistory'])
    expect(typeof box[fn] === 'function', 'config')
  function slot(key) {
    const found = slots.find((item) => item.slot === key)
    expect(found, 'missing', 404)
    return found
  }
  async function catalog() {
    const rows = await config.catalog()
    return slots.flatMap(({ slot, label, cn }) => {
      const row = rows.find((m) => m.slot === slot)
      return row?.title ? [{ slot, label, cn, revision: row.revision, title: row.title }] : []
    })
  }
  async function mounting(actor) {
    expect(actor.review, 'forbidden', 403)
    const all = await box.mounts(actor)
    return slots.map(({ slot, cn, label }) => {
      const q = all.find((m) => m.slot === slot)
      return {
        slot,
        cn,
        label,
        revision: q?.revision ?? 0,
        id: q?.id ?? null,
        title: q?.title ?? null,
        entry: q?.entry ?? null
      }
    })
  }
  async function history(actor, key) {
    expect(actor.review, 'forbidden', 403)
    return box.mountHistory(actor, slot(key).slot)
  }
  async function change(actor, input) {
    expect(actor.review, 'forbidden', 403)
    expect(input?.confirm === true, 'confirm')
    const { slot: key, revision, id, entry } = input
    const point = slot(key)
    expect(Number.isSafeInteger(revision) && revision >= 0, 'invalid')
    if (id === null && entry === null) return box.mount(actor, { slot: key, revision, id, entry })
    expect(
      Number.isSafeInteger(id) &&
        id > 0 &&
        typeof entry === 'string' &&
        /^[a-z][a-z0-9-]{0,31}\/[a-z][a-z0-9-]{0,31}$/.test(entry),
      'invalid'
    )
    const current = (await mounting(actor)).find((m) => m.slot === key)
    expect(current.revision === revision, 'conflict', 409)
    const row = (await box.list(actor)).find((s) => s.id === id)
    expect(row, 'not_found', 404)
    expect(row.state === 'accepted', 'conflict', 409)
    expect(row.share === true, 'unshared', 409)
    const bytes = await box.read(actor, id)
    const item = { slot: key, exit: point.exit, title: row.title, entry, bytes, revision, zh: true }
    await check({ host: config.host, items: [item] })
    // The storage transaction rechecks the revision, status, digest and
    // sharing rights after geometry verification, including withdrawals.
    return box.mount(actor, { slot: key, revision, id, entry })
  }
  async function visit(key, revision, zh) {
    const point = slot(key)
    const primary = await box.resolveMount(key, revision)
    const items = [{ ...primary, exit: point.exit, zh }]
    let size = config.host.length + primary.bytes.length
    for (const n of await catalog()) {
      if (n.slot === key) continue
      try {
        const neighbour = await box.resolveMount(n.slot, n.revision)
        if (neighbour.bytes.length + size > budgets.project) continue
        size += neighbour.bytes.length
        items.push({ ...neighbour, exit: slot(n.slot).exit, zh })
      } catch (e) {
        if (![404, 409, 410].includes(e.status)) throw e
      }
    }
    const result = await check({ host: config.host, items })
    const latest = await catalog()
    expect(
      result.active.every((p) => latest.some((q) => q.slot === p.slot && q.revision === p.revision)),
      'conflict',
      409
    )
    return result
  }
  return { catalog, mounting, history, change, visit }
}
