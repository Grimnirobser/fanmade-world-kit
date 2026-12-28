import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  sampleProject,
  createProject,
  decodeModel,
  encodeModel,
  exportGLB,
  assemble,
  layout,
  available,
  space,
  templates,
  templateGLB,
  withMarkers,
  saveProject,
  openProject,
  addSpace,
  removeSpace,
  candidates
} from '../src/index.mjs'
import { shapes } from '../src/templates/shapes.mjs'
import { transformMesh } from '../src/geometry.mjs'

const template = readFileSync(new URL('../examples/studio.glb', import.meta.url))
const room = () => space('studio', 'Studio', template)
const alone = (p) => createProject('One', p)
const issues = (p) =>
  assemble(p)
    .issues.filter((q) => q.level === 'error')
    .map((q) => q.code)
function barrier(part, x, y, z, w, h, d) {
  const m = shapes()
  m.box(0xafa9aa, x, y, z, w, h, d)
  part.model.meshes.push(...m.finish([]).meshes)
}
function mutate(doc, change) {
  const size = doc.readUInt32LE(12),
    data = JSON.parse(doc.subarray(20, 20 + size))
  change(data)
  const json = Buffer.from(JSON.stringify(data)),
    pad = Buffer.alloc((4 - (json.length % 4)) % 4, 32)
  const out = Buffer.concat([doc.subarray(0, 20), json, pad, doc.subarray(20 + size)])
  out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(json.length + pad.length, 12)
  return out
}

test('all templates and their minimum dimensions have real floor and connected markers', () => {
  for (const [id, t] of Object.entries(templates))
    for (const size of [t.size, t.min]) {
      const a = templateGLB(id, { size })
      assert.deepEqual(a, templateGLB(id, { size }))
      const model = space(id, id, a),
        world = assemble(alone(model))
      assert(world.ok, JSON.stringify([id, size, world.issues]))
      assert(world.walk.area > 1 && world.walk.length > 0)
      assert.equal(decodeModel(encodeModel(model.model)).stats.triangles, world.stats.triangles)
    }
})

test('the route can be traversed in either direction through three actual seams', () => {
  const q = sampleProject(),
    scene = assemble(q)
  assert(scene.ok)
  assert.equal(scene.seams.length, 3)
  const { walk } = scene
  for (const points of [walk.route, walk.route.slice().reverse()]) {
    const seen = new Set()
    for (let j = 1; j < points.length; j++) {
      const a = points[j - 1],
        b = points[j]
      assert(walk.canTravel(a, b))
      let last = a
      for (let n = 0; n <= 120; n++) {
        const point = a.map((v, i) => v + ((b[i] - v) * n) / 120)
        assert(walk.canTravel(last, point))
        seen.add(walk.roomAt(...point))
        last = point
      }
    }
    assert.deepEqual(
      [...seen],
      (points === walk.route ? q.parts : q.parts.slice().reverse()).map((p) => p.id)
    )
  }
  assert(!walk.canTravel(walk.spawn, [500, 500]))
  assert(!walk.canTravel([Infinity, 0], [0, 0]))
  assert.equal(available(q).length, 3)
  assert(walk.length > 25)
})
test('a valid doorway marker cannot conceal a blocked wall, a header, an island or a missing floor', () => {
  const a = room()
  assert.deepEqual(issues(alone(a)), [])
  barrier(a, -2, 1, 3, 1.21, 2, 0.05)
  assert(issues(alone(a)).includes('blocked'))
  const b = room()
  barrier(b, 0, 1, 0, 0.035, 2, 6)
  assert(issues(alone(b)).includes('disconnected'))
  const c = room()
  c.model.meshes.shift()
  assert(issues(alone(c)).includes('floor'))
  const overhead = room()
  barrier(overhead, 2, 2.11, 3, 0.5, 0.05, 0.08)
  assert(issues(alone(overhead)).includes('blocked'))
  const interior = room()
  interior.model.markers[0].frame[2] = 1
  assert(issues(alone(interior)).includes('interior'))
})

