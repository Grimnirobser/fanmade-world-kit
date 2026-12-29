// Local-only virtual file set. Never fetch paths described by a model.
import { budgets, requireThat } from './geometry.mjs'
import { fromBase64 } from './project.mjs'
import { unpack } from './glb.mjs'
import { packGLB } from './export.mjs'

export const textOf = (data) => new TextDecoder('utf-8', { fatal: true }).decode(data)
export const extOf = (name) => name.toLowerCase().split('.').at(-1)
export function localPath(raw) {
  requireThat(
    typeof raw === 'string' &&
      raw.length > 0 &&
      raw.length <= 1024 &&
      !/[\\:?#\x00-\x1f]/u.test(raw) &&
      !raw.startsWith('/'),
    'external',
    'Select local resources only'
  )
  const parts = raw.split('/').filter((v) => v !== '.')
  requireThat(
    parts.every((p) => p && p !== '..'),
    'external',
    'Invalid local resource path'
  )
  return parts.join('/')
}

export function fileSet(files) {
  requireThat(
    Array.isArray(files) && files.length > 0 && files.length <= 65,
    'bundle',
    'Choose one model and its local files'
  )
  const entries = new Map(),
    sources = []
  let size = 0
  for (const file of files) {
    const name = localPath(file.name),
      ext = extOf(name)
    const bytes = file.data instanceof ArrayBuffer ? new Uint8Array(file.data) : file.data
    requireThat(bytes instanceof Uint8Array && bytes.byteLength > 0, 'size', 'Empty or invalid file')
    size += bytes.byteLength
    requireThat(size <= budgets.project, 'size', 'Selection exceeds 48 MiB')
    requireThat(!entries.has(name), 'bundle', 'Duplicate file name')
    entries.set(name, bytes)
    if (['worldkit', 'gltf', 'glb', 'obj', 'stl', 'ply', 'off', 'fbx', 'splat'].includes(ext))
      sources.push({ name, ext, bytes })
  }
  requireThat(sources.length === 1, 'bundle', 'Select one scene with its textures and buffers')
  const root = sources[0]
  return {
    ...root,
    lookup(raw, from = root.name) {
      const decoded = decodeURIComponent(raw)
      const ref = localPath(decoded),
        dir = from.slice(0, from.lastIndexOf('/') + 1)
      const exact = dir + ref
      if (entries.has(exact)) return { name: exact, bytes: entries.get(exact) }
      // File pickers flatten directories. A unique bare filename can stand in
      // for one missing relative path, never for a URL or a parent reference.
      const leaf = ref.split('/').at(-1)
      const found = [...entries.keys()].filter((n) => n.split('/').at(-1) === leaf)
      requireThat(found.length === 1, 'resources', 'Select the matching local buffers and textures')
      return { name: found[0], bytes: entries.get(found[0]) }
    }
  }
}

export function resource(raw, file) {
  requireThat(typeof raw === 'string', 'resources', 'Missing buffer or texture')
  if (raw.startsWith('data:')) {
    const comma = raw.indexOf(',')
    const prefix = raw.slice(5, comma)
    requireThat(
      comma > 0 &&
        comma < 100 &&
        /^(application\/(?:octet-stream|gltf-buffer)|image\/(?:png|jpeg));base64$/i.test(prefix),
      'external',
      'Unsupported data URI'
    )
    return { bytes: fromBase64(raw.slice(comma + 1)), mimeType: prefix.split(';')[0].toLowerCase() }
  }
  const { name, bytes } = file.lookup(raw)
  return { bytes, mimeType: { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }[extOf(name)] }
}

export function localGLB(file, notices, expand) {
  const { doc, bin } =
    file.ext === 'glb' ? unpack(file.bytes, { source: true }) : { doc: JSON.parse(textOf(file.bytes)) }
  requireThat(
    doc?.asset?.version === '2.0' &&
      Array.isArray(doc.scenes) &&
      Array.isArray(doc.nodes) &&
      Array.isArray(doc.buffers) &&
      doc.buffers.length > 0 &&
      doc.buffers.length <= 64 &&
      Array.isArray(doc.bufferViews) &&
      doc.bufferViews.length <= 8192 &&
      Array.isArray(doc.images ?? []) &&
      (doc.images ?? []).length <= budgets.images,
    'geometry',
    'Expected glTF 2.0'
  )
  requireThat(
    Number.isSafeInteger(doc.scene ?? 0) && doc.scenes[doc.scene ?? 0]?.nodes,
    'geometry',
    'No default scene'
  )
  if (doc.scenes.length > 1) notices.push('defaultScene')
  if (doc.animations?.length) notices.push('restPose')
  if (doc.nodes.some((n) => n?.camera !== undefined)) notices.push('camera')
  doc.scenes = [doc.scenes[doc.scene ?? 0]]
  doc.scene = 0
  delete doc.animations
  // Static snapshots use the host light rig. Remove only these specific
  // declarations, never arbitrary unsupported geometry or material data.
  function drop(object, name) {
    if (!object?.extensions?.[name]) return
    delete object.extensions[name]
    if (!Object.keys(object.extensions).length) delete object.extensions
  }
  if (doc.extensions?.KHR_lights_punctual) {
    notices.push('lights')
    drop(doc, 'KHR_lights_punctual')
    for (const n of doc.nodes) drop(n, 'KHR_lights_punctual')
    for (const key of ['extensionsRequired', 'extensionsUsed'])
      if (Array.isArray(doc[key])) doc[key] = doc[key].filter((n) => n !== 'KHR_lights_punctual')
  }
  const chunks = []
  let size = 0
  function append(bytes) {
    const start = size
    size += Math.ceil(bytes.length / 4) * 4
    requireThat(size <= budgets.file, 'budget', 'Combined model exceeds the file limit')
    chunks.push([start, bytes])
    return start
  }
  const sources = []
  const offsets = doc.buffers.map((item, i) => {
    if (
      expand &&
      item.uri === undefined &&
      !(bin && i === 0) &&
      doc.extensionsRequired?.includes('EXT_meshopt_compression')
    ) {
      requireThat(
        Number.isSafeInteger(item.byteLength) && item.byteLength > 0 && item.byteLength <= budgets.file,
        'budget',
        'Invalid fallback buffer'
      )
      sources.push(null)
      return null
    }
    const bytes = i === 0 && bin && item.uri === undefined ? bin : resource(item.uri, file).bytes
    const n = item.byteLength
    requireThat(
      Number.isSafeInteger(n) &&
        n > 0 &&
        n <= bytes.length &&
        bytes.length - n <= (bytes === bin ? 3 : 0),
      'buffer',
      'Buffer size mismatch'
    )
    sources.push(bytes.subarray(0, n))
    return append(bytes.subarray(0, n))
  })
  const originalViews = doc.bufferViews.map((v) => ({ ...v }))
  for (const view of doc.bufferViews) {
    const { buffer, byteLength, byteOffset = 0 } = view
    requireThat(
      [buffer, byteLength, byteOffset].every((n) => Number.isSafeInteger(n) && n >= 0) &&
        buffer < offsets.length &&
        byteOffset + byteLength <= doc.buffers[buffer].byteLength,
      'buffer',
      'Invalid buffer view'
    )
    if (expand && view.extensions?.EXT_meshopt_compression) continue
    requireThat(offsets[buffer] !== null, 'buffer', 'Missing buffer data')
    view.byteOffset = offsets[buffer] + byteOffset
    view.buffer = 0
  }
  if (expand) expand({ doc, originalViews, sources, append })
  for (const image of doc.images ?? []) {
    if (image.uri === undefined) continue
    requireThat(image.bufferView === undefined, 'image', 'Conflicting image sources')
    const { bytes, mimeType } = resource(image.uri, file)
    image.mimeType ??= mimeType
    image.bufferView =
      doc.bufferViews.push({ buffer: 0, byteOffset: append(bytes), byteLength: bytes.length }) - 1
    delete image.uri
  }
  doc.buffers = [{ byteLength: size }]
  return packGLB(doc, chunks, size)
}
