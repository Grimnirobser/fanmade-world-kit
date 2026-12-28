// Browser and Node share the same static data reader. Meshes are decoded
// directly from typed arrays. Nothing in a file can register a loader.
import { unpack, inspectNodes } from './glb.mjs'
import { checkOpenings } from './openings.mjs'

export const budgets = Object.freeze({
  file: 24 * 1024 ** 2,
  triangles: 300000,
  vertices: 550000,
  draws: 384,
  images: 24,
  pixels: 16 * 1024 ** 2,
  markers: 64,
  parts: 12,
  project: 48 * 1024 ** 2
})

export class KitError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'KitError'
    this.code = code
  }
}
export function requireThat(ok, code, message) {
  if (!ok) throw new KitError(code, message)
}
const valid = (ok, message = 'Invalid mesh data') => requireThat(ok, 'geometry', message)
const natural = (n) => Number.isSafeInteger(n) && n >= 0
function get(items, i) {
  valid(
    Array.isArray(items) && natural(i) && i < items.length && items[i] && typeof items[i] === 'object',
    'Invalid GLB reference'
  )
  return items[i]
}

function imageSize(bytes, mime) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  if (
    mime === 'image/png' &&
    bytes.length >= 33 &&
    data.getUint32(0) === 0x89504e47 &&
    data.getUint32(4) === 0x0d0a1a0a &&
    data.getUint32(8) === 13 &&
    data.getUint32(12) === 0x49484452
  ) {
    return [data.getUint32(16), data.getUint32(20)]
  }
  if (mime === 'image/jpeg' && bytes.length > 10 && data.getUint16(0) === 0xffd8) {
    let j = 2
    while (j + 8 < bytes.length && bytes[j++] === 255) {
      while (bytes[j] === 255) j++
      const kind = bytes[j++]
      if (j + 7 > bytes.length || kind === 218) break
      const n = data.getUint16(j)
      if (n < 2 || j + n > bytes.length) break
      if ([192, 193, 194].includes(kind) && n >= 7) return [data.getUint16(j + 5), data.getUint16(j + 3)]
      j += n
    }
  }
  throw new KitError('image', 'Only embedded PNG or JPEG textures with valid dimensions are supported')
}

function readImages(doc, slice) {
  let pixels = 0
  const imgs = doc.images ?? []
  requireThat(Array.isArray(imgs) && imgs.length <= budgets.images, 'textures', 'Too many textures')
  return imgs.map((image) => {
    const bytes = slice(image.bufferView).bytes
    const [width, height] = imageSize(bytes, image.mimeType)
    pixels += width * height
    requireThat(
      width && height && width <= 4096 && height <= 4096 && pixels <= budgets.pixels,
      'pixels',
      'Texture dimensions exceed the budget'
    )
    return { bytes, width, height, mimeType: image.mimeType }
  })
}

function readMaterial(source, doc, images) {
  valid(source && typeof source === 'object', 'Invalid material')
  const p = source.pbrMetallicRoughness ?? {}
  const unit = (x) => Number.isFinite(x) && x >= 0 && x <= 1
  const color = p.baseColorFactor ?? [1, 1, 1, 1],
    glow = source.emissiveFactor ?? [0, 0, 0]
  const metal = p.metallicFactor ?? 1,
    rough = p.roughnessFactor ?? 1
  valid(
    Array.isArray(color) &&
      color.length === 4 &&
      color.every(unit) &&
      Array.isArray(glow) &&
      glow.length === 3 &&
      glow.every(unit) &&
      unit(metal) &&
      unit(rough),
    'Invalid PBR values'
  )
  const alphaMode = source.alphaMode ?? 'OPAQUE'
  valid(
    ['MASK', 'BLEND', 'OPAQUE'].includes(alphaMode) && unit(source.alphaCutoff ?? 0.5),
    'Invalid alpha mode'
  )
  const result = {
    color,
    glow,
    rough,
    metal,
    double: source.doubleSided === true,
    alphaMode,
    cutoff: source.alphaCutoff ?? 0.5
  }
  for (const [key, ref] of Object.entries({
    map: p.baseColorTexture,
    orm: p.metallicRoughnessTexture,
    normal: source.normalTexture,
    emissive: source.emissiveTexture,
    ao: source.occlusionTexture
  })) {
    if (ref === undefined) continue
    valid(ref && (ref.texCoord ?? 0) === 0, 'Only the first UV set is supported')
    const texture = get(doc.textures, ref.index)
    get(images, texture.source)
    result[key] = texture.source
  }
  return result
}

