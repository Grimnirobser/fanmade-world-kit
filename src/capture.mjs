// Call inside the creator's own trusted Three.js application. This optional
// adapter takes live objects, never JavaScript text, URLs or uploaded code.
import {
  Vector3,
  Matrix4,
  Color,
  DoubleSide,
  BackSide,
  ClampToEdgeWrapping,
  MirroredRepeatWrapping,
  NearestFilter,
  LinearFilter
} from 'three'
import { budgets, transformMesh, requireThat, decodeModel } from './geometry.mjs'
import { encodeModel } from './export.mjs'
import { physicalFields, physicalMaps } from './materials.mjs'
import { compactModel } from './import.mjs'

const wraps = (v) => (v === MirroredRepeatWrapping ? 33648 : v === ClampToEdgeWrapping ? 33071 : 10497)
const filter = (v) => (v === NearestFilter ? 9728 : v === LinearFilter ? 9729 : 9987)
const clamp = (x) => Math.max(0, Math.min(x, 1))

async function canvasImage(texture) {
  const source = texture.image
  requireThat(
    typeof document !== 'undefined' &&
      source &&
      !source.data &&
      !texture.isCubeTexture &&
      !texture.isCompressedTexture,
    'texture',
    'Provide readImage for non-canvas sources'
  )
  const canvas = document.createElement('canvas')
  canvas.width = source.videoWidth || source.naturalWidth || source.width
  canvas.height = source.videoHeight || source.naturalHeight || source.height
  requireThat(
    canvas.width > 0 && canvas.height > 0 && canvas.width <= 4096 && canvas.height <= 4096,
    'pixels',
    'Bake textures at up to 4096 px per side'
  )
  const ctx = canvas.getContext('2d')
  if (texture.flipY) {
    ctx.translate(0, canvas.height)
    ctx.scale(1, -1)
  }
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  const png = await new Promise((done) => canvas.toBlob(done, 'image/png'))
  requireThat(png && png.size <= budgets.file, 'image', 'Could not copy this image into the snapshot')
  return { bytes: new Uint8Array(await png.arrayBuffer()), mimeType: 'image/png' }
}

