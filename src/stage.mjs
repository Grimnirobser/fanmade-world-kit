import { transformMesh, measure, requireThat, budgets, imageSize } from './geometry.mjs'
import { encodeModel } from './export.mjs'
import { space } from './project.mjs'
import { worldPoint } from './layout.mjs'
import { shapes } from './templates/shapes.mjs'
import { floorFrame } from './entrances.mjs'

export function convertAxes(part, scale = 1, up = 'Y') {
  requireThat(
    Number.isFinite(scale) && scale > 0 && scale <= 1000 && ['Y', 'Z', 'X'].includes(up),
    'scale',
    'Invalid units or up direction'
  )
  if (scale === 1 && up === 'Y') return part
  requireThat(
    up === 'Y' || !part.model.markers.length,
    'axis',
    'Reorient the source before adding upright markers'
  )
  const matrix = {
    X: [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0],
    Y: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
    Z: [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0]
  }[up].map((v) => v * scale)
  matrix.push(0, 0, 0, 1)
  const meshes = part.model.meshes.map((g) => transformMesh(g, matrix))
  const markers = part.model.markers.map((d) => ({
    ...d,
    frame: d.frame.map((v, i) => (i === 3 ? v : v * scale)),
    width: d.width * scale,
    height: d.height * scale
  }))
  return space(part.id, part.name, encodeModel({ ...part.model, meshes, markers }))
}

function plinth(media) {
  const s = shapes()
  const { box, bar, pot, foliage, section } = s
  const basalt = 0x344345,
    bronze = 0xbc8a4f,
    limestone = 0xcac0b0
  box(0x635a55, 0, -0.13, 0, 8, 0.23, 8)
  for (let j = 0; j < 10; j++)
    for (let i = 0; i < 10; i++) {
      const tile = [limestone, 0xd5c8b7, 0xc9bda9, 0xc4b8a8][(i * 3 + 5 * j) % 4]
      box(tile, 0.8 * i - 3.6, -0.018, 0.8 * j - 3.6, 0.797, 0.036, 0.797)
    }
  for (const x of [-3.68, 3.68]) {
    box(bronze, x, 0.001, 0, 0.022, 0.002, 8)
    box(basalt, x, 0.12, -0.14, 0.1, 0.24, 7.43)
    for (let i = -3; i <= 3; i++) {
      box(basalt, x, 1.895, i, 0.095, 3.79, 0.095)
      box(bronze, x, 0.35, i, 0.127, 0.7, 0.127)
    }
    box(bronze, x, 0.94, -0.14, 0.08, 0.06, 7.43)
    section('roof', () => box(basalt, x, 3.8, -0.12, 0.21, 0.22, 7.48))
  }
  for (const x of [-3.15, 3.15])
    for (const z of [-2.27, 2.56]) {
      pot(0x94694a, x, 0, z, 0.22, 0.54, 0.34, 12)
      pot(0x634735, x, 0.54, z, 0.3, 0.025)
      foliage(0x476657, x, 1.06, z, 0.49, 0.59, 0.46)
    }
  if (!media) {
    box(basalt, 0, 0.213, 0, 3.65, 0.426, 3.65)
    box(bronze, 0, 0.44, 0, 3.71, 0.035, 3.71)
    box(0xeee5d3, 0, 0.49, 0, 3.8, 0.07, 3.8)
    for (const side of [-1, 1]) {
      box(0x3f5b5a, side * 3.68, 1.59, -3.76, 0.22, 3.18, 0.28)
      bar(0xffce80, [side * 3.54, 1, -3.76], [side * 3.54, 2.33, -3.76], 0.075)
    }
  } else {
    section('north', () => {
      box(basalt, 0, 2, -3.48, 7.5, 4, 0.18)
      for (let i = -19; i <= 19; i++) box(0x96623d, i * 0.19, 1.97, -3.34, 0.139, 3.94, 0.13)
    })
    section('roof', () => {
      for (let i = 0; i < 20; i++) box(0x926744, 0, 3.85, -3.43 + i * 0.365, 7.5, 0.105, 0.128)
      for (let i = 0; i < 4; i++) box(0xffda99, 0, 3.755, -2.5 + i * 1.57, 5.1, 0.052, 0.064)
    })
  }
  return s
}
const entrance = () => [{ id: 'entry', frame: [0, 0, 4, Math.PI], width: 1.4, height: 2.35 }]

