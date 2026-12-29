import test from 'node:test'
import assert from 'node:assert/strict'
import { shapes } from '../src/templates/shapes.mjs'
import { packGLB } from '../src/export.mjs'
import { unpack } from '../src/glb.mjs'
import { hydrateScene } from '../src/walk.mjs'
import {
  encodeModel,
  decodeModel,
  importScene,
  ingestFiles,
  openProject,
  saveProject,
  space,
  templateGLB,
  assemble,
  createProject,
  withMarkers,
  inferEntrances,
  available,
  joinProjects,
  suggestJoin,
  sampleProject,
  screenRoom,
  exportGLB
} from '../src/index.mjs'

const text = (s) => new TextEncoder().encode(s)
const file = (name, data) => ({ name, data: typeof data === 'string' ? text(data) : data })
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
)
const floor = (w = 8, d = 10) => {
  const s = shapes()
  s.box(0xb5ac8e, 0, -0.1, 0, w, 0.2, d)
  return s
}
const binary = (s, markers = []) => encodeModel(s.finish(markers))
function alter(bytes, change) {
  const { doc, bin } = unpack(bytes)
  change(doc)
  return packGLB(doc, [[0, bin]], bin.length)
}
function roundtrip(p) {
  const saved = saveProject(p)
  const reopened = openProject(saved)
  assert.deepEqual(saveProject(reopened), saved)
  const scene = assemble(reopened)
  assert(scene.ok, JSON.stringify(scene.issues))
  return scene
}

