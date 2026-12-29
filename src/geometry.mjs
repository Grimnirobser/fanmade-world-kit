// Browser and Node share the same static data reader. Meshes are decoded
// directly from typed arrays. Nothing in a file can register a loader.
import { unpack, inspectNodes, transform, compose } from './glb.mjs'
import { physicalNames, readPhysical, texturesOf, textureKeys } from './materials.mjs'
import { splatKey, readSplats, transformSplats, pointColors } from './splats.mjs'
import { checkOpenings } from './openings.mjs'

export const budgets = Object.freeze({
  file: 24 * 1024 ** 2,
  triangles: 300000,
  points: 250000,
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

export function imageSize(bytes, mime) {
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
      if ([192, 193, 194].includes(kind) && n >= 7)
        return [data.getUint16(j + 5), data.getUint16(j + 3)]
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
  const extensions = source.extensions ?? {}
  if (physicalNames.some((key) => extensions[key])) result.physical = readPhysical(extensions, valid)
  if (extensions.KHR_materials_unlit) result.unlit = true
  if (extensions.KHR_materials_emissive_strength) {
    const gain = extensions.KHR_materials_emissive_strength.emissiveStrength ?? 1
    valid(Number.isFinite(gain) && gain >= 0 && gain <= 65504, 'Invalid emissive strength')
    result.strength = gain
  }
  const frames = source.extras?.kitFrames
  if (frames !== undefined) {
    const { columns, rows, count, fps } = frames ?? {}
    valid(
      result.unlit &&
        p.baseColorTexture &&
        [columns, rows, count].every(natural) &&
        columns > 0 &&
        columns <= 32 &&
        rows > 0 &&
        rows <= 32 &&
        count > 0 &&
        count <= columns * rows &&
        Number.isFinite(fps) &&
        fps >= 0.1 &&
        fps <= 30,
      'Invalid flipbook'
    )
    result.frames = { columns, rows, count, fps }
  }
  for (const [key, ref] of Object.entries({
    map: p.baseColorTexture,
    orm: p.metallicRoughnessTexture,
    normal: source.normalTexture,
    emissive: source.emissiveTexture,
    ao: source.occlusionTexture,
    ...texturesOf(extensions)
  })) {
    if (ref === undefined) continue
    const trans = ref?.extensions?.KHR_texture_transform
    const channel = trans?.texCoord ?? ref?.texCoord ?? 0
    valid(ref && [0, 1].includes(channel), 'Expected UV channel 0 or 1')
    if (channel) (result.channels ??= {})[key] = channel
    if (trans) {
      const { offset = [0, 0], scale = [1, 1], rotation = 0 } = trans
      const finite = (v) => Number.isFinite(v) && Math.abs(v) <= 100000
      valid(
        [offset, scale].every((v) => Array.isArray(v) && v.length === 2 && v.every(finite)) &&
          finite(rotation) &&
          !(key === 'map' && result.frames),
        'Invalid texture transform'
      )
      ;(result.transforms ??= {})[key] = { offset, scale, rotation }
    }
    const texture = get(doc.textures, ref.index)
    get(images, texture.source)
    if (texture.sampler !== undefined) {
      const {
        wrapS = 10497,
        wrapT = 10497,
        magFilter = 9729,
        minFilter = 9987
      } = get(doc.samplers, texture.sampler)
      valid(
        [wrapS, wrapT].every((n) => [10497, 33071, 33648].includes(n)) &&
          [9728, 9729].includes(magFilter) &&
          [9728, 9729, 9984, 9985, 9986, 9987].includes(minFilter),
        'Invalid sampler'
      )
      ;(result.samplers ??= {})[key] = { wrapS, wrapT, magFilter, minFilter }
    }
    if (key === 'normal' && ref.scale !== undefined) {
      valid(Number.isFinite(ref.scale) && Math.abs(ref.scale) <= 100, 'Invalid normal scale')
      result.normalScale = ref.scale
    }
    if (key === 'ao' && ref.strength !== undefined) {
      valid(unit(ref.strength), 'Invalid occlusion strength')
      result.occlusionStrength = ref.strength
    }
    result[key] = texture.source
  }
  return result
}

function accessorReader(doc, slice) {
  const kinds = new Map([
    [5120, [1, 'getInt8', 127]],
    [5122, [2, 'getInt16', 32767]],
    [5121, [1, 'getUint8', 255]],
    [5123, [2, 'getUint16', 65535]],
    [5125, [4, 'getUint32', 4294967295]],
    [5126, [4, 'getFloat32', 1]]
  ])
  return (id, count, types, allowed, isIndex = false, raw = false) => {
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
      isIndex || raw || a.componentType === 5126 || a.normalized === true,
      'Expected normalized integer attribute'
    )
    valid(!a.normalized || (a.componentType !== 5126 && !isIndex))
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    const values = isIndex ? new Uint32Array(count) : new Float32Array(count * n)
    for (let i = 0; i < count; i++)
      for (let k = 0; k < n; k++) {
        const value = data[read](offset + i * step + k * size, true) / (a.normalized ? max : 1)
        valid(
          Number.isFinite(value) && (isIndex || Math.abs(value) <= 100000),
          'Non-finite or oversized vertex'
        )
        values[i * n + k] =
          a.normalized && (a.componentType === 5120 || a.componentType === 5122)
            ? Math.max(-1, value)
            : value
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
  if (det < 0 && g.mode !== 0)
    for (let k = 0; k < index.length; k += 3) {
      const n = index[k + 1]
      index[k + 1] = index[k + 2]
      index[k + 2] = n
    }
  return { ...g, pos, nor, index, ...(g.splat ? { splat: transformSplats(g.splat, m, valid) } : {}) }
}

export function measure(meshes, images = []) {
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity]
  let vertices = 0,
    triangles = 0,
    points = 0
  for (const { pos, index, mode, splat } of meshes) {
    vertices += pos.length / 3
    if (mode === 0) points += index.length
    else triangles += index.length / 3
    for (const k of index)
      for (let a = 0; a < 3; a++) {
        const v = pos[k * 3 + a]
        const r = splat
          ? 3 * Math.max(splat.scale[k * 3], splat.scale[k * 3 + 1], splat.scale[k * 3 + 2])
          : 0
        min[a] = Math.min(min[a], v - r)
        max[a] = Math.max(max[a], v + r)
      }
  }
  return {
    min,
    max,
    vertices,
    triangles,
    ...(points ? { points } : {}),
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
    '__proto__',
    'prototype',
    'constructor'
  ])
  const allowed = new Map()
  for (const mesh of Array.isArray(doc.meshes) ? doc.meshes : [])
    for (const p of Array.isArray(mesh?.primitives) ? mesh.primitives : [])
      if (p?.mode === 0) allowed.set(p, [splatKey])
  for (const node of Array.isArray(doc.nodes) ? doc.nodes : [])
    if (node?.mesh !== undefined) allowed.set(node, ['EXT_mesh_gpu_instancing'])
  for (const m of Array.isArray(doc.materials) ? doc.materials : []) {
    allowed.set(m, ['KHR_materials_emissive_strength', 'KHR_materials_unlit', ...physicalNames])
    for (const ref of [
      m?.pbrMetallicRoughness?.baseColorTexture,
      m?.pbrMetallicRoughness?.metallicRoughnessTexture,
      m?.normalTexture,
      m?.emissiveTexture,
      m?.occlusionTexture,
      ...Object.values(texturesOf(m?.extensions))
    ]) {
      if (ref) allowed.set(ref, ['KHR_texture_transform'])
    }
  }
  for (const key of ['extensionsRequired', 'extensionsUsed']) {
    const names = doc[key] ?? []
    requireThat(
      Array.isArray(names) &&
        names.every((n) =>
          [
            'EXT_mesh_gpu_instancing',
            'KHR_materials_emissive_strength',
            'KHR_materials_unlit',
            'KHR_texture_transform',
            'KHR_mesh_quantization',
            splatKey,
            ...physicalNames
          ].includes(n)
        ),
      'unsupported',
      'Unsupported GLB extension'
    )
  }
  while (pending.length) {
    const obj = pending.pop()
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'extensions')
        requireThat(
          v &&
            typeof v === 'object' &&
            !Array.isArray(v) &&
            Object.keys(v).length &&
            Object.entries(v).every(
              ([key, value]) =>
                allowed.get(obj)?.includes(key) &&
                value &&
                typeof value === 'object' &&
                !Array.isArray(value)
            ),
          'unsupported',
          'Unsupported GLB extension or location'
        )
      requireThat(
        !denied.has(k),
        'unsupported',
        'External files, sparse data, morphs and skins are not supported'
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
  const quant = !!(doc.extensionsRequired ?? []).includes('KHR_mesh_quantization')
  const images = readImages(doc, slice)
  valid(Array.isArray(doc.materials ?? []) && (doc.materials ?? []).length <= 512, 'Too many materials')
  const materials = (doc.materials ?? []).map((m) => readMaterial(m, doc, images))
  let fallback
  const meshes = []
  let instances = false
  let vertices = 0,
    triangles = 0,
    points = 0,
    higherBands = false
  const markers = inspectNodes(doc, (node, world) => {
    if (node.mesh === undefined) return
    const mesh = get(doc.meshes, node.mesh)
    const ext = node.extensions?.EXT_mesh_gpu_instancing
    let transforms
    if (ext) {
      const attrs = ext.attributes
      requireThat(
        attrs &&
          typeof attrs === 'object' &&
          Object.keys(attrs).length > 0 &&
          Object.keys(attrs).every((key) => ['TRANSLATION', 'ROTATION', 'SCALE'].includes(key)),
        'unsupported',
        'Unsupported instance attributes'
      )
      const count = get(doc.accessors, Object.values(attrs)[0]).count
      requireThat(
        natural(count) && count > 0 && count + meshes.length <= 16384,
        'budget',
        'Too many mesh instances'
      )
      const vector = (k) => (attrs[k] === undefined ? null : read(attrs[k], count, ['VEC3'], [5126]))
      const tr = vector('TRANSLATION'),
        sc = vector('SCALE')
      const rot =
        attrs.ROTATION === undefined ? null : read(attrs.ROTATION, count, ['VEC4'], [5126, 5120, 5122])
      transforms = Array.from({ length: count }, (_, i) => {
        let rotation
        if (rot) {
          rotation = Array.from(rot.subarray(i * 4, i * 4 + 4))
          const norm = Math.hypot(...rotation)
          valid(Math.abs(norm - 1) < 0.02, 'Invalid instance rotation')
          rotation = rotation.map((v) => v / norm)
        }
        const vectorAt = (values) =>
          values ? Array.from(values.subarray(i * 3, i * 3 + 3)) : undefined
        return compose(world, transform({ translation: vectorAt(tr), scale: vectorAt(sc), rotation }))
      })
      instances = true
    } else transforms = [world]
    valid(Array.isArray(mesh.primitives) && mesh.primitives.length > 0)
    for (const p of mesh.primitives) {
      valid(p?.attributes && [0, 4].includes(p.mode ?? 4), 'Expected triangle meshes or points')
      const cloud = p.mode === 0
      const attrs = p.attributes
      const n = get(doc.accessors, attrs.POSITION).count
      const m = p.indices === undefined ? n : get(doc.accessors, p.indices).count
      valid(
        natural(n) &&
          natural(m) &&
          (cloud ? n > 0 && m === n && p.indices === undefined : n >= 3 && m >= 3 && m % 3 === 0),
        'Invalid vertex or triangle count'
      )
      vertices += n * transforms.length
      if (cloud) points += n * transforms.length
      else triangles += (m / 3) * transforms.length
      requireThat(
        vertices <= budgets.vertices &&
          triangles <= budgets.triangles &&
          points <= budgets.points &&
          meshes.length + transforms.length <= 16384,
        'budget',
        'Model exceeds the vertex, triangle or draw budget'
      )
      const pos = read(
        attrs.POSITION,
        n,
        ['VEC3'],
        quant ? [5126, 5120, 5121, 5122, 5123] : [5126],
        false,
        quant
      )
      const index =
        p.indices === undefined
          ? Uint32Array.from({ length: n }, (_, i) => i)
          : read(p.indices, m, ['SCALAR'], [5121, 5123, 5125], true)
      valid(
        index.every((i) => i < n),
        'Index outside vertex range'
      )
      const nor =
        attrs.NORMAL === undefined
          ? undefined
          : read(attrs.NORMAL, n, ['VEC3'], quant ? [5126, 5120, 5122] : [5126])
      const uv =
        attrs.TEXCOORD_0 === undefined
          ? undefined
          : read(
              attrs.TEXCOORD_0,
              n,
              ['VEC2'],
              quant ? [5126, 5120, 5121, 5122, 5123] : [5126, 5123, 5121],
              false,
              quant
            )
      const uv1 =
        attrs.TEXCOORD_1 === undefined
          ? undefined
          : read(
              attrs.TEXCOORD_1,
              n,
              ['VEC2'],
              quant ? [5126, 5120, 5121, 5122, 5123] : [5126, 5123, 5121],
              false,
              quant
            )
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
        textureKeys.every((k) => mat[k] === undefined || (mat.channels?.[k] ? uv1 : uv)),
        'Texture requires UV coordinates'
      )
      const splat = readSplats(p, n, read, valid)
      if (
        splat &&
        Object.keys(attrs).some(
          (k) => k.startsWith(splatKey + ':SH_DEGREE_') && !k.startsWith(splatKey + ':SH_DEGREE_0_')
        )
      )
        higherBands = true
      const data = cloud
        ? { mode: 0, ...(splat ? { splat, color: pointColors(splat.dc, splat.colorSpace) } : {}) }
        : {}
      const view = mesh.extras?.kitCut
      const cut = ['roof', 'north', 'south', 'east', 'west'].includes(view) ? view : undefined
      for (const matrix of transforms)
        meshes.push(
          transformMesh(
            { pos, index, nor, uv, ...(uv1 ? { uv1 } : {}), color, material, cut, ...data },
            matrix
          )
        )
    }
  })
  requireThat(meshes.length > 0, 'empty', 'This file has markers but no triangle mesh')
  if (markers.length) {
    const data = { format: 'world-openings/1', place: 'local', revision: '1', openings: markers }
    checkOpenings(data, data)
  }
  const result = meshes.length > budgets.draws || instances ? batchMeshes(meshes, materials) : meshes
  requireThat(result.length <= budgets.draws, 'budget', 'Too many draw calls after batching')
  const stats = measure(result, images)
  return {
    meshes: result,
    ...(doc.asset.extras?.kitGround === 'terrain' ? { terrain: true } : {}),
    ...(['evening', 'night'].includes(doc.asset.extras?.kitLight)
      ? { look: doc.asset.extras.kitLight }
      : {}),
    markers,
    materials,
    images,
    stats,
    ...(higherBands ? { higherBands: true } : {}),
    ...(fallback !== undefined && stats.triangles ? { missingMaterial: true } : {})
  }
}

// Preserve draw order for blended surfaces. Only combine opaque primitives
// with the same shading, attribute layout and visibility controls.
export function batchMeshes(meshes, materials) {
  const groups = new Map(),
    keys = materials.map((m) => JSON.stringify(m))
  for (const g of meshes) {
    const key =
      g.mode === 0 || materials[g.material].alphaMode === 'BLEND'
        ? g
        : [
            keys[g.material],
            g.cut,
            !!g.nor,
            !!g.uv,
            !!g.uv1,
            g.color ? (g.color.length * 3) / g.pos.length : 0
          ].join('|')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(g)
  }
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0]
    const result = { ...group[0] }
    for (const attr of ['pos', 'nor', 'uv', 'uv1', 'color', 'index']) {
      if (!result[attr]) continue
      const n = group.reduce((s, g) => s + g[attr].length, 0)
      const data = new result[attr].constructor(n)
      let offset = 0,
        base = 0
      for (const g of group) {
        if (attr === 'index') {
          for (const v of g.index) data[offset++] = v + base
          base += g.pos.length / 3
        } else {
          data.set(g[attr], offset)
          offset += g[attr].length
        }
      }
      result[attr] = data
    }
    return result
  })
}