test('marker-only, external, bad transform and out-of-range binary data cannot enter the full reader', () => {
  for (const change of [
    (doc) => {
      for (const node of doc.nodes) delete node.mesh
    },
    (doc) => (doc.buffers[0].uri = 'remote.bin'),
    (doc) => (doc.nodes[0].children = [0]),
    (doc) => (doc.accessors[0].count = 800000),
    (doc) => (doc.bufferViews[0].byteLength = 1),
    (doc) => (doc.nodes[0].scale = [0, 1, 1]),
    (doc) => (doc.nodes[0].extensions = {}),
    (doc) => (doc.nodes.at(-1).mesh = 99999),
    (doc) => (doc.materials[0].normalTexture = { index: 123 })
  ])
    assert.throws(() => decodeModel(mutate(template, change)), Error)
  const bytes = Buffer.from(template)
  bytes.writeFloatLE(Infinity, 28 + bytes.readUInt32LE(12))
  assert.throws(() => decodeModel(bytes), /vertex/)
  assert.throws(() => decodeModel(bytes.subarray(0, bytes.length - 1)))
})
test('a missing marker is a preview issue and can be repaired without touching the source', () => {
  const source = room(),
    draft = withMarkers(source, [])
  assert(issues(alone(draft)).includes('markers'))
  const repaired = withMarkers(draft, source.model.markers)
  assert(assemble(alone(repaired)).ok)
  assert.equal(draft.model.markers.length, 0)
  assert.throws(() => withMarkers(source, [source.model.markers[0], source.model.markers[0]]))
})
test('changed width, floating endpoints, repeated links and disconnected rooms fail closed', () => {
  const p = sampleProject()
  p.parts[2].model.markers[0].width += 0.05
  assert(issues(p).includes('width'))
  p.parts[2].model.markers[0].width -= 0.05
  p.parts[2].model.markers[1].frame[1] = 0.04
  assert(issues(p).includes('level'))
  assert.throws(() => layout({ ...p, links: [...p.links, p.links[0]] }), { code: 'occupied' })
  const broken = removeSpace(p, 'passage')
  assert(issues(broken).includes('island'))
  assert.throws(() => exportGLB(assemble(broken)), { code: 'invalid' })
})
test('same physical layout after moving a module origin and turning it on export', () => {
  const p = sampleProject(),
    ref = assemble(p),
    part = p.parts[1]
  const matrix = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 14, 3, 9, 1]
  part.model.meshes = part.model.meshes.map((g) => transformMesh(g, matrix))
  for (const m of part.model.markers) {
    const [x, y, z, r] = m.frame
    m.frame = [14 + z, 3 + y, 9 - x, r + Math.PI / 2]
  }
  const moved = assemble(p)
  assert(moved.ok)
  assert(moved.seams.every((s) => s.diff.horizontal < 1e-5))
  assert(Math.abs(moved.walk.length - ref.walk.length) < 0.5)
})
test('closing an impossible loop and placing two floors on top of each other are detected', () => {
  const p = sampleProject()
  p.links.push({ from: 'walk', exit: 'south', to: 'hall', entry: 'north' })
  assert(issues(p).includes('horizontal'))
  const one = room(),
    two = room()
  two.id = 'second'
  two.model.markers[0].frame[3] = 0
  const joined = addSpace(alone(one), two, { from: one.id, exit: 'west', entry: 'west' })
  assert(issues(joined).includes('overlap'))
})
test('the editable archive round-trips and the flattened GLB has only external markers', () => {
  const before = sampleProject(),
    bytes = saveProject(before),
    p = openProject(bytes)
  const joined = assemble(p)
  assert(joined.ok)
  assert.equal(Buffer.compare(saveProject(p), bytes), 0, 'A reload must preserve the byte stream')
  assert.deepEqual(p.links, before.links)
  const merged = decodeModel(exportGLB(joined))
  assert.equal(merged.markers.length, 3)
  assert.equal(merged.stats.triangles, joined.stats.triangles)
  assert(assemble(alone({ id: 'flat', name: 'Flat', model: merged })).ok)
  assert.throws(() => openProject(new TextEncoder().encode('{"format":"future"}')))
  const wrong = JSON.parse(new TextDecoder().decode(bytes))
  wrong.parts[0].url = 'not-accepted'
  assert.throws(() => openProject(new TextEncoder().encode(JSON.stringify(wrong))))
  assert.throws(() => saveProject({ ...before, parts: [before.parts[0], before.parts[0]] }), {
    code: 'identity'
  })
})
test('new attachments use only free openings with compatible dimensions', () => {
  const world = sampleProject(),
    extra = space('other', 'New', templateGLB('passage'))
  const choices = candidates(world, extra, 'passage')
  assert.deepEqual([choices[0].from, choices[0].exit, choices[0].entry], ['passage', 'east', 'west'])
  assert(assemble(addSpace(world, extra, choices[0])).ok)
  assert.equal(candidates(world, room()).length, 0)
})