test('hints follow a translated, rotated unmarked street without moving any source vertex', () => {
  const s = floor(12, 10)
  for (const side of [-1, 1]) s.box(0x8c4c2a, 4.5 * side, 2, 0, 3, 4, 10)
  for (const degrees of [-154, -24, 0, 37, 103]) {
    const angle = (degrees * Math.PI) / 180
    const source = alter(binary(s), (d) => {
      d.nodes[0].rotation = [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)]
      d.nodes[0].translation = [8, 1.6, -33]
    })
    const part = space('guest', 'Street', source)
    const before = encodeModel(part.model)
    const markers = inferEntrances(part)
    assert.equal(markers.length, 2)
    assert(markers.every((m) => Math.abs(m.frame[1] - 1.6) < 1e-4))
    assert(
      Math.abs(
        Math.hypot(
          markers[0].frame[0] - markers[1].frame[0],
          markers[0].frame[2] - markers[1].frame[2]
        ) - 10
      ) < 0.03
    )
    assert.deepEqual(encodeModel(part.model), before)
    const guest = createProject('Guest', withMarkers(part, markers))
    const match = suggestJoin(sampleProject(), guest, { source: 'hall/north' })
    assert.equal(match.choice.bridge, 0)
    assert.equal(roundtrip(match.project).seams.length, 4)
  }
})
test('a sealed room stays sealed unless a doorway is cut on a copy', () => {
  const s = floor(6, 7)
  for (const d of [-1, 1]) {
    s.box(0xcccccc, d * 2.925, 1.6, 0, 0.15, 3.2, 7)
    s.box(0xababab, 0, 1.6, 3.425 * d, 6, 3.2, 0.15)
  }
  s.box(0xaaaaaa, 0, 3.26, 0, 6, 0.12, 7)
  const bytes = binary(s),
    original = bytes.slice()
  const files = [file('closed.glb', bytes)]
  const untouched = importScene(files)
  assert(!untouched.info.ready)
  assert.equal(untouched.info.stats.markers, 0)
  for (const side of ['north', 'south', 'west', 'east']) {
    const { project, info } = importScene(files, { mode: 'doorway', side, offset: 0.45 })
    assert(info.ready)
    assert(info.notices.includes('cut'))
    assert.equal(roundtrip(project).parts[0].markers[0].width, 1.4)
  }
  assert.throws(() => importScene(files, { mode: 'doorway', offset: 8 }), { code: 'scale' })
  assert.deepEqual(bytes, original)
})
test('a known obstruction is never auto-certified or silently carved away', () => {
  const s = floor()
  s.box(0x203022, 0, 1.3, -4.95, 2, 2.6, 0.1)
  const f = [
    file('wall.glb', binary(s, [{ id: 'door', frame: [0, 0, -5, 0], height: 2.35, width: 1.4 }]))
  ]
  const p = importScene(f)
  assert(!p.info.ready)
  assert(p.info.errors.some((e) => e.code === 'blocked'))
  const fixed = importScene(f, { mode: 'repair' })
  assert(fixed.info.ready)
  assert.equal(fixed.info.stats.triangles, p.info.stats.triangles)
  assert(
    !fixed.project.parts[0].model.markers.some((m) => m.frame[2] < -4.8 && Math.abs(m.frame[0]) < 1)
  )
})
test('joining projects preserves links, remaps IDs, and verifies different widths via an arcade', () => {
  const a = createProject('First', space('walk', 'Walk', templateGLB('walk')))
  const b = sampleProject()
  const data = saveProject(b)
  const c = joinProjects(a, b, { from: 'walk', exit: 'north', to: 'walk', entry: 'south' })
  assert.equal(c.parts[1].id, 'walk-2')
  assert.equal(c.links[1].from, 'walk-2')
  assert.equal(roundtrip(c).parts.length, 5)
  assert.deepEqual(saveProject(b), data)
  assert.throws(() => joinProjects(c, b, { from: 'walk', exit: 'north', to: 'walk', entry: 'south' }), {
    code: 'missing'
  })
  const other = createProject(
    'Other',
    space('walk', 'Other', templateGLB('walk', { opening: [1.06, 2.16] }))
  )
  const choice = suggestJoin(a, other)
  assert(choice.choice.bridge)
  assert.equal(roundtrip(choice.project).seams.length, 2)
  assert.equal(suggestJoin(a, other, { mode: 'direct' }).project, null)
})
test('sparse kilometre floor retains geometry, real distances and a thin obstacle after worker transfer', () => {
  const s = floor(1200, 1000)
  s.box(0xed4040, 0, 1, 0, 0.045, 2, 3)
  const input = binary(s, [
    { id: 'a', frame: [0, 0, -500, 0], width: 1.4, height: 2.35 },
    { id: 'b', frame: [0, 0, 500, Math.PI], width: 1.4, height: 2.35 }
  ])
  const { project, info } = importScene([file('long.glb', input)])
  assert(info.ready)
  const scene = roundtrip(project)
  const { grid } = scene.walk
  assert(grid.axisX && grid.axisZ && grid.w * grid.h <= 1500000)
  assert(Math.abs(scene.max[2] - scene.min[2] - 1000) < 1e-6)
  assert(scene.walk.area > 1190000 && scene.walk.area <= 1200000)
  assert(scene.walk.length > 998 && scene.walk.length < 1010)
  assert(!scene.walk.canTravel([-90, 500], [93, 500]))
  assert(scene.walk.canTravel([-90, 510], [93, 510]))
  delete grid.cell
  delete grid.coord
  delete scene.walk.canTravel
  delete scene.walk.roomAt
  const { walk } = hydrateScene(structuredClone(scene))
  for (const [i, b] of walk.route.entries()) {
    if (!i) continue
    const a = walk.route[i - 1]
    const n = Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 0.067)
    let last = a
    for (let step = 1; step <= n; step++) {
      const c = a.map((v, j) => v + ((b[j] - v) * step) / n)
      assert(walk.canTravel(last, c) && walk.canTravel(c, last))
      last = c
    }
  }
  const window = importScene([file('long.glb', input)], { mode: 'district', size: 24 })
  assert(window.info.ready)
  assert.equal(window.project.parts[0].model.stats.max[2], 12)
})
test('an uncompressible district requests a region, without silently rescaling', () => {
  const source = file('vast.glb', binary(floor(5000, 80)))
  const a = importScene([source])
  assert.equal(a.project, null)
  assert(a.info.notices.includes('oversize'))
  const b = importScene([source], { mode: 'district', size: 20 })
  assert(b.info.ready)
  const c = importScene([source], { mode: 'exhibit' })
  assert(c.info.factor < 0.001)
  assert(roundtrip(c.project).ok)
})

