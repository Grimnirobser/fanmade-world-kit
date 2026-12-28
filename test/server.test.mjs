import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serveStudio } from '../studio/server.mjs'
import { openProject, assemble, sampleProject, saveProject } from '../src/index.mjs'

test('loopback sessions, fresh geometry checks, retry, review and withdrawal', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-queue-test-'))
  let service = await serveStudio({ dir })
  t.after(async () => {
    await service.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const { origin } = service
  const session = async () => ({
    cookie: (await fetch(origin + '/', { headers: { connection: 'close' } })).headers
      .get('set-cookie')
      .split(';')[0]
  })
  const owner = await session(),
    visitor = await session()
  const request = (path, identity, data, headers = {}) =>
    fetch(origin + path, {
      ...(data ? { method: 'POST', body: JSON.stringify(data) } : {}),
      headers: {
        origin,
        connection: 'close',
        'content-type': 'application/json',
        'X-World-Kit': '1',
        ...identity,
        ...headers
      }
    })
  const list = async (who) => (await request('/api/submissions', who)).json()
  const decision = (who, id, action, more = {}) =>
    request('/api/decision', who, { id, action, confirm: true, ...more })
  const create = (who, data, headers) => request('/api/submissions', who, data, headers)
  const doc = JSON.parse(new TextDecoder().decode(saveProject(sampleProject())))
  const input = { project: doc, credit: 'Local author', note: 'Synthetic classroom', consent: true }
  for (const url of [
    '/.env',
    '/.git/config',
    '/package.json',
    '/server.mjs',
    '/inbox.mjs',
    '/api/access'
  ]) {
    assert.equal((await request(url, owner)).status, 404)
  }
  assert.equal((await request('/api/submissions', {})).status, 401)
  assert.equal((await create(owner, input, { origin: 'null', connection: 'keep-alive' })).status, 403)
  assert.equal((await create(owner, { ...input, consent: false })).status, 422)
  assert.equal((await create(owner, { ...input, credit: '' })).status, 422)
  const disconnected = { ...doc, links: doc.links.slice(1) }
  const rejection = await create(owner, { ...input, project: disconnected, ok: true, review: true })
  assert.equal(rejection.status, 422)
  assert((await rejection.json()).issues.some((i) => i.code === 'island'))
  assert.deepEqual(await list(owner), [])
  const res = await create(owner, input)
  assert.equal(res.status, 201, await res.clone().text())
  const first = await res.json(),
    { id } = first
  const file = '/api/submissions/' + id
  assert.equal(first.state, 'pending')
  assert.equal('owner' in first, false)
  assert.equal((await (await create(owner, input)).json()).id, id)
  assert.deepEqual(await list(visitor), [])
  assert.equal((await request(file, visitor)).status, 404)
  assert.equal((await decision(visitor, id, 'withdraw')).status, 404)
  assert.equal((await decision(owner, id, 'accept')).status, 403)
  const ticket = service.invite().split('=')[1]
  const login = await request('/api/access', owner, { ticket })
  const review = { ...owner, 'X-Kit-Review': (await login.json()).key }
  assert.equal((await request('/api/access', visitor, { ticket })).status, 403)
  assert.equal((await request(file, { ...visitor, 'X-Kit-Review': review['X-Kit-Review'] })).status, 403)
  assert.equal((await (await request('/api/session', owner)).json()).review, false)
  assert.equal((await (await request('/api/session', review)).json()).review, true)
  assert.equal((await decision(review, id, 'return')).status, 400)
  assert.equal((await decision(review, id, 'accept', { confirm: false })).status, 400)
  assert.equal((await decision(review, id, 'withdraw')).status, 403)
  assert.equal((await decision(review, id, 'return', { reason: 'Revise the entrance' })).status, 200)
  assert.equal((await list(owner))[0].reason, 'Revise the entrance')
  const revised = await (await create(owner, { ...input, note: 'Another pass' })).json()
  assert.notEqual(revised.id, id)
  const url = '/api/submissions/' + revised.id
  const payload = await (await request(url, review)).arrayBuffer()
  assert.equal(Buffer.compare(new Uint8Array(payload), saveProject(sampleProject())), 0)
  assert(assemble(openProject(payload)).ok)
  assert.equal((await decision(review, revised.id, 'accept')).status, 200)
  assert.equal((await decision(review, revised.id, 'return', { reason: 'late' })).status, 409)
  assert.deepEqual(await list(visitor), [])
  assert.equal((await request(url, visitor)).status, 404)
  await service.close()
  service = await serveStudio({ dir, port: Number(new URL(origin).port) })
  assert.equal((await request('/api/session', review)).status, 403)
  assert.equal((await list(owner)).find((s) => s.id === revised.id).state, 'accepted')
  assert.equal((await decision(owner, revised.id, 'withdraw')).status, 200)
  assert.equal((await request(url, owner)).status, 410)
  assert.equal((await decision(owner, revised.id, 'withdraw')).status, 409)
})