function accessorReader(doc, slice) {
  const kinds = new Map([
    [5121, [1, 'getUint8', 255]],
    [5123, [2, 'getUint16', 65535]],
    [5125, [4, 'getUint32', 4294967295]],
    [5126, [4, 'getFloat32', 1]]
  ])
  return (id, count, types, allowed, isIndex = false) => {
    const a = get(doc.accessors, id)
    valid(
      types.includes(a.type) && allowed.includes(a.componentType) && a.count === count,
      'Unsupported attribute type or count'
    )
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type]
    const [size, read, max] = kinds.get(a.componentType)
    const { bytes, stride } = slice(a.bufferView)
    const offset = a.byteOffset ?? 0,
      step = stride ?? size * n
    valid(
      natural(offset) &&
        size * n <= step &&
        step <= 252 &&
        natural(step) &&
        step % size === 0 &&
        offset + step * (count - 1) + size * n <= bytes.length &&
        (!isIndex || !stride),
      'Attribute outside its buffer view'
    )
    valid(
      isIndex || a.componentType === 5126 || a.normalized === true,
      'Expected normalized integer attribute'
    )
    valid(!a.normalized || (a.componentType !== 5126 && !isIndex))
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    const values = isIndex ? new Uint32Array(count) : new Float32Array(count * n)
    for (let i = 0; i < count; i++)
      for (let k = 0; k < n; k++) {
        const value = data[read](offset + i * step + k * size, true) / (isIndex ? 1 : max)
        valid(
          Number.isFinite(value) && (isIndex || Math.abs(value) <= 100000),
          'Non-finite or oversized vertex'
        )
        values[i * n + k] = value
      }
    return values
  }
}

// Apply node transforms once. Normals use the inverse transpose. Reversing a
// mirrored triangle's winding keeps its visible side consistent after baking.
export function transformMesh(g, m) {
  const [a, b, c, , d, e, f, , h, i, j, , x, y, z] = m
  const cof = [
    e * j - i * f,
    h * f - d * j,
    d * i - h * e,
    i * c - b * j,
    a * j - h * c,
    h * b - a * i,
    b * f - e * c,
    d * c - a * f,
    a * e - b * d
  ]
  const det = a * cof[0] + b * cof[1] + c * cof[2]
  valid(
    m.every(Number.isFinite) && Number.isFinite(det) && Math.abs(det) > 1e-12,
    'Degenerate node transform'
  )
  const aligned =
    a === 1 && e === 1 && j === 1 && b === 0 && c === 0 && d === 0 && f === 0 && h === 0 && i === 0
  const pos = g.pos.slice(),
    nor = g.nor?.slice(),
    index = det < 0 ? g.index.slice() : g.index
  for (let k = 0; k < pos.length; k += 3) {
    const u = pos[k],
      v = pos[k + 1],
      w = pos[k + 2]
    pos[k] = a * u + d * v + h * w + x
    pos[k + 1] = b * u + e * v + i * w + y
    pos[k + 2] = c * u + f * v + j * w + z
    valid(
      Math.max(Math.abs(pos[k]), Math.abs(pos[k + 1]), Math.abs(pos[k + 2])) <= 100000,
      'Transform outside coordinate budget'
    )
    if (nor) {
      const l = nor[k],
        t = nor[k + 1],
        r = nor[k + 2]
      // Preserve unit Float32 normals when rereading a baked transform.
      if (aligned && Math.abs(l * l + t * t + r * r - 1) < 1e-6) continue
      const nx = cof[0] * l + cof[3] * t + cof[6] * r,
        ny = cof[1] * l + cof[4] * t + cof[7] * r,
        nz = cof[2] * l + cof[5] * t + cof[8] * r
      const mag = Math.hypot(nx, ny, nz) * Math.sign(det)
      if (mag) {
        nor[k] = nx / mag
        nor[k + 1] = ny / mag
        nor[k + 2] = nz / mag
      }
    }
  }
  if (det < 0)
    for (let k = 0; k < index.length; k += 3) {
      const n = index[k + 1]
      index[k + 1] = index[k + 2]
      index[k + 2] = n
    }
  return { ...g, pos, nor, index }
}

export function measure(meshes, images = []) {
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity]
  let vertices = 0,
    triangles = 0
  for (const { pos, index } of meshes) {
    vertices += pos.length / 3
    triangles += index.length / 3
    for (const k of index)
      for (let a = 0; a < 3; a++) {
        const v = pos[k * 3 + a]
        min[a] = Math.min(min[a], v)
        max[a] = Math.max(max[a], v)
      }
  }
  return {
    min,
    max,
    vertices,
    triangles,
    draws: meshes.length,
    textures: images.length,
    pixels: images.reduce((sum, im) => sum + im.width * im.height, 0)
  }
}