test('unlit, emissive gain, flipbook, filters, texture transforms and normal scale survive export', () => {
  const shape = floor().finish([])
  const m = shape.materials[0]
  const uv = new Float32Array((shape.meshes[0].pos.length / 3) * 2)
  shape.meshes[0].uv = uv
  shape.images = [{ bytes: png, mimeType: 'image/png' }]
  Object.assign(m, {
    strength: 4,
    glow: [0.8, 0.1, 0.7],
    map: 0,
    normal: 0,
    normalScale: 0.63,
    ao: 0,
    occlusionStrength: 0.32,
    transforms: { map: { offset: [0.1, 0.2], scale: [3, 2], rotation: 0.5 } },
    samplers: { map: { wrapS: 33071, wrapT: 33648, magFilter: 9728, minFilter: 9984 } }
  })
  const raw = encodeModel(shape)
  const glb = decodeModel(raw)
  assert.equal(glb.materials[0].strength, 4)
  assert.deepEqual(glb.materials[0].transforms, m.transforms)
  assert.deepEqual(glb.materials[0].samplers, m.samplers)
  assert.deepEqual(encodeModel(glb), raw)
  const screen = screenRoom('a', 'Footage', {
    bytes: png,
    mimeType: 'image/png',
    frames: { columns: 2, rows: 2, count: 4, fps: 6 }
  })
  const gallery = roundtrip(createProject('Film', screen))
  const result = decodeModel(exportGLB(gallery))
  assert(result.materials.at(-1).unlit)
  assert.equal(result.materials.at(-1).frames.count, 4)
  for (const change of [
    (d) => (d.materials[0].extensions.KHR_materials_emissive_strength.emissiveStrength = -1),
    (d) =>
      (d.materials[0].pbrMetallicRoughness.baseColorTexture.extensions.KHR_texture_transform.rotation =
        'bad'),
    (d) => (d.materials[0].extensions.untrusted = {}),
    (d) => (d.nodes[0].extensions = { KHR_materials_unlit: {} }),
    (d) => (d.images[0].uri = 'https://example.invalid/a.jpg')
  ])
    assert.throws(() => decodeModel(alter(raw, change)))
})
test('embedded and companion buffers must resolve within the selection', async () => {
  const { doc, bin } = unpack(binary(floor()))
  doc.buffers[0].uri = 'tiles/ground%20one.bin'
  const input = () => [
    file('block.gltf', JSON.stringify(doc)),
    file('ground one.bin', bin.slice(0, doc.buffers[0].byteLength))
  ]
  const r = await ingestFiles(input())
  assert(r.info.ready)
  assert.equal(r.info.stats.triangles, 12)
  assert.throws(() => importScene(input().slice(0, 1)), { code: 'resources' })
  for (const ref of [
    'https://example.invalid/ground one.bin',
    '//server/a',
    '../ground one.bin',
    '..%2fground%20one.bin',
    'file:///a',
    '/tmp/a',
    './a\\b'
  ]) {
    doc.buffers[0].uri = ref
    assert.throws(() => importScene(input()), { code: 'external' })
  }
  doc.buffers[0].uri = 'data:application/octet-stream;base64,' + Buffer.from(bin).toString('base64')
  assert(importScene(input().slice(0, 1)).info.ready)
  doc.bufferViews[0].byteLength = doc.buffers[0].byteLength + 1
  assert.throws(() => importScene(input()), { code: 'buffer' })
})
test('real instance transforms expand in parent coordinates and keep all faces after batching', () => {
  const model = floor().finish([])
  const bytes = encodeModel(model)
  const { doc, bin } = unpack(bytes)
  const coords = new Float32Array([0, 0, 0, 0, 0, 10, 0, 0, 20])
  doc.accessors.push({
    bufferView: doc.bufferViews.length,
    componentType: 5126,
    type: 'VEC3',
    count: 3
  })
  doc.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: coords.byteLength })
  doc.nodes[0].translation = [2, 0, 3]
  doc.nodes[0].extensions = {
    EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: doc.accessors.length - 1 } }
  }
  doc.extensionsUsed = doc.extensionsRequired = ['EXT_mesh_gpu_instancing']
  doc.buffers[0].byteLength = bin.length + coords.byteLength
  const data = packGLB(
    doc,
    [
      [0, bin],
      [bin.length, new Uint8Array(coords.buffer)]
    ],
    doc.buffers[0].byteLength
  )
  const output = decodeModel(data)
  assert.equal(output.stats.draws, 1)
  assert.equal(output.stats.triangles, 36)
  assert.equal(output.stats.min[0], -2)
  assert.equal(output.stats.max[2], 28)
  assert.throws(() => decodeModel(alter(data, (d) => (d.accessors.at(-1).count = 1e7))), {
    code: 'budget'
  })
  assert.throws(
    () =>
      decodeModel(
        alter(data, (d) => (d.nodes[0].extensions.EXT_mesh_gpu_instancing.attributes._INVALID = 2))
      ),
    { code: 'unsupported' }
  )
})

