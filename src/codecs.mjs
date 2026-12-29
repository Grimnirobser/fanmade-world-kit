// Optional creator-side decoding. Only trusted, pinned, local modules are
// loaded. Submissions and saved projects contain ordinary typed mesh data.
import { budgets, requireThat } from './geometry.mjs'
import { unpack } from './glb.mjs'
import { textOf, fileSet, extOf } from './files.mjs'
import { unzipScene } from './archive.mjs'
import { importScene } from './import.mjs'
import { suggestJoin } from './joins.mjs'
import { saveProject, openProject, available } from './project.mjs'
import { assemble } from './walk.mjs'

const draco = 'KHR_draco_mesh_compression',
  opt = 'EXT_meshopt_compression'
const check = (ok) => requireThat(ok, 'compression', 'Invalid compressed mesh data')
const count = (n) => Number.isSafeInteger(n) && n >= 0
function clear(obj, k) {
  if (obj?.extensions && Object.hasOwn(obj.extensions, k)) {
    delete obj.extensions[k]
    if (!Object.keys(obj.extensions).length) delete obj.extensions
  }
}
function meshopt(decoder, src, view, e) {
  const { byteStride: s, count: n, mode, filter = 'NONE' } = e
  check(
    count(n) &&
      n > 0 &&
      count(s) &&
      s > 0 &&
      n * s === view.byteLength &&
      view.byteLength <= budgets.file
  )
  check((view.byteStride ?? s) === s && ['ATTRIBUTES', 'TRIANGLES', 'INDICES'].includes(mode))
  check(['NONE', 'OCTAHEDRAL', 'QUATERNION', 'EXPONENTIAL'].includes(filter))
  if (mode === 'ATTRIBUTES') {
    check(s <= 256 && s % 4 === 0)
    if (filter === 'OCTAHEDRAL') check(s === 4 || s === 8)
    if (filter === 'QUATERNION') check(s === 8)
  } else check((s === 2 || s === 4) && filter === 'NONE' && (mode !== 'TRIANGLES' || n % 3 === 0))
  const data = new Uint8Array(n * s)
  decoder.decodeGltfBuffer(data, n, s, src, mode, filter)
  return data
}
function dracoMesh(lib, src, doc, primitive, e, append) {
  check((primitive.mode ?? 4) === 4 && e.attributes && primitive.attributes && count(primitive.indices))
  const attr = (id) => {
    check(count(id) && Array.isArray(doc.accessors) && id < doc.accessors.length)
    return doc.accessors[id]
  }
  const index = attr(primitive.indices),
    n = attr(primitive.attributes.POSITION).count
  check(
    index.type === 'SCALAR' &&
      count(n) &&
      n >= 3 &&
      n <= budgets.vertices &&
      count(index.count) &&
      index.count >= 3 &&
      index.count <= budgets.triangles * 3
  )
  const types = new Map([
    [5120, [Int8Array, lib.DT_INT8]],
    [5121, [Uint8Array, lib.DT_UINT8]],
    [5122, [Int16Array, lib.DT_INT16]],
    [5123, [Uint16Array, lib.DT_UINT16]],
    [5126, [Float32Array, lib.DT_FLOAT32]]
  ])
  const decoder = new lib.Decoder(),
    mesh = new lib.Mesh()
  function values(a, n, Type, fill) {
    const size = n * Type.BYTES_PER_ELEMENT
    const ptr = lib._malloc(size)
    check(ptr)
    try {
      check(fill(ptr, size))
      const bytes = new Uint8Array(lib.HEAPU8.buffer, ptr, size).slice()
      const bufferView =
        doc.bufferViews.push({ buffer: 0, byteOffset: append(bytes), byteLength: size }) - 1
      a.bufferView = bufferView
      a.byteOffset = 0
    } finally {
      lib._free(ptr)
    }
  }
  try {
    const data = new Int8Array(src.buffer, src.byteOffset, src.byteLength)
    check(decoder.GetEncodedGeometryType(data) === lib.TRIANGULAR_MESH)
    const status = decoder.DecodeArrayToMesh(data, data.byteLength, mesh)
    check(status.ok() && mesh.ptr && mesh.num_points() === n && mesh.num_faces() * 3 === index.count)
    for (const [semantic, id] of Object.entries(e.attributes)) {
      check(
        count(id) &&
          id < 4294967296 &&
          /^(POSITION|NORMAL|COLOR_\d|TANGENT|TEXCOORD_\d|_\w+)$/.test(semantic)
      )
      const a = attr(primitive.attributes[semantic])
      const property = decoder.GetAttributeByUniqueId(mesh, id)
      check(
        property?.ptr &&
          a.count === n &&
          types.has(a.componentType) &&
          ['SCALAR', 'VEC2', 'VEC3', 'VEC4'][property.num_components() - 1] === a.type
      )
      const [Type, type] = types.get(a.componentType)
      values(a, n * property.num_components(), Type, (ptr, size) =>
        decoder.GetAttributeDataArrayForAllPoints(mesh, property, type, size, ptr)
      )
    }
    values(index, index.count, Uint32Array, (ptr, size) =>
      decoder.GetTrianglesUInt32Array(mesh, size, ptr)
    )
    index.componentType = 5125
  } finally {
    lib.destroy(mesh)
    lib.destroy(decoder)
  }
}
function expand({ doc, sources, append, originalViews }, lib) {
  const raw = (e) => {
    const { buffer, byteOffset: start = 0, byteLength: n } = e
    check(
      count(buffer) &&
        count(start) &&
        count(n) &&
        n > 0 &&
        sources[buffer] &&
        start + n <= sources[buffer].length
    )
    return sources[buffer].subarray(start, start + n)
  }
  let total = 0
  const reserve = (n) => {
    total += n
    requireThat(total <= budgets.file, 'budget', 'Decoded geometry exceeds 24 MiB')
  }
  const original = doc.bufferViews.slice()
  for (const view of original) {
    const e = view.extensions?.[opt]
    if (!e) continue
    check(lib.opt && count(view.byteLength))
    reserve(view.byteLength)
    const data = meshopt(lib.opt, raw(e), view, e)
    view.byteOffset = append(data)
    view.buffer = 0
    clear(view, opt)
  }
  const meshes = doc.meshes
  check(Array.isArray(meshes))
  let blocks = 0
  for (const mesh of meshes)
    for (const p of mesh.primitives) {
      const e = p.extensions?.[draco]
      if (!e) continue
      check(lib.draco && ++blocks <= 384 && count(e.bufferView) && e.bufferView < original.length)
      dracoMesh(lib.draco, raw(originalViews[e.bufferView]), doc, p, e, (bytes) => {
        reserve(bytes.length)
        return append(bytes)
      })
      clear(p, draco)
    }
  for (const k of ['extensionsRequired', 'extensionsUsed'])
    if (doc[k]) doc[k] = doc[k].filter((key) => key !== opt && key !== draco)
}

