// Text and binary polygon importers. Everything is flattened to the same
// bounded, typed representation as a checked GLB before it leaves this module.
import { sh0, pointColors } from './splats.mjs'
import { budgets, requireThat } from './geometry.mjs'
import { textOf, extOf } from './files.mjs'
import { encodeModel } from './export.mjs'

const check = (ok) => requireThat(ok, 'geometry', 'Invalid polygon file')
const budget = (ok) => requireThat(ok, 'budget', 'Polygon file exceeds the scene budget')
const surface = () => ({ color: [1, 1, 1, 1], metal: 0, rough: 0.86, double: true })
const clamp = (n) => Math.min(1, Math.max(n, 0))
const linear = (n) => (clamp(n) <= 0.04045 ? clamp(n) / 12.92 : ((clamp(n) + 0.055) / 1.055) ** 2.4)
function number(value) {
  const n = Number(value)
  check(Number.isFinite(n) && Math.abs(n) <= 1e9)
  return n
}
function tuple(values, dim = 3) {
  check(values.length >= dim)
  return values.slice(0, dim).map(number)
}
function* lines(bytes) {
  const text = textOf(bytes)
  for (let start = 0; start < text.length; ) {
    let end = text.indexOf('\n', start)
    if (end < 0) end = text.length
    budget(end - start <= 65536)
    const line = text.slice(start, end).split('#', 1)[0].trim()
    start = end + 1
    if (line) yield line.split(/\s+/)
  }
}
function polygon(points, ids, indices) {
  check(ids.length >= 3 && ids.length <= 512)
  budget(ids.length + indices.length / 3 - 2 <= budgets.triangles)
  if (ids.length === 3) {
    indices.push(...ids)
    return
  }
  const axis = [0, 0, 0]
  for (let j = 0; j < ids.length; j++) {
    const a = ids[j] * 3,
      b = ids[(j + 1) % ids.length] * 3
    for (let k = 0; k < 3; k++)
      axis[k] +=
        (points[a + ((k + 1) % 3)] - points[b + ((k + 1) % 3)]) *
        (points[a + ((k + 2) % 3)] + points[b + ((k + 2) % 3)])
  }
  const largest = axis.map(Math.abs).indexOf(Math.max(...axis.map(Math.abs)))
  const x = (largest + 1) % 3,
    y = (largest + 2) % 3,
    sign = Math.sign(axis[largest])
  check(sign)
  const cross = (a, b, c) =>
    sign *
    ((points[b * 3 + x] - points[a * 3 + x]) * (points[c * 3 + y] - points[a * 3 + y]) -
      (points[b * 3 + y] - points[a * 3 + y]) * (points[c * 3 + x] - points[a * 3 + x]))
  // Ear clipping preserves concave openings instead of filling a notch.
  let effort = 0
  while (ids.length > 3) {
    let cut = false
    for (let j = 0; j < ids.length; j++) {
      const a = ids.at(j - 1),
        b = ids[j],
        c = ids[(j + 1) % ids.length]
      if (cross(a, b, c) <= 0) continue
      effort += ids.length
      budget(effort <= 500000)
      if (
        ids.some(
          (p) =>
            p !== a &&
            p !== b &&
            p !== c &&
            cross(a, b, p) >= 0 &&
            cross(b, c, p) >= 0 &&
            cross(c, a, p) >= 0
        )
      )
        continue
      indices.push(a, b, c)
      ids.splice(j, 1)
      cut = true
      break
    }
    check(cut)
  }
  indices.push(...ids)
}
function cooked(meshes, materials = [surface()], images = []) {
  budget(meshes.length <= budgets.draws && materials.length <= 512 && images.length <= budgets.images)
  const output = []
  for (const g of meshes) {
    if (!g.index.length) continue
    const mesh = { index: new Uint32Array(g.index), material: g.material ?? 0 }
    for (const k of ['pos', 'nor', 'uv', 'color']) if (g[k]?.length) mesh[k] = new Float32Array(g[k])
    output.push(mesh)
  }
  requireThat(output.length, 'points', 'This file has no polygon faces')
  return encodeModel({ meshes: output, markers: [], materials, images })
}