// Explicit alternative for a sculpture or a closed facade. The original
// file remains untouched. A scaled copy sits above an independent floor.
export function exhibit(part) {
  const { min, max } = part.model.stats
  const scale = Math.min(
    3.57 / Math.max(max[0] - min[0], max[2] - min[2]),
    3.12 / (max[1] - min[1]),
    1000
  )
  requireThat(Number.isFinite(scale) && scale > 0, 'scale', 'No usable exhibit bounds')
  const matrix = [
    scale,
    0,
    0,
    0,
    0,
    scale,
    0,
    0,
    0,
    0,
    scale,
    0,
    (-(min[0] + max[0]) * scale) / 2,
    0.529 - min[1] * scale,
    (-(min[2] + max[2]) * scale) / 2,
    1
  ]
  const room = plinth(false).finish(entrance())
  const base = room.materials.length
  for (const mesh of part.model.meshes)
    room.meshes.push({ ...transformMesh(mesh, matrix), material: base + mesh.material, cut: undefined })
  room.images = part.model.images
  room.materials.push(...part.model.materials)
  return { part: space(part.id, part.name, encodeModel(room)), scale }
}

export function screenRoom(id, name, { bytes, mimeType, frames }) {
  const [w, h] = imageSize(bytes, mimeType)
  const aspect = w / (frames?.columns ?? 1) / (h / (frames?.rows ?? 1))
  const width = Math.min(5.73, 3.15 * aspect),
    height = width / aspect
  const stage = plinth(true)
  stage.box(0x59402a, 0, 1.91, -3.184, width + 0.25, height + 0.25, 0.158)
  stage.box(0xc29150, 0, 1.91, -3.09, width + 0.177, height + 0.177, 0.033)
  stage.box(0x121c1e, 0, 1.91, -3.048, width + 0.118, height + 0.118, 0.068)
  const model = stage.finish(entrance())
  model.images = [{ bytes, mimeType }]
  model.materials.push({ color: [1, 1, 1, 1], rough: 1, metal: 0, unlit: true, map: 0, frames })
  const l = -width / 2,
    r = -l,
    t = 1.91 + height / 2,
    b = 1.91 - height / 2,
    z = -3.005
  model.meshes.push({
    material: 1,
    pos: new Float32Array([l, b, z, r, b, z, r, t, z, l, t, z]),
    uv: new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]),
    index: new Uint32Array([0, 1, 2, 0, 2, 3])
  })
  return space(id, name, encodeModel(model))
}

// Window an oversized source in metres, interpolating every vertex attribute
// on the boundary. Nothing outside this explicit selection is published.
export function district(part, { size = 24, center } = {}) {
  const f = floorFrame(part.model)
  requireThat(
    f && Number.isFinite(size) && size >= 4 && size <= 36,
    'extent',
    'Choose a level region 4 to 36 metres wide'
  )
  const [x, level, z, yaw] = f.frame
  const [u, v] = center ?? [x, z]
  requireThat(Number.isFinite(u) && Number.isFinite(v), 'extent', 'Invalid district centre')
  const r = size / 2
  const frame = [u, level, v, yaw]
  const meshes = clipMeshes(
    part,
    frame,
    [
      [0, -1, r],
      [0, 1, r],
      [2, -1, r],
      [2, 1, r]
    ],
    false
  )
  const model = { ...part.model, meshes, markers: [], stats: measure(meshes, part.model.images) }
  return { part: { ...part, model }, frame, size }
}