export async function ingestFiles(files, options = {}) {
  if (options.media) return importScene([], options)
  if (files.length > 1 && files.every((f) => ['glb', 'worldkit'].includes(extOf(f.name)))) {
    requireThat(
      files.length <= budgets.parts &&
        files.reduce((n, f) => n + f.data.byteLength, 0) <= budgets.project,
      'budget',
      'Select up to 12 spaces within the project budget'
    )
    requireThat(
      (options.mode ?? 'auto') === 'auto',
      'batch',
      'Apply manual edits to one work at a time'
    )
    let combined
    const notes = new Set(['collection'])
    const connections = []
    for (const [i, file] of files.entries()) {
      let project, info
      try {
        const imported = await ingestFiles([file], {
          id: options.id,
          scale: options.scale,
          up: options.up,
          terrain: options.terrain
        })
        project = imported.project
        info = imported.info
      } catch (e) {
        e.fileIndex = i
        throw e
      }
      if (!project || !info.ready)
        throw Object.assign(new Error('Review each individual scene first'), {
          code: 'batch',
          fileIndex: i
        })
      for (const code of info.notices) notes.add(code)
      if (!combined) {
        combined = project
        continue
      }
      const match = suggestJoin(combined, project, {
        preferred: combined.parts.at(-1).id,
        zh: options.zh
      })
      if (!match.project)
        throw Object.assign(new Error('No verified connection for this scene'), {
          code: 'batch',
          fileIndex: i
        })
      connections.push(match.choice)
      combined = match.project
    }
    combined.title = options.name ?? (options.zh ? '组合场景' : 'Joined scenes')
    // Serialize and validate once more before exposing the candidate. Until
    // confirmation, none of the inputs can change the open editor project.
    const project = openProject(saveProject(combined))
    const scene = assemble(project)
    requireThat(scene.ok, 'batch', 'The complete collection did not pass its walk check')
    return {
      project,
      info: {
        mode: 'project',
        format: 'collection',
        connections,
        files: files.length,
        ok: true,
        ready: available(project).length > 0,
        area: scene.walk.area,
        length: scene.walk.length,
        notices: [...notes],
        errors: [],
        stats: scene.stats,
        scale: options.scale ?? 1,
        up: options.up ?? 'Y'
      }
    }
  }
  const zip = files.length === 1 && extOf(files[0].name) === 'zip'
  if (zip) files = await unzipScene(files[0].data)
  const file = fileSet(files)
  if (file.ext === 'fbx') {
    const { fbxGLB } = await import('./fbx.mjs')
    const { bytes, scale, animated } = await fbxGLB(file)
    const result = importScene([{ name: file.name.slice(0, -4) + '.glb', data: bytes }], options)
    result.info.format = zip ? 'zip · fbx' : 'fbx'
    result.info.sourceScale = scale
    result.info.notices.push('materialApprox')
    if (animated) result.info.notices.push('restPose')
    return result
  }
  const notices = []
  const lib = {}
  if (file.ext === 'glb' || file.ext === 'gltf') {
    const doc =
      file.ext === 'glb' ? unpack(file.bytes, { source: true }).doc : JSON.parse(textOf(file.bytes))
    const flags = new Set([...(doc.extensionsUsed ?? []), ...(doc.extensionsRequired ?? [])])
    const node = typeof process !== 'undefined' && process.versions?.node
    if (flags.has(opt)) {
      const m = node
        ? await import('three/addons/libs/meshopt_decoder.module.js')
        : await import('/vendor/meshopt.js')
      lib.opt = m.MeshoptDecoder
      await lib.opt.ready
      notices.push('meshopt')
    }
    if (flags.has(draco)) {
      lib.draco = node
        ? await (await import('draco3dgltf')).default.createDecoderModule({})
        : await (await import('/vendor/draco.js')).DracoDecoderModule({})
      notices.push('draco')
    }
  }
  const converter = notices.length ? (ctx) => expand(ctx, lib) : undefined
  const result = importScene(files, options, converter)
  result.info.notices.push(...notices)
  if (zip) result.info.format = 'zip · ' + result.info.format
  return result
}