test('OBJ face order, negative indices, concavity, units and a selected local MTL texture', () => {
  const source =
    'mtllib finish.mtl\nusemtl weather\n' +
    ['0 0 0', '0 0 700', '300 0 700', '300 0 300', '800 0 300', '800 0 0']
      .map((q, i) => 'v ' + q + '\nvt ' + i / 6 + ' 0')
      .join('\n') +
    '\nf -6/1 -5/2 -4/3 -3/4 -2/5 -1/6'
  const files = [
    file('garden.obj', source),
    file('finish.mtl', 'newmtl weather\nKd 0.65 0.46 0.25\nmap_Kd floor.png'),
    file('floor.png', png)
  ]
  const { project, info } = importScene(files, { scale: 0.01 })
  assert.equal(info.stats.textures, 1)
  assert.equal(info.stats.triangles, 4)
  assert(info.area < 38 && info.area > 24)
  const s = roundtrip(project)
  assert.deepEqual(s.parts[0].model.materials[0].color, [0.65, 0.46, 0.25, 1])
  assert.throws(() => importScene(files.slice(0, 2)), { code: 'resources' })
  assert.throws(() => importScene([file('bad.obj', source.replace('-3/4', '0/4')), ...files.slice(1)]))
})

test('OFF, PLY, binary and ASCII STL share the same geometry and axis conversion', () => {
  const points = [
    [0, 0, 0],
    [0, 0, 6],
    [8, 0, 6],
    [8, 0, 0]
  ]
  const rows = points.map((p) => p.join(' ')).join('\n')
  const after = rows + '\n4 0 1 2 3\n'
  const ply =
    'ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n' +
    after
  const stl = Buffer.alloc(184)
  stl.writeUInt32LE(2, 80)
  const tri = [0, 1, 2, 0, 2, 3]
  for (const [i, id] of tri.entries())
    for (let j = 0; j < 3; j++)
      stl.writeFloatLE(points[id][j], 96 + Math.floor(i / 3) * 50 + (i % 3) * 12 + j * 4)
  for (const f of [
    file('a.off', 'OFF\n4 1 0\n' + after),
    file('b.ply', ply),
    file('c.stl', stl),
    file('d.stl', tri.map((k) => 'vertex ' + points[k].join(' ')).join('\n'))
  ]) {
    const { info } = importScene([f])
    assert.equal(info.stats.triangles, 2)
    assert(info.ready)
  }
  const z = importScene([file('z.obj', 'v 0 0 0\nv 7 0 0\nv 7 6 0\nv 0 6 0\nf 1 2 3 4')], { up: 'Z' })
  assert(z.info.ready)
  assert.throws(() => importScene([file('broken.stl', stl.slice(0, -20))]))
})
test('scan points stay on a separate walkable display, with no invented floor between points', () => {
  const cloud = file(
    'sample.ply',
    'ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n1 0 1\n1 1 0\n0 1 0'
  )
  const raw = Buffer.alloc(32 * 4)
  for (let k = 0; k < 4; k++) {
    const off = 32 * k
    raw.writeFloatLE(k % 2, off)
    raw.writeFloatLE(k >> 1, off + 4)
    for (let j = 0; j < 3; j++) raw.writeFloatLE(0.1, off + 12 + j * 4)
    raw.set([224, 120, 75, 185, 255, 128, 128, 128], off + 24)
  }
  for (const f of [cloud, file('sample.splat', raw)]) {
    const { info, project } = importScene([f])
    assert(info.ready)
    assert.equal(info.mode, 'cloud')
    assert.equal(info.stats.points, 4)
    const scene = roundtrip(project)
    assert(!scene.walk.canTravel([0, 1], [0, 6]))
    const q = decodeModel(exportGLB(scene))
    assert.equal(q.stats.points, 4)
    if (f.name.endsWith('splat')) {
      const g = q.meshes.find((g) => g.splat)
      assert(g)
      assert(Math.abs(g.splat.opacity[0] - 185 / 255) < 1e-5)
      assert(Math.abs(Math.hypot(...g.splat.rotation.slice(0, 4)) - 1) < 1e-5)
    }
  }
  raw.writeFloatLE(-1, 12)
  assert.throws(() => importScene([file('broken.splat', raw)]))
})

