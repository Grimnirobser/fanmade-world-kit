// Standalone adapter for a single local authoring server. A platform may
// inject its own inbox. Keep all local user data outside the static paths.
import { randomBytes, randomInt, createHash } from 'node:crypto'
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  readdirSync,
  unlinkSync,
  existsSync
} from 'node:fs'
import { join, resolve } from 'node:path'

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
export function expect(ok, code, status = 400) {
  if (!ok) throw Object.assign(Error(code), { code, status })
}
export function field(value, max) {
  expect(
    typeof value === 'string' &&
      value.length <= max &&
      value.trim() &&
      /[^\p{Z}\p{C}]/u.test(value) &&
      value.isWellFormed() &&
      !/[\p{Cc}\u2028-\u202e\u2066-\u2069]/u.test(value),
    'invalid'
  )
  return value.trim()
}

export function localInbox(directory) {
  const root = resolve(directory)
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const file = (id, ext = 'json') => join(root, id + '.' + ext)
  function commit(data) {
    const staging = file(data.id, randomBytes(8).toString('hex') + '.tmp')
    writeFileSync(staging, JSON.stringify(data), { flag: 'wx', mode: 0o600 })
    renameSync(staging, file(data.id))
  }
  function all() {
    return readdirSync(root)
      .filter((n) => /^[1-9]\d*\.json$/.test(n))
      .map((n) => JSON.parse(readFileSync(join(root, n), 'utf8')))
      .sort((a, b) => b.created - a.created)
  }
  const publicView = ({ owner, ...row }) => row
  function entry(actor, id) {
    expect(Number.isSafeInteger(id) && id > 0 && existsSync(file(id)), 'not_found', 404)
    const row = JSON.parse(readFileSync(file(id), 'utf8'))
    expect(row.id === id && (actor.review || actor.id === row.owner), 'not_found', 404)
    return row
  }
  function read(actor, id) {
    const row = entry(actor, id)
    expect(row.state !== 'withdrawn', 'withdrawn', 410)
    expect(existsSync(file(id, 'worldkit')), 'corrupt', 500)
    const bytes = readFileSync(file(id, 'worldkit'))
    expect(bytes.length === row.size && digest(bytes) === row.digest, 'corrupt', 500)
    return bytes
  }
  return {
    put(actor, { title, credit, note, bytes, consent, share }) {
      expect(consent === true && !actor.review, 'forbidden', 403)
      const hash = digest(bytes),
        rows = all()
      const match = rows.find(
        (r) =>
          r.owner === actor.id &&
          r.digest === hash &&
          r.title === title &&
          r.credit === credit &&
          r.note === note &&
          (r.share === true) === (share === true) &&
          ['pending', 'accepted'].includes(r.state)
      )
      if (match) {
        read(actor, match.id)
        return publicView(match)
      }
      const used = rows.reduce((s, r) => (r.state === 'withdrawn' ? s : s + r.size), 0)
      expect(rows.length < 2000 && used + bytes.length <= 512 * 1024 ** 2, 'capacity', 507)
      const id = randomInt(100000000, 1000000000)
      expect(!existsSync(file(id)) && !existsSync(file(id, 'worldkit')), 'conflict', 409)
      const row = {
        id,
        owner: actor.id,
        title,
        credit,
        note,
        size: bytes.length,
        digest: hash,
        created: Date.now(),
        ...(share === true ? { share: true } : {}),
        state: 'pending',
        reason: ''
      }
      writeFileSync(file(id, 'worldkit'), bytes, { flag: 'wx', mode: 0o600 })
      try {
        commit(row)
      } catch (e) {
        unlinkSync(file(id, 'worldkit'))
        throw e
      }
      return publicView(row)
    },
    list: (actor) =>
      all()
        .filter((r) => actor.review || r.owner === actor.id)
        .map(publicView),
    read,
    decide(actor, { id, action, reason }) {
      const row = entry(actor, id)
      if (action === 'withdraw') {
        expect(row.owner === actor.id, 'forbidden', 403)
        expect(row.state !== 'withdrawn', 'conflict', 409)
        row.state = 'withdrawn'
        row.reason = ''
        commit(row)
        if (existsSync(file(id, 'worldkit'))) unlinkSync(file(id, 'worldkit'))
      } else {
        expect(actor.review, 'forbidden', 403)
        expect(row.state === 'pending', 'conflict', 409)
        expect(action === 'accept' || action === 'return', 'invalid')
        if (action === 'accept') read(actor, id)
        row.state = action === 'accept' ? 'accepted' : 'returned'
        row.reason = action === 'return' ? field(reason, 600) : ''
        commit(row)
      }
      return publicView(row)
    },
    close() {}
  }
}