function obj(file, notices) {
  const v = [],
    vt = [],
    vn = [],
    vc = [],
    libraries = new Map(),
    textures = new Map(),
    images = []
  let corners = 0,
    points = 0,
    material = '',
    readBytes = 0
  const groups = new Map()
  function mtl(raw) {
    const { name, bytes } = file.lookup(raw)
    readBytes += bytes.length
    budget(readBytes <= budgets.file)
    let m
    for (const [k, ...args] of lines(bytes)) {
      if (k === 'newmtl') {
        budget(libraries.size < 512)
        m = surface()
        libraries.set(args.join(' '), m)
      } else if (m) {
        if (k === 'Kd') m.color.splice(0, 3, ...tuple(args).map(clamp))
        else if (k === 'Ke') m.glow = tuple(args).map(clamp)
        else if (k === 'Ns') m.rough = Math.sqrt(2 / (Math.max(0, number(args[0])) + 2))
        else if (k === 'd' || k === 'Tr') {
          const opacity = clamp(number(args.at(-1)))
          m.color[3] = k === 'Tr' ? 1 - opacity : opacity
          m.alphaMode = m.color[3] < 1 ? 'BLEND' : 'OPAQUE'
        } else if (k === 'map_Kd' || k === 'map_Ke') {
          requireThat(
            args.length && !args[0].startsWith('-'),
            'unsupported',
            'Bake material texture options first'
          )
          const image = file.lookup(args.join(' '), name)
          if (!textures.has(image.name)) {
            budget(images.length < budgets.images)
            const mimeType = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }[
              extOf(image.name)
            ]
            requireThat(mimeType, 'image', 'Choose PNG or JPEG textures')
            textures.set(image.name, images.push({ bytes: image.bytes, mimeType }) - 1)
          }
          m[k === 'map_Kd' ? 'map' : 'emissive'] = textures.get(image.name)
          if (k === 'map_Ke') m.glow ??= [1, 1, 1]
        } else if (k.startsWith('map') || /^(bump|norm|disp|refl)$/i.test(k))
          notices.add('materialApprox')
      }
    }
  }
  function readIndex(words, arr, dim) {
    const i = Number(words)
    check(Number.isInteger(i) && i !== 0)
    const at = i < 0 ? arr.length + i * dim : (i - 1) * dim
    check(at >= 0 && at + dim <= arr.length)
    return at
  }
  for (const [tag, ...args] of lines(file.bytes)) {
    if (tag === 'v') {
      budget(v.length < budgets.vertices * 3)
      v.push(...tuple(args))
      if (args.length >= 6) {
        if (!vc.length) while (vc.length < v.length - 3) vc.push(1)
        vc.push(...tuple(args.slice(3)).map(linear))
      } else if (vc.length) vc.push(1, 1, 1)
    } else if (tag === 'vt') {
      budget(vt.length < budgets.vertices * 2)
      const [u, t] = tuple(args, 2)
      vt.push(u, 1 - t)
    } else if (tag === 'vn') {
      budget(vn.length < budgets.vertices * 3)
      vn.push(...tuple(args))
    } else if (tag === 'mtllib') mtl(args.join(' '))
    else if (tag === 'usemtl') material = args.join(' ')
    else if (tag === 'f') {
      check(args.length >= 3 && args.length <= 512)
      corners += args.length - 2
      budget(corners <= budgets.triangles)
      const keys = args[0].split('/')
      const textured = !!keys[1],
        normal = !!keys[2],
        key = material + '|' + textured + '|' + normal
      if (!groups.has(key)) {
        budget(groups.size < budgets.draws)
        groups.set(key, {
          materialName: material,
          pos: [],
          nor: [],
          uv: [],
          color: [],
          index: [],
          byKey: new Map()
        })
      }
      const g = groups.get(key)
      const ids = args.map((item) => {
        const [vi, ti, ni, extra] = item.split('/')
        check(!extra && !!ti === textured && !!ni === normal)
        const a = readIndex(vi, v, 3),
          b = ti ? readIndex(ti, vt, 2) : -1,
          c = ni ? readIndex(ni, vn, 3) : -1
        const code = a + '/' + b + '/' + c
        if (g.byKey.has(code)) return g.byKey.get(code)
        budget(++points <= budgets.vertices)
        const i = g.pos.length / 3
        g.pos.push(...v.slice(a, a + 3))
        if (vc.length) {
          if (!g.color.length) while (g.color.length < i * 3) g.color.push(1)
          g.color.push(...vc.slice(a, a + 3))
        }
        if (b >= 0) g.uv.push(vt[b], vt[b + 1])
        if (c >= 0) g.nor.push(...vn.slice(c, c + 3))
        g.byKey.set(code, i)
        return i
      })
      polygon(g.pos, ids, g.index)
    } else if (tag === 'l' || tag === 'p') notices.add('lines')
  }
  const materials = [],
    meshes = [...groups.values()]
  for (const g of meshes) {
    const m = libraries.get(g.materialName)
    if (!m && g.materialName) notices.add('missingMaterial')
    g.material = materials.push(m ?? surface()) - 1
  }
  return cooked(meshes, materials, images)
}