function clipMeshes(part, [u, level, v, yaw], planes, subtract) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw)
  const matrix = [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, -u * c + v * s, -level, -u * s - v * c, 1]
  const meshes = []
  let verts = 0,
    tris = 0
  for (const g of part.model.meshes) {
    requireThat(g.mode !== 0, 'points', 'Mesh editing requires triangle faces')
    const m = transformMesh(g, matrix)
    const keys = ['pos', 'nor', 'uv', 'uv1', 'color'].filter((k) => m[k])
    const channels = keys.map((k) => [k, (m[k].length * 3) / m.pos.length])
    const out = Object.fromEntries(keys.map((k) => [k, []]))
    const index = [],
      mapped = new Map()
    function vertex(i) {
      const a = []
      for (const [k, n] of channels) for (let j = 0; j < n; j++) a.push(m[k][i * n + j])
      a.source = i
      return a
    }
    function push(p) {
      if (p.source !== undefined && mapped.has(p.source)) return mapped.get(p.source)
      const i = out.pos.length / 3
      requireThat(++verts <= budgets.vertices, 'budget', 'Too many vertices in this selection')
      let j = 0
      for (const [k, n] of channels) for (let a = 0; a < n; a++) out[k].push(p[j++])
      if (p.source !== undefined) mapped.set(p.source, i)
      return i
    }
    function emit(poly) {
      if (poly.length < 3) return
      const ids = poly.map(push)
      for (let j = 2; j < ids.length; j++) {
        requireThat(++tris <= budgets.triangles, 'budget', 'Too many triangles in this selection')
        index.push(ids[0], ids[j - 1], ids[j])
      }
    }
    for (let i = 0; i < m.index.length; i += 3) {
      let poly = [vertex(m.index[i]), vertex(m.index[i + 1]), vertex(m.index[i + 2])]
      const outside = planes.some(([axis, sign, r]) => poly.every((p) => p[axis] * sign > r))
      if (outside) {
        if (subtract) emit(poly)
        continue
      }
      for (const [axis, sign, r] of planes) {
        if (!poly.length) break
        const inside = [],
          outside = []
        let a = poly.at(-1)
        for (const b of poly) {
          const before = a[axis] * sign <= r,
            after = b[axis] * sign <= r
          if (before !== after) {
            const t = (r * sign - a[axis]) / (b[axis] - a[axis])
            const p = a.map((q, j) => (j === axis ? r * sign : q + (b[j] - q) * t))
            inside.push(p)
            outside.push(p)
          }
          if (after) inside.push(b)
          else outside.push(b)
          a = b
        }
        if (subtract) emit(outside)
        poly = inside
      }
      if (!subtract) emit(poly)
    }
    if (index.length) {
      for (const k of keys) out[k] = new Float32Array(out[k])
      meshes.push({ ...out, index: new Uint32Array(index), material: g.material, cut: g.cut })
    }
  }
  requireThat(meshes.length, 'empty', 'Nothing in this window')
  return meshes
}

// Optional edit on a copy. The author explicitly chooses a side and a
// lateral offset. A passage is never cut during ordinary door discovery.
export function doorway(
  part,
  { side = 'north', offset = 0, width = 1.4, height = 2.35, depth = 0.45 } = {}
) {
  const f = floorFrame(part.model)
  requireThat(
    f && ['north', 'south', 'west', 'east'].includes(side),
    'floor',
    'Specify a level floor and a side'
  )
  const [w, d] = [f.width, f.depth]
  const span = ['north', 'south'].includes(side) ? w : d
  requireThat(
    [offset, width, height, depth].every(Number.isFinite) &&
      width >= 0.75 &&
      width <= 4 &&
      height >= 2.05 &&
      height <= 4.5 &&
      depth >= 0.1 &&
      depth <= 1.2 &&
      Math.abs(offset) + width / 2 + 0.1 < span / 2,
    'scale',
    'Opening does not fit this side'
  )
  const relative = {
    north: [offset, 0, -d / 2, 0],
    south: [-offset, 0, d / 2, Math.PI],
    west: [-w / 2, 0, -offset, Math.PI / 2],
    east: [w / 2, 0, offset, -Math.PI / 2]
  }[side]
  const frame = worldPoint(f.frame, relative)
  const r = width / 2 + 0.052
  const planes = [
    [0, -1, r],
    [0, 1, r],
    [1, -1, -0.002],
    [1, 1, height + 0.055],
    [2, -1, 0.28],
    [2, 1, depth]
  ]
  const meshes = clipMeshes(part, frame, planes, true)
  const trim = shapes()
  const center = (depth - 0.025) / 2
  for (const sign of [-1, 1]) {
    trim.box(0x665341, sign * (r - 0.026), height / 2, center, 0.052, height, depth + 0.025)
    trim.box(0xa88458, sign * (r + 0.008), height / 2, -0.016, 0.114, height, 0.032)
  }
  trim.box(0x715c47, 0, height + 0.027, center, 2 * r, 0.054, depth + 0.025)
  const { materials, meshes: extras } = trim.finish([])
  const slot = part.model.materials.length
  const model = {
    ...part.model,
    meshes: [...meshes, ...extras.map((g) => ({ ...g, material: slot }))],
    materials: [...part.model.materials, ...materials],
    markers: [{ id: 'entry', frame: [0, 0, 0, 0], width, height }]
  }
  model.stats = measure(model.meshes, model.images)
  return { part: { ...part, model }, frame }
}
