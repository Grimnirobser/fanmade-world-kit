import { textureKeys, writePhysical } from './materials.mjs'
import { splatKey, writeSplats } from './splats.mjs'
import { budgets, requireThat } from './geometry.mjs'

function writeMaterial(m, texture, used) {
  const p = { baseColorFactor: m.color, metallicFactor: m.metal, roughnessFactor: m.rough }
  const out = { pbrMetallicRoughness: p, doubleSided: !!m.double }
  if (m.glow) out.emissiveFactor = m.glow
  if (m.alphaMode && m.alphaMode !== 'OPAQUE') {
    out.alphaMode = m.alphaMode
    if (m.alphaMode === 'MASK') out.alphaCutoff = m.cutoff
  }
  if (m.unlit) (out.extensions ??= {}).KHR_materials_unlit = {}
  if (m.strength !== undefined)
    (out.extensions ??= {}).KHR_materials_emissive_strength = { emissiveStrength: m.strength }
  if (m.frames) out.extras = { kitFrames: m.frames }
  function refFor(key) {
    const ref = { index: texture(m[key], m.samplers?.[key]) }
    if (m.channels?.[key]) ref.texCoord = m.channels[key]
    if (m.transforms?.[key]) {
      ref.extensions = { KHR_texture_transform: m.transforms[key] }
      used.add('KHR_texture_transform')
    }
    return ref
  }
  writePhysical(out, m, refFor)
  for (const key of Object.keys(out.extensions ?? {})) used.add(key)
  for (const [key, field] of [
    ['map', 'baseColorTexture'],
    ['orm', 'metallicRoughnessTexture'],
    ['normal', 'normalTexture'],
    ['emissive', 'emissiveTexture'],
    ['ao', 'occlusionTexture']
  ]) {
    if (m[key] === undefined) continue
    const ref = refFor(key)
    if (key === 'normal' && m.normalScale !== undefined) ref.scale = m.normalScale
    if (key === 'ao' && m.occlusionStrength !== undefined) ref.strength = m.occlusionStrength
    const dest = key === 'map' || key === 'orm' ? p : out
    dest[field] = ref
  }
  return out
}

// Write a fresh static GLB. Author paths, arbitrary node names, unused
// buffer ranges, scripts and extra JSON do not enter the output.
export function encodeModel({ meshes, materials, markers, images = [], look, terrain }) {
  const chunks = [],
    views = [],
    accessors = []
  let size = 0
  function append(data) {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    chunks.push([size, bytes])
    const id = views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length }) - 1
    size += Math.ceil(bytes.length / 4) * 4
    return id
  }
  function attr(array, n, position = false) {
    const spec = {
      bufferView: append(array),
      componentType: array instanceof Uint32Array ? 5125 : 5126,
      type: ['', 'SCALAR', 'VEC2', 'VEC3', 'VEC4'][n],
      count: array.length / n
    }
    if (position) {
      spec.min = [Infinity, Infinity, Infinity]
      spec.max = [-Infinity, -Infinity, -Infinity]
      for (let i = 0; i < array.length; i++) {
        spec.min[i % 3] = Math.min(spec.min[i % 3], array[i])
        spec.max[i % 3] = Math.max(spec.max[i % 3], array[i])
      }
    }
    return accessors.push(spec) - 1
  }
  const nodes = [],
    used = new Set()
  const parts = meshes.map(({ pos, index, nor, uv, uv1, color, material, cut, mode, splat }, mesh) => {
    const attributes = { POSITION: attr(pos, 3, true) }
    if (nor) attributes.NORMAL = attr(nor, 3)
    if (uv) attributes.TEXCOORD_0 = attr(uv, 2)
    if (uv1) attributes.TEXCOORD_1 = attr(uv1, 2)
    if (color) attributes.COLOR_0 = attr(color, color.length / (pos.length / 3))
    nodes.push({ mesh })
    const p = { attributes, material }
    if (mode === 0) p.mode = 0
    else p.indices = attr(index, 1)
    if (splat) {
      writeSplats(splat, p, attr)
      used.add(splatKey)
    }
    return {
      primitives: [p],
      ...(cut ? { extras: { kitCut: cut } } : {})
    }
  })
  for (const {
    id,
    frame: [x, y, z, yaw],
    width,
    height
  } of markers) {
    const normalized = Math.atan2(Math.sin(yaw), Math.cos(yaw))
    const angle =
      Math.abs(Math.abs(normalized) - Math.PI) < 1e-10 ? Math.PI : Math.round(normalized * 1e12) / 1e12
    nodes.push({
      name: 'PORTAL_' + id,
      translation: [x, y, z],
      rotation: [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)],
      extras: { width, height }
    })
  }
  const samplers = [],
    textures = images.map((_, source) => ({ source }))
  function texture(source, settings) {
    if (!settings) return source
    const { wrapS, wrapT, magFilter, minFilter } = settings
    settings = { wrapS, wrapT, magFilter, minFilter }
    let sampler = samplers.findIndex((s) => JSON.stringify(s) === JSON.stringify(settings))
    if (sampler < 0) sampler = samplers.push(settings) - 1
    const i = textures.findIndex((t) => t.source === source && t.sampler === sampler)
    return i < 0 ? textures.push({ source, sampler }) - 1 : i
  }
  const doc = {
    asset: { version: '2.0', generator: 'FanMade World Kit' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes: parts,
    materials: materials.map((m) => writeMaterial(m, texture, used)),
    accessors,
    bufferViews: views
  }
  if (look === 'evening' || look === 'night') doc.asset.extras = { kitLight: look }
  if (terrain) (doc.asset.extras ??= {}).kitGround = 'terrain'
  if (images.length) {
    doc.images = images.map(({ bytes, mimeType }) => ({ bufferView: append(bytes), mimeType }))
    doc.textures = textures
    if (samplers.length) doc.samplers = samplers
  }
  if (used.size) doc.extensionsUsed = [...used]
  doc.buffers = [{ byteLength: size }]
  return packGLB(doc, chunks, size)
}