function stl(bytes, notices) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const n = bytes.length >= 84 ? view.getUint32(80, true) : 0
  let pos
  if (n > 0 && 84 + n * 50 === bytes.length) {
    budget(n * 3 <= budgets.vertices)
    pos = new Float32Array(n * 9)
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 9; j++) pos[i * 9 + j] = view.getFloat32(96 + i * 50 + j * 4, true)
      if (view.getUint16(132 + i * 50, true)) notices.add('materialApprox')
    }
  } else {
    pos = []
    for (const [key, ...args] of lines(bytes)) {
      if (key.toLowerCase() === 'vertex') {
        budget(pos.length < budgets.vertices * 3)
        pos.push(...tuple(args))
      }
    }
  }
  check(pos.length > 0 && pos.length % 9 === 0)
  return cooked([{ pos, index: Uint32Array.from({ length: pos.length / 3 }, (_, i) => i) }])
}

const scalarTypes = new Map()
for (const [names, size, method] of [
  [['char', 'int8'], 1, 'getInt8'],
  [['uchar', 'uint8'], 1, 'getUint8'],
  [['short', 'int16'], 2, 'getInt16'],
  [['ushort', 'uint16'], 2, 'getUint16'],
  [['int', 'int32'], 4, 'getInt32'],
  [['uint', 'uint32'], 4, 'getUint32'],
  [['float', 'float32'], 4, 'getFloat32'],
  [['double', 'float64'], 8, 'getFloat64']
])
  for (const name of names) scalarTypes.set(name, [size, method])

function ply(bytes, notices) {
  const prefix = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(65536, bytes.length)))
  const end = /\r?\nend_header\r?\n/.exec(prefix)
  check(end && prefix.startsWith('ply'))
  const start = end.index + end[0].length
  const elements = []
  let format,
    total = 0
  for (const s of prefix.slice(0, end.index).split(/\r?\n/)) {
    const [tag, a, b, c, d] = s.trim().split(/\s+/)
    if (tag === 'format') format = a
    if (tag === 'element') {
      const count = number(b)
      check(Number.isInteger(count) && count >= 0)
      total += count
      budget(total <= budgets.vertices + budgets.triangles && elements.length < 16)
      elements.push({ name: a, count, props: [] })
    }
    if (tag === 'property') {
      const current = elements.at(-1)
      check(current && current.props.length < 128)
      const list = a === 'list'
      const type = list ? c : a,
        key = list ? d : b
      check(key && scalarTypes.has(type) && (!list || scalarTypes.has(b)))
      current.props.push({ type, key, length: list ? b : null })
    }
  }
  check(['ascii', 'binary_little_endian', 'binary_big_endian'].includes(format))
  const ascii = format === 'ascii',
    little = format === 'binary_little_endian'
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const rows = ascii ? lines(bytes.subarray(start)) : null
  let offset = start,
    line,
    idx = 0
  function read(type) {
    if (ascii) return number(line[idx++])
    const [size, get] = scalarTypes.get(type)
    check(offset + size <= bytes.length)
    const value = data[get](offset, little)
    offset += size
    return value
  }
  const pos = [],
    nor = [],
    color = [],
    index = []
  const scan = { scale: [], rotation: [], dc: [], opacity: [] }
  for (const { name, count, props } of elements) {
    check(props.length)
    if (name === 'vertex' && props.some((p) => p.key.startsWith('f_rest_'))) notices.add('higherBands')
    const colors = ['red', 'green', 'blue']
    for (let i = 0; i < count; i++) {
      if (ascii) {
        line = rows.next().value
        check(line)
        idx = 0
      }
      const v = Object.create(null)
      for (const prop of props) {
        const { type, key, length } = prop
        if (length) {
          const n = read(length)
          check(Number.isSafeInteger(n) && n >= 0 && n <= 512)
          const values = []
          for (let j = 0; j < n; j++) values.push(read(type))
          if (name === 'face' && ['vertex_index', 'vertex_indices'].includes(key)) {
            check(values.every((k) => Number.isSafeInteger(k) && k >= 0 && k < pos.length / 3))
            polygon(pos, values, index)
          }
        } else {
          let value = read(type)
          if (colors.includes(key) && !type.startsWith('float') && type !== 'double')
            value /= type.includes('16') || type === 'ushort' ? 65535 : 255
          v[key] = value
        }
      }
      if (name === 'vertex') {
        budget(pos.length < budgets.vertices * 3)
        pos.push(v.x, v.y, v.z)
        if ('scale_0' in v && 'f_dc_0' in v) {
          budget(scan.opacity.length < budgets.points)
          const q = [v.rot_1, v.rot_2, v.rot_3, v.rot_0],
            norm = Math.hypot(...q)
          check(norm > 0 && q.every(Number.isFinite))
          scan.rotation.push(...q.map((x) => x / norm))
          scan.scale.push(...[v.scale_0, v.scale_1, v.scale_2].map(Math.exp))
          scan.dc.push(v.f_dc_0, v.f_dc_1, v.f_dc_2)
          scan.opacity.push(1 / (1 + Math.exp(-v.opacity)))
        }
        if ('nx' in v) nor.push(v.nx, v.ny, v.nz)
        if ('red' in v) color.push(...colors.map((key) => linear(v[key])))
      }
    }
  }
  if (scan.opacity.length) {
    check(!index.length && scan.opacity.length === pos.length / 3)
    return { pos, index, scan }
  }
  return { pos, nor, color, index }
}
function off(bytes) {
  const records = lines(bytes)
  const [magic, ...args] = records.next().value ?? []
  check(magic === 'OFF' || magic === 'COFF')
  const [count, faces] = tuple(args.length ? args : records.next().value, 2)
  budget(
    Number.isSafeInteger(count) &&
      count > 0 &&
      count <= budgets.vertices &&
      Number.isSafeInteger(faces) &&
      faces >= 0 &&
      faces <= budgets.triangles
  )
  const pos = [],
    color = [],
    index = []
  for (let i = 0; i < count; i++) {
    const row = records.next().value
    pos.push(...tuple(row))
    if (magic === 'COFF') {
      const rgb = tuple(row.slice(3))
      const max = Math.max(...rgb) > 1 ? 255 : 1
      color.push(...rgb.map((x) => linear(x / max)))
    }
  }
  for (let i = 0; i < faces; i++) {
    const [n, ...values] = records.next().value
    const ids = values.slice(0, number(n)).map(number)
    check(ids.length === Number(n) && ids.every((k) => Number.isInteger(k) && k >= 0 && k < count))
    polygon(pos, ids, index)
  }
  return { pos, color, index }
}

