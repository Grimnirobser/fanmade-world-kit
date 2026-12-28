import { budgets, requireThat } from './geometry.mjs'

function writeMaterial(m) {
  const p = { baseColorFactor: m.color, metallicFactor: m.metal, roughnessFactor: m.rough }
  const out = { pbrMetallicRoughness: p, doubleSided: !!m.double }
  if (m.glow) out.emissiveFactor = m.glow
  if (m.alphaMode && m.alphaMode !== 'OPAQUE') {
    out.alphaMode = m.alphaMode
    if (m.alphaMode === 'MASK') out.alphaCutoff = m.cutoff
  }
  if (m.map !== undefined) p.baseColorTexture = { index: m.map }
  if (m.orm !== undefined) p.metallicRoughnessTexture = { index: m.orm }
  if (m.normal !== undefined) out.normalTexture = { index: m.normal }
  if (m.emissive !== undefined) out.emissiveTexture = { index: m.emissive }
  if (m.ao !== undefined) out.occlusionTexture = { index: m.ao }
  return out
}

// Write a fresh static GLB. Author paths, arbitrary node names, unused
// buffer ranges, scripts and extra JSON do not enter the output.
export function encodeModel({ meshes, materials, markers, images = [] }) {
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
  const nodes = []
  const parts = meshes.map(({ pos, index, nor, uv, color, material, cut }, mesh) => {
    const attributes = { POSITION: attr(pos, 3, true) }
    if (nor) attributes.NORMAL = attr(nor, 3)
    if (uv) attributes.TEXCOORD_0 = attr(uv, 2)
    if (color) attributes.COLOR_0 = attr(color, color.length / (pos.length / 3))
    nodes.push({ mesh })
    return {
      primitives: [{ attributes, material, indices: attr(index, 1) }],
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
  const doc = {
    asset: { version: '2.0', generator: 'FanMade World Kit' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes: parts,
    materials: materials.map(writeMaterial),
    accessors,
    bufferViews: views
  }
  if (images.length) {
    doc.images = images.map(({ bytes, mimeType }) => ({ bufferView: append(bytes), mimeType }))
    doc.textures = images.map((_, source) => ({ source }))
  }
  doc.buffers = [{ byteLength: size }]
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
      for (const key of ['map', 'orm', 'normal', 'emissive', 'ao'])
        if (m[key] !== undefined) data[key] += images.length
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
  return encodeModel({ meshes, materials, images, markers })
}