export function packGLB(doc, chunks, size) {
  const json = new TextEncoder().encode(JSON.stringify(doc)),
    len = Math.ceil(json.length / 4) * 4
  requireThat(
    len <= 1024 ** 2 && 28 + len + size <= budgets.file,
    'budget',
    'Export exceeds the GLB budget'
  )
  const bytes = new Uint8Array(28 + len + size),
    header = new DataView(bytes.buffer)
  for (const [offset, n] of [
    [0, 0x46546c67],
    [4, 2],
    [8, bytes.length],
    [12, len],
    [16, 0x4e4f534a],
    [20 + len, size],
    [24 + len, 0x004e4942]
  ]) {
    header.setUint32(offset, n, true)
  }
  bytes.fill(32, 20, 20 + len)
  bytes.set(json, 20)
  for (const [offset, part] of chunks) bytes.set(part, 28 + len + offset)
  return bytes
}

// Project files preserve editable room boundaries. A flattened GLB only
// exports free markers, so another editor can build on its outer edges.
export function exportGLB(assembly) {
  requireThat(assembly.ok, 'invalid', 'Resolve layout and walking errors before exporting')
  const meshes = [],
    materials = [],
    images = [],
    markers = []
  for (const [i, part] of assembly.parts.entries()) {
    const base = materials.length
    for (const m of part.model.materials) {
      const data = { ...m }
      for (const key of textureKeys) if (m[key] !== undefined) data[key] += images.length
      materials.push(data)
    }
    images.push(...part.model.images)
    meshes.push(...part.meshes.map((g) => ({ ...g, material: g.material + base })))
    for (const marker of part.markers)
      if (!marker.linked) {
        const id =
          assembly.parts.length === 1
            ? marker.id
            : ('p' + (i + 1) + '-' + (markers.length + 1) + '-' + marker.id).slice(0, 32)
        markers.push({ ...marker, id })
      }
  }
  requireThat(
    markers.length <= 64 && materials.length <= 512 && images.length <= budgets.images,
    'budget',
    'Too many materials, images or free portals for a single GLB'
  )
  const look = assembly.parts[0].model.look
  return encodeModel({
    meshes,
    materials,
    images,
    markers,
    terrain: assembly.parts.some((p) => p.model.terrain),
    ...(assembly.parts.every((p) => p.model.look === look) ? { look } : {})
  })
}