test('single-layer terrain keeps real elevations, handles small steps and refuses abrupt drops', () => {
  const slope = floor(4, 12).finish([])
  for (const g of slope.meshes)
    for (let j = 0; j < g.pos.length; j += 3) g.pos[j + 1] += (g.pos[j + 2] + 6) * 0.1
  const bytes = encodeModel(slope)
  const src = [file('incline.glb', bytes)]
  assert(!importScene(src).info.ready)
  const { project, info } = importScene(src, { terrain: true })
  assert(info.ready)
  const route = roundtrip(project)
  assert(route.walk.groundAt(0, 10) - route.walk.groundAt(0, 1) > 0.89)
  const combined = suggestJoin(sampleProject(), project, {
    source: 'hall/north',
    target: 'guest/auto-north'
  })
  assert(combined.project)
  assert(roundtrip(combined.project).walk.groundAt)
  const stairs = (h) => {
    const s = shapes()
    for (let j = 0; j < 12; j++) s.box(0x928273, 0, j * h - 0.1, j - 5.5, 4, 0.2, 1)
    return [file('steps.glb', binary(s))]
  }
  const yes = importScene(stairs(0.14), { terrain: true })
  assert(yes.info.ready)
  const walk = roundtrip(yes.project).walk
  assert(Math.abs(walk.groundAt(0, 11.5) - walk.groundAt(0, 0.5) - 1.54) < 1e-4)
  const no = importScene(stairs(0.21), { terrain: true })
  assert(!no.info.ready)
  assert(no.info.errors.some((e) => e.code === 'partial'))
  for (const g of slope.meshes)
    for (let j = 0; j < g.pos.length; j += 3) g.pos[j + 1] += (g.pos[j + 2] + 6) * 0.4
  assert(!importScene([file('steep.glb', encodeModel(slope))], { terrain: true }).info.ready)
})

test('lighting belongs to the space and does not leak into a flattened mixed project', () => {
  const a = sampleProject()
  a.parts[1].model.look = 'night'
  a.parts[2].model.look = 'evening'
  const scene = roundtrip(a)
  assert.equal(scene.parts[1].model.look, 'night')
  assert.equal(scene.parts[2].model.look, 'evening')
  assert.equal(decodeModel(exportGLB(scene)).look, undefined)
})

test('a batch of independent GLBs and projects is a single all-or-nothing preview', async () => {
  const template = templateGLB('walk')
  const a = file('a.glb', template)
  const b = file('b.worldkit', saveProject(createProject('Second', space('guest', 'Second', template))))
  const result = await ingestFiles([a, b])
  assert.equal(result.info.files, 2)
  assert.equal(result.info.connections.length, 1)
  assert.equal(roundtrip(result.project).parts.length, 2)
  await assert.rejects(ingestFiles([a, file('invalid.glb', text('broken'))]), { fileIndex: 1 })
  assert.deepEqual(a.data, templateGLB('walk'))
})