export function decodeModel(input) {
  const { doc, bin } = unpack(input)
  requireThat(
    bin &&
      doc.buffers?.length === 1 &&
      natural(doc.buffers[0]?.byteLength) &&
      bin.length >= doc.buffers[0].byteLength &&
      bin.length - doc.buffers[0].byteLength <= 3,
    'buffer',
    'Expected an embedded binary buffer'
  )
  const pending = [doc]
  const denied = new Set([
    'uri',
    'sparse',
    'skin',
    'skins',
    'targets',
    'extensions',
    'extensionsRequired',
    'extensionsUsed',
    '__proto__',
    'prototype',
    'constructor'
  ])
  while (pending.length) {
    for (const [k, v] of Object.entries(pending.pop())) {
      requireThat(
        !denied.has(k),
        'unsupported',
        'External files, extensions, sparse data, morphs and skins are not supported'
      )
      if (v && typeof v === 'object') pending.push(v)
    }
  }
  const slice = (id) => {
    const view = get(doc.bufferViews, id)
    const offset = view.byteOffset ?? 0,
      len = view.byteLength
    valid(
      view.buffer === 0 &&
        natural(offset) &&
        natural(len) &&
        len > 0 &&
        offset + len <= doc.buffers[0].byteLength,
      'Invalid buffer view'
    )
    return { bytes: bin.subarray(offset, offset + len), stride: view.byteStride }
  }
  const read = accessorReader(doc, slice)
  const images = readImages(doc, slice)
  valid(Array.isArray(doc.materials ?? []) && (doc.materials ?? []).length <= 512, 'Too many materials')
  const materials = (doc.materials ?? []).map((m) => readMaterial(m, doc, images))
  let fallback
  const meshes = []
  let vertices = 0,
    triangles = 0
  const markers = inspectNodes(doc, (node, world) => {
    if (node.mesh === undefined) return
    const mesh = get(doc.meshes, node.mesh)
    valid(Array.isArray(mesh.primitives) && mesh.primitives.length > 0)
    for (const p of mesh.primitives) {
      valid(p?.attributes && (p.mode ?? 4) === 4, 'Expected triangle meshes')
      const attrs = p.attributes
      const n = get(doc.accessors, attrs.POSITION).count
      const m = p.indices === undefined ? n : get(doc.accessors, p.indices).count
      valid(
        natural(n) && n >= 3 && natural(m) && m >= 3 && m % 3 === 0,
        'Invalid vertex or triangle count'
      )
      vertices += n
      triangles += m / 3
      requireThat(
        vertices <= budgets.vertices && triangles <= budgets.triangles && meshes.length < budgets.draws,
        'budget',
        'Model exceeds the vertex, triangle or draw budget'
      )
      const pos = read(attrs.POSITION, n, ['VEC3'], [5126])
      const index =
        p.indices === undefined
          ? Uint32Array.from({ length: n }, (_, i) => i)
          : read(p.indices, m, ['SCALAR'], [5121, 5123, 5125], true)
      valid(
        index.every((i) => i < n),
        'Index outside vertex range'
      )
      const nor = attrs.NORMAL === undefined ? undefined : read(attrs.NORMAL, n, ['VEC3'], [5126])
      const uv =
        attrs.TEXCOORD_0 === undefined
          ? undefined
          : read(attrs.TEXCOORD_0, n, ['VEC2'], [5126, 5123, 5121])
      const color =
        attrs.COLOR_0 === undefined
          ? undefined
          : read(attrs.COLOR_0, n, ['VEC3', 'VEC4'], [5126, 5123, 5121])
      if (color)
        valid(
          color.every((x) => x >= 0 && x <= 1),
          'Invalid vertex colour'
        )
      if (p.material === undefined && fallback === undefined) {
        fallback = materials.length
        materials.push(readMaterial({ pbrMetallicRoughness: { metallicFactor: 0 } }, doc, images))
      }
      const material = p.material === undefined ? fallback : p.material
      if (p.material !== undefined) get(doc.materials, material)
      const mat = get(materials, material)
      valid(
        uv || ['map', 'normal', 'orm', 'ao', 'emissive'].every((k) => mat[k] === undefined),
        'Texture requires UV coordinates'
      )
      const view = mesh.extras?.kitCut
      const cut = ['roof', 'north', 'south', 'east', 'west'].includes(view) ? view : undefined
      meshes.push(transformMesh({ pos, index, nor, uv, color, material, cut }, world))
    }
  })
  requireThat(meshes.length > 0, 'empty', 'This file has markers but no triangle mesh')
  if (markers.length) {
    const data = { format: 'world-openings/1', place: 'local', revision: '1', openings: markers }
    checkOpenings(data, data)
  }
  const stats = measure(meshes, images)
  return { meshes, markers, materials, images, stats }
}
