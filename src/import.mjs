import { textureKeys } from './materials.mjs'
import { measure, batchMeshes, requireThat } from './geometry.mjs'
import { fileSet, localGLB } from './files.mjs'
import { meshGLB } from './mesh-files.mjs'
import { space, createProject, withMarkers, openProject, available } from './project.mjs'
import { convertAxes, district, exhibit, screenRoom, doorway } from './stage.mjs'
import { inferEntrances, floorFrame } from './entrances.mjs'
import { assemble } from './walk.mjs'
import { encodeModel } from './export.mjs'

// Keep a material or image only if an emitted primitive actually references it.
// Reindexing is stable even if an exporter used a different material order.
export function compactModel(model) {
  const source = model.materials,
    materials = [],
    images = [],
    lookup = new Map(),
    textures = new Map()
  const meshes = batchMeshes(model.meshes, source).map((g) => {
    if (!lookup.has(g.material)) {
      const m = { ...source[g.material] }
      for (const k of textureKeys) {
        if (m[k] === undefined) continue
        if (!textures.has(m[k])) textures.set(m[k], images.push(model.images[m[k]]) - 1)
        m[k] = textures.get(m[k])
      }
      lookup.set(g.material, materials.push(m) - 1)
    }
    return { ...g, material: lookup.get(g.material) }
  })
  return { ...model, meshes, materials, images, stats: measure(meshes, images) }
}
const cleanName = (s) =>
  s
    .split('/')
    .at(-1)
    .replace(/\.[^.]+$/, '')
    .trim()
    .slice(0, 64) || 'Scene'
export function importScene(files, options = {}, expand) {
  const { mode = 'auto', id = 'guest', scale = 1, up = 'Y', media } = options
  const notices = new Set()
  requireThat(
    ['auto', 'original', 'repair', 'exhibit', 'district', 'doorway'].includes(mode),
    'invalid',
    'Unknown import mode'
  )
  const file = media ? { name: media.name, ext: media.frames ? 'film' : 'image' } : fileSet(files)
  requireThat(file.ext !== 'fbx', 'fbx', 'Use await ingestFiles for binary FBX')
  const name = options.name ?? cleanName(file.name)
  const info = { format: file.ext, mode: 'original', scale, up }
  let project
  try {
    if (file.ext === 'worldkit') {
      project = openProject(file.bytes)
      info.mode = 'project'
    } else {
      let part
      if (media) {
        part = screenRoom(id, name, media)
        notices.add(media.frames ? 'film' : 'image')
        info.mode = 'screen'
      } else {
        const notes = []
        const bytes =
          file.ext === 'glb' || file.ext === 'gltf'
            ? localGLB(file, notes, expand)
            : meshGLB(file, notices)
        for (const code of notes) notices.add(code)
        part = space(id, name, bytes)
        if (part.model.missingMaterial) notices.add('missingMaterial')
        info.original = part.model.stats
        if (['stl', 'ply', 'obj', 'off'].includes(file.ext)) notices.add('units')
        part = convertAxes(part, scale, up)
        part = { ...part, model: compactModel(part.model) }
        if (options.terrain !== undefined) part.model.terrain = options.terrain === true
        if (part.model.terrain) notices.add('terrain')
        if (part.model.stats.draws < info.original.draws) notices.add('batched')
      }
      if (part.model.higherBands) notices.add('higherBands')
      const cloud = part.model.stats.points && !part.model.stats.triangles
      if (cloud) notices.add(part.model.meshes.some((g) => g.splat) ? 'gaussian' : 'cloud')
      if (mode === 'exhibit' || cloud) {
        const result = exhibit(part)
        part = result.part
        info.mode = cloud ? 'cloud' : 'exhibit'
        info.factor = result.scale
        notices.add('exhibit')
      }
      if (!cloud && mode === 'district') {
        const result = district(part, { center: options.center, size: options.size })
        info.frame = result.frame
        info.size = result.size
        part = { ...result.part, model: compactModel(result.part.model) }
        notices.add('district')
        info.mode = 'district'
      }
      if (!cloud && mode === 'doorway') {
        const result = doorway(part, options)
        info.frame = result.frame
        info.mode = mode
        notices.add('cut')
        part = { ...result.part, model: compactModel(result.part.model) }
      }
      if (mode === 'repair') part = withMarkers(part, [])
      if (!part.model.markers.length && mode !== 'original') {
        const bounds = floorFrame(part.model)
        if (bounds) info.frame ??= bounds.frame
        const suggested = inferEntrances(part, options)
        if (suggested.length) {
          info.detected = suggested.length
          part = withMarkers(part, suggested)
          notices.add('detected')
        }
      }
      if (!part.model.markers.length) notices.add('noDoors')
      if (mode === 'repair') notices.add('newMarkers')
      // A file that cannot be saved must not appear ready for review.
      const fresh = space(part.id, part.name, encodeModel(part.model))
      project = createProject(name, fresh)
    }
    const scene = assemble(project)
    const errors = scene.issues.filter((i) => i.level === 'error')
    const ready = scene.ok && available(project).length > 0
    if (scene.ok && !ready) notices.add('noDoors')
    return {
      project,
      info: {
        ...info,
        notices: [...notices],
        ready,
        ok: scene.ok,
        errors,
        stats: scene.stats,
        area: scene.walk.area,
        length: scene.walk.length
      }
    }
  } catch (e) {
    if (e.code !== 'extent' || mode === 'district' || mode === 'exhibit' || file.ext === 'worldkit')
      throw e
    // An oversized source is never silently cropped or rescaled.
    return {
      project: null,
      info: {
        ...info,
        notices: [...notices, 'oversize'],
        ready: false,
        ok: false,
        errors: [{ code: 'extent' }]
      }
    }
  }
}