test('line checks and the real controller agree from 20 to 144 FPS, including tight corners', () => {
  const { walk } = assemble(sampleProject())
  for (const route of [walk.route, [...walk.route].reverse()]) {
    for (let f = 20; f <= 144; f++) {
      for (let i = 1; i < route.length; i++) {
        const a = route[i - 1],
          b = route[i],
          d = Math.hypot(...a.map((x, j) => x - b[j]))
        let pos = a
        for (let step = 2.05 / f; step <= d + 2.05 / f; step += 2.05 / f) {
          const next = step >= d ? b : a.map((v, j) => v + ((b[j] - v) * step) / d)
          assert(walk.canTravel(pos, next), 'FPS ' + f + ', leg ' + i)
          pos = next
        }
      }
    }
  }
})

test('shipped templates rebuild exactly and the 1.20 m studio can be joined to a matching new hall', () => {
  for (const kind of Object.keys(templates)) {
    const file = readFileSync(new URL('../examples/campus/' + kind + '.glb', import.meta.url))
    assert.equal(Buffer.compare(file, templateGLB(kind)), 0, kind)
    for (const opening of [
      [0.72, 2.04],
      [1.6, 2.78],
      [1.2, 2.2]
    ]) {
      const s = space(kind, kind, templateGLB(kind, { opening }))
      assert(s.model.markers.every((m) => m.width === opening[0] && m.height === opening[1]))
      assert(assemble(alone(s)).ok, kind + ' width ' + opening[0])
    }
  }
  const hall = space('lobby', 'Lobby', templateGLB('hall', { opening: [1.2, 2.2] }))
  const bad = assemble(addSpace(alone(room()), hall, { from: 'studio', exit: 'east', entry: 'north' }))
  assert(!bad.ok)
  assert(bad.issues.some((i) => i.code === 'blocked' && i.part === 'studio' && i.portal === 'west'))
  const short = space('lobby', 'Side entry', templateGLB('hall', { size: [8, 6], opening: [1.2, 2.2] }))
  assert(assemble(addSpace(alone(room()), short, { from: 'studio', exit: 'east', entry: 'east' })).ok)
  assert.throws(() => templateGLB('hall', { opening: [0.51, 2.2] }))
  assert.throws(() => templateGLB('constructor'))
})

test('two shared doors must close on one transform, a 20 cm relative drift cannot be averaged away', () => {
  const left = room(),
    right = { ...room(), id: 'other' }
  const p = addSpace(alone(left), right, { from: 'studio', exit: 'west', entry: 'east' })
  p.links.push({ from: 'studio', exit: 'east', to: 'other', entry: 'west' })
  assert(assemble(p).ok)
  right.model.markers[0].frame[0] += 0.2
  const q = assemble(p)
  assert(!q.ok)
  const item = q.issues.find((i) => i.code === 'horizontal')
  assert(Math.abs(item.value - 0.2) < 1e-5)
})

test('rotation and translation of an entire campus leave every route connected', () => {
  const q = sampleProject()
  const baseline = assemble(q)
  for (const degrees of [5, 22, 37, 45, 72, 135, 250, 315]) {
    const yaw = (degrees * Math.PI) / 180,
      c = Math.cos(yaw),
      s = Math.sin(yaw)
    const rotated = q.parts.map(({ id, name, model }) => {
      const meshes = model.meshes.map((g) =>
        transformMesh(g, [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 15, 1.4, -8, 1])
      )
      const markers = model.markers.map((m) => {
        const [x, y, z, a] = m.frame
        return { ...m, frame: [15 + x * c + z * s, 1.4 + y, -8 - x * s + z * c, yaw + a] }
      })
      return space(id, name, encodeModel({ ...model, meshes, markers }))
    })
    const result = assemble({ ...q, parts: rotated })
    assert(result.ok, JSON.stringify(result.issues))
    assert(Math.abs(result.walk.length - baseline.walk.length) < 0.01, 'same path after global rotation')
    assert(Math.abs(result.walk.area - baseline.walk.area) < 0.01, 'same area after global rotation')
    const flat = exportGLB(result)
    assert(assemble(alone(space('all', 'Combined', flat))).ok)
  }
})
