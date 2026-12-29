import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serveStudio } from '../studio/server.mjs'
import {
  saveProject,
  openProject,
  sampleProject,
  createProject,
  space,
  templateGLB,
  assemble
} from '../src/index.mjs'

test('optional local district connects only reviewed, opted-in scenes through actual free entrances', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-world-'))
  let studio = await serveStudio({ world: true, dir })
  t.after(async () => {
    await studio.close()
    rmSync(dir, { recursive: true, force: true })
  })
  async function user(review = false) {
    const r = await fetch(studio.origin + '/')
    assert(r.headers.get('content-security-policy').includes("frame-ancestors 'none'"))
    const cookie = r.headers.get('set-cookie').split(';')[0]
    let key
    async function api(path, input, status = 200) {
      const r = await fetch(studio.origin + '/api/' + path, {
        headers: {
          cookie,
          connection: 'close',
          ...(key ? { 'X-Kit-Review': key } : {}),
          ...(input
            ? { origin: studio.origin, 'content-type': 'application/json', 'X-World-Kit': '1' }
            : {})
        },
        ...(input ? { body: JSON.stringify(input), method: 'POST' } : {})
      })
      assert.equal(r.status, status, path + ' ' + r.status)
      return r.headers.get('content-type').startsWith('application/json')
        ? r.json()
        : new Uint8Array(await r.arrayBuffer())
    }
    if (review) key = (await api('access', { ticket: studio.invite().split('=')[1] })).key
    return api
  }
  const owner = await user(),
    admin = await user(true),
    visitor = await user()
  const html = await (await fetch(studio.origin + '/world')).text()
  assert(html.includes('/visit.mjs'))
  assert(!html.includes('/app.mjs'))
  assert(!html.includes('id="submit"'))
  assert.deepEqual(await visitor('world'), [])
  await visitor('mounts', null, 403)
  await owner('mounts/north/history', null, 403)
  const project = createProject('Street', space('source', 'Hidden room name', templateGLB('walk')))
  const send = (p, share) =>
    owner(
      'submissions',
      {
        credit: 'hidden creator',
        note: 'private notes',
        consent: true,
        share,
        project: JSON.parse(new TextDecoder().decode(saveProject(p)))
      },
      201
    )
  const one = await send(project, true),
    two = await send({ ...project, title: 'Market' }, true)
  const withheld = await send(project, 1)
  assert.notEqual(one.id, withheld.id)
  assert.equal((await send(project, true)).id, one.id)
  const request = { slot: 'north', revision: 0, id: one.id, entry: 'source/south', confirm: true }
  const install = (changes = {}, status = 200) => admin('mounts', { ...request, ...changes }, status)
  await owner('mounts', request, 403)
  await install({}, 409)
  const batch = await send(sampleProject(), true)
  for (const { id } of [one, two, withheld, batch])
    await admin('decision', { id, action: 'accept', confirm: true })
  assert.deepEqual(await visitor('world'), [])
  await install({ id: withheld.id }, 409)
  await install({ id: batch.id, entry: 'hall/south' }, 422)
  await install({ entry: 'source/nowhere' }, 422)
  await install({ slot: 'bogus' }, 404)
  await install({ confirm: false }, 400)
  const active = await install()
  assert.equal(active.revision, 1)
  await install({}, 409)
  await visitor('submissions/' + one.id, null, 404)
  assert.deepEqual(await visitor('submissions'), [])
  await install({ slot: 'east', id: two.id })
  const entries = await visitor('world')
  assert.equal(entries.length, 2)
  assert.deepEqual(Object.keys(entries[0]).sort(), ['cn', 'label', 'revision', 'slot', 'title'])
  const bytes = await visitor('world/north/1')
  assert(!/hidden|private notes/i.test(new TextDecoder().decode(bytes)))
  const scene = assemble(openProject(bytes))
  assert(
    scene.ok &&
      scene.parts.some((p) => p.name === 'Street') &&
      scene.parts.some((p) => p.name === 'Market')
  )
  await install({ slot: 'east', revision: 1, id: null, entry: null })
  await visitor('world/east/1', null, 409)
  await install({ slot: 'east', revision: 2 })
  await owner('decision', { id: one.id, action: 'withdraw', confirm: true })
  assert.deepEqual(await visitor('world'), [])
  await visitor('world/north/1', null, 409)
  await visitor('world/east/3', null, 409)
  await install({ revision: 2, id: two.id })
  assert.equal((await admin('mounts/north/history')).at(-1).after.revision, 3)
  await studio.close()
  studio = await serveStudio({ dir, world: true })
  const reopened = await user()
  assert.equal((await reopened('world'))[0].title, 'Market')
  assert(assemble(openProject(await reopened('world/north/3'))).ok)
})

test('visitor images omit text, EXIF and trailing data while keeping the same compressed image scan', async () => {
  const { displayTexture } = await import('../studio/display-textures.mjs')
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  )
  const tag = Buffer.concat([Buffer.from([0, 0, 0, 6]), Buffer.from('tEXtsecret'), Buffer.alloc(4)])
  const bytes = Buffer.concat([png.subarray(0, 33), tag, png.subarray(33), Buffer.from('private')])
  assert.deepEqual(Buffer.from(displayTexture({ bytes, mimeType: 'image/png' }).bytes), png)
  const header = Buffer.from([255, 216]),
    meta = Buffer.from([255, 225, 0, 6, 69, 120, 105, 102])
  const tail = Buffer.from([255, 218, 0, 3, 0, 123, 255, 0, 44, 255, 208, 55, 255, 217])
  const jpg = Buffer.concat([header, meta, tail, Buffer.from('private')])
  assert.deepEqual(
    Buffer.from(displayTexture({ bytes: jpg, mimeType: 'image/jpeg' }).bytes),
    Buffer.concat([header, tail])
  )
})