export function meshGLB(file, notices) {
  requireThat(file.bytes.length <= budgets.file, 'size', 'Source mesh exceeds 24 MiB')
  if (file.ext === 'obj') return obj(file, notices)
  if (file.ext === 'stl') return stl(file.bytes, notices)
  const mesh =
    file.ext === 'splat'
      ? rawSplats(file.bytes)
      : file.ext === 'ply'
        ? ply(file.bytes, notices)
        : off(file.bytes)
  if (mesh.index.length) return cooked([mesh])
  const count = mesh.pos.length / 3
  budget(count && count <= budgets.points)
  const cloud = { mode: 0, material: 0, pos: new Float32Array(mesh.pos) }
  if (mesh.scan) {
    cloud.splat = { colorSpace: 'srgb_rec709_display' }
    for (const [k, v] of Object.entries(mesh.scan)) cloud.splat[k] = new Float32Array(v)
    cloud.color = pointColors(cloud.splat.dc, cloud.splat.colorSpace)
  } else if (mesh.color.length) cloud.color = new Float32Array(mesh.color)
  return encodeModel({ meshes: [cloud], materials: [{ ...surface(), unlit: true }], markers: [] })
}
function rawSplats(bytes) {
  check(bytes.length > 0 && bytes.length % 32 === 0)
  const count = bytes.length / 32
  budget(count <= budgets.points)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const pos = new Float32Array(count * 3),
    scan = {
      scale: new Float32Array(count * 3),
      rotation: new Float32Array(count * 4),
      opacity: new Float32Array(count),
      dc: new Float32Array(count * 3)
    }
  for (let i = 0; i < count; i++) {
    const b = i * 32
    for (let j = 0; j < 3; j++) {
      pos[3 * i + j] = view.getFloat32(b + j * 4, true)
      scan.scale[3 * i + j] = view.getFloat32(b + 12 + j * 4, true)
      scan.dc[3 * i + j] = (bytes[b + 24 + j] / 255 - 0.5) / sh0
    }
    scan.opacity[i] = bytes[b + 27] / 255
    const q = [29, 30, 31, 28].map((j) => bytes[b + j] - 128)
    const norm = Math.hypot(...q)
    check(norm > 0)
    for (let j = 0; j < 4; j++) scan.rotation[i * 4 + j] = q[j] / norm
  }
  return { pos, index: [], scan }
}