export async function captureScene(
  root,
  { approximate = false, readImage = canvasImage, look = 'day' } = {}
) {
  requireThat(root?.isObject3D, 'geometry', 'Pass a live Three.js Scene, Group or Mesh')
  root.updateWorldMatrix(true, true)
  const meshes = [],
    materials = [],
    markers = [],
    images = [],
    notices = new Set()
  const materialMap = new Map(),
    textureMap = new Map(),
    pending = []
  let vertices = 0,
    triangles = 0
  function loss(message) {
    requireThat(approximate, 'bake', message)
    notices.add(message)
  }
  function bindTexture(m, key, t) {
    if (!t) return
    if (t.channel === 1) (m.channels ??= {})[key] = 1
    else if (t.channel !== 0) {
      loss('Bake textures to UV0 or UV1')
      return
    }
    if (!textureMap.has(t)) {
      requireThat(textureMap.size < budgets.images, 'textures', 'Too many textures')
      textureMap.set(t, pending.length)
      pending.push(t)
    }
    m[key] = textureMap.get(t)
    ;(m.samplers ??= {})[key] = {
      wrapS: wraps(t.wrapS),
      wrapT: wraps(t.wrapT),
      minFilter: filter(t.minFilter),
      magFilter: t.magFilter === NearestFilter ? 9728 : 9729
    }
    const tr = t.matrix.clone()
    if (t.matrixAutoUpdate)
      tr.setUvTransform(
        t.offset.x,
        t.offset.y,
        t.repeat.x,
        t.repeat.y,
        t.rotation,
        t.center.x,
        t.center.y
      )
    const e = tr.elements
    const sx = Math.hypot(e[0], e[1]),
      a = Math.atan2(e[1], e[0]),
      sy = Math.cos(a) * e[4] - Math.sin(a) * e[3]
    if (Math.abs(e[3] + sy * Math.sin(a)) + Math.abs(e[4] - sy * Math.cos(a)) > 1e-6)
      loss('Bake sheared texture coordinates')
    if (e[6] || e[7] || a || sx !== 1 || sy !== 1)
      (m.transforms ??= {})[key] = { offset: [e[6], e[7]], scale: [sx, sy], rotation: a }
  }
  function material(source) {
    if (materialMap.has(source)) return materialMap.get(source)
    if (!source?.isMeshStandardMaterial && !source?.isMeshBasicMaterial)
      loss('Custom or non-PBR shading needs a baked material')
    if (source?.anisotropy || source?.anisotropyMap) loss('Bake anisotropic reflections')
    if (source?.displacementMap || source?.alphaMap || source?.lightMap || source?.bumpMap)
      loss('Bake displacement, alpha, lighting and bump maps')
    if (source?.metalnessMap !== source?.roughnessMap)
      loss('Pack roughness and metalness into one texture')
    const color = source?.color?.toArray() ?? [0.62, 0.62, 0.62]
    const glow = source?.emissive?.toArray() ?? [0, 0, 0]
    const scale = Math.max(1, ...glow)
    const m = {
      color: [...color.map(clamp), source?.opacity ?? 1],
      glow: glow.map((n) => clamp(n / scale)),
      metal: clamp(source?.metalness ?? 0),
      rough: clamp(source?.roughness ?? 1),
      double: source?.side === DoubleSide,
      alphaMode: source?.transparent ? 'BLEND' : source?.alphaTest ? 'MASK' : 'OPAQUE',
      cutoff: source?.alphaTest || 0.5
    }
    if (source?.isMeshPhysicalMaterial) {
      m.physical = {}
      for (const [type, , key] of physicalFields) {
        if (type === 'iridescence' && !source.iridescence) continue
        if (type === 'volume' && !source.thickness) continue
        if (type === 'sheen' && !source.sheen) continue
        if (type === 'clearcoat' && !source.clearcoat) continue
        if (type === 'transmission' && !source.transmission) continue
        if (type === 'dispersion' && !source.dispersion) continue
        if (key === 'iridescenceMin') m.physical[key] = source.iridescenceThicknessRange[0]
        else if (key === 'iridescenceMax') m.physical[key] = source.iridescenceThicknessRange[1]
        else if (source[key]?.isColor)
          m.physical[key] = source[key]
            .toArray()
            .map((x) => clamp(x * (key === 'sheenColor' ? source.sheen : 1)))
        else if (Number.isFinite(source[key])) m.physical[key] = source[key]
      }
      for (const [, , key] of physicalMaps) bindTexture(m, key, source[key])
      if (source.clearcoatNormalMap) m.physical.clearcoatNormalScale = source.clearcoatNormalScale.x
    }
    if (source?.isMeshBasicMaterial) m.unlit = true
    if (source?.emissiveIntensity !== undefined && source.emissiveIntensity * scale !== 1)
      m.strength = source.emissiveIntensity * scale
    bindTexture(m, 'map', source?.map)
    if (!m.unlit) {
      bindTexture(m, 'normal', source?.normalMap)
      bindTexture(m, 'orm', source?.roughnessMap ?? source?.metalnessMap)
      bindTexture(m, 'emissive', source?.emissiveMap)
      bindTexture(m, 'ao', source?.aoMap)
      if (source?.aoMap) m.occlusionStrength = clamp(source.aoMapIntensity)
      if (source?.normalMap) {
        if (source.normalScale.x !== source.normalScale.y)
          loss('Bake the two normal strengths into the normal map')
        m.normalScale = source.normalScale.x
      }
    }
    const index = materials.push(m) - 1
    materialMap.set(source, index)
    requireThat(index < 16384, 'budget', 'Too many materials')
    return index
  }
  function capture(object) {
    if (object.name?.startsWith('PORTAL_') && !object.isMesh) {
      const e = object.matrixWorld.elements
      requireThat(
        !object.children.length &&
          Math.hypot(
            e[1],
            e[4],
            e[5] - 1,
            e[6],
            e[9],
            e[0] - e[10],
            e[2] + e[8],
            Math.hypot(e[0], e[8]) - 1
          ) < 1e-5,
        'markers',
        'Use upright unit-scale portal empties'
      )
      markers.push({
        id: object.name.slice(7),
        width: object.userData.width,
        height: object.userData.height,
        frame: [e[12], e[13], e[14], Math.atan2(e[8], e[10])]
      })
    }
    if (
      object.isLight ||
      object.isCamera ||
      (object.isScene && (object.environment || object.background || object.fog))
    )
      notices.add('World replaces scene lighting, camera, fog and background')
    if (object.isLine || object.isPoints || object.isSprite || object.isBatchedMesh) {
      loss('Convert lines, particles, sprites and batched draws to triangle meshes')
      return
    }
    if (!object.isMesh) return
    const geometry = object.geometry
    const { position, normal, uv, uv1, color } = geometry.attributes
    const count = geometry.index?.count ?? position?.count
    requireThat(count && position?.count, 'geometry', 'Missing positions')
    const instances = object.isInstancedMesh ? object.count : 1
    requireThat(
      Number.isSafeInteger(instances) && instances >= 0 && instances <= 16384,
      'budget',
      'Invalid instance count'
    )
    const groups = Array.isArray(object.material) ? geometry.groups : [{ start: 0, count }]
    if (!groups.length) loss('A material array without groups has no rendered faces')
    const deformed = !!object.isSkinnedMesh || !!object.morphTargetInfluences?.length
    if (deformed) notices.add('Current pose frozen and normals recomputed')
    if (object.morphTexture) loss('Bake per-instance morph targets before capture')
    for (const group of groups) {
      const source = Array.isArray(object.material)
        ? object.material[group.materialIndex]
        : object.material
      if (!source?.visible) continue
      const start = Math.max(group.start, geometry.drawRange.start)
      const end = Math.min(
        count,
        group.start + group.count,
        geometry.drawRange.start + geometry.drawRange.count
      )
      if (end <= start) continue
      triangles += ((end - start) * instances) / 3
      requireThat(
        (end - start) % 3 === 0 && triangles <= budgets.triangles && meshes.length + instances <= 16384,
        'budget',
        'Too many triangles or instances'
      )
      const indices = [],
        ids = new Map(),
        pos = [],
        nor = [],
        tex = [],
        tex1 = [],
        colors = []
      const point = new Vector3()
      const reverse = source.side === BackSide
      for (let j = start; j < end; j++) {
        const k = geometry.index ? geometry.index.getX(j) : j
        requireThat(Number.isInteger(k) && k >= 0 && k < position.count, 'geometry', 'Bad index')
        if (!ids.has(k)) {
          ids.set(k, ids.size)
          vertices += instances
          requireThat(vertices <= budgets.vertices, 'budget', 'Too many expanded vertices')
          object.getVertexPosition(k, point)
          pos.push(point.x, point.y, point.z)
          if (normal && !deformed) {
            point.fromBufferAttribute(normal, k)
            if (reverse) point.negate()
            nor.push(point.x, point.y, point.z)
          }
          if (uv) tex.push(uv.getX(k), uv.getY(k))
          if (uv1) tex1.push(uv1.getX(k), uv1.getY(k))
          if (color && source.vertexColors) {
            colors.push(color.getX(k), color.getY(k), color.getZ(k))
            if (color.itemSize === 4) colors.push(color.getW(k))
          }
        }
        indices.push(ids.get(k))
      }
      if (reverse)
        for (let j = 0; j < indices.length; j += 3)
          [indices[j + 1], indices[j + 2]] = [indices[j + 2], indices[j + 1]]
      const g = {
        pos: new Float32Array(pos),
        index: new Uint32Array(indices),
        material: material(source)
      }
      if (nor.length) g.nor = new Float32Array(nor)
      if (tex.length) g.uv = new Float32Array(tex)
      if (tex1.length) g.uv1 = new Float32Array(tex1)
      if (colors.length) g.color = new Float32Array(colors)
      for (let j = 0; j < instances; j++) {
        let world = object.matrixWorld
        if (object.isInstancedMesh) {
          const mat = new Matrix4()
          object.getMatrixAt(j, mat)
          world = mat.premultiply(world)
        }
        const mesh = transformMesh(g, world.elements)
        if (object.instanceColor) {
          const tint = new Color()
          object.getColorAt(j, tint)
          const attr = g.color?.slice() ?? new Float32Array(g.pos.length).fill(1)
          for (let i = 0; i < attr.length; i += attr.length / ids.size) {
            attr[i] *= tint.r
            attr[i + 1] *= tint.g
            attr[i + 2] *= tint.b
          }
          mesh.color = attr
        }
        meshes.push(mesh)
      }
    }
  }
  root.traverseVisible(capture)
  let bytes = 0
  for (const tex of pending) {
    const image = await readImage(tex)
    bytes += image.bytes.length
    requireThat(bytes <= budgets.file, 'size', 'Textures exceed the file limit')
    images.push(image)
  }
  requireThat(['day', 'evening', 'night'].includes(look), 'invalid', 'Unknown lighting profile')
  const model = compactModel({ meshes, materials, images, markers, look })
  requireThat(model.materials.length <= 512, 'budget', 'Consolidate materials before capture')
  const glb = encodeModel(model)
  const checked = decodeModel(glb)
  return { bytes: glb, notices: [...notices], stats: checked.stats }
}

export async function downloadScene(scene, options) {
  const result = await captureScene(scene, options)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([result.bytes], { type: 'model/gltf-binary' }))
  link.download = 'scene.glb'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  return result
}
