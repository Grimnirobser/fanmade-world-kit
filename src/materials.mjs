// Explicit mapping between glTF material properties and the renderer's
// physical model. Only the numbers and textures named here are retained.
export const physicalFields = [
  ['clearcoat', 'clearcoatFactor', 'clearcoat'],
  ['clearcoat', 'clearcoatRoughnessFactor', 'clearcoatRoughness'],
  ['ior', 'ior', 'ior', 1, 2.33334],
  ['transmission', 'transmissionFactor', 'transmission'],
  ['volume', 'thicknessFactor', 'thickness', 0, 10000],
  ['volume', 'attenuationColor', 'attenuationColor', 'rgb'],
  ['volume', 'attenuationDistance', 'attenuationDistance', Number.MIN_VALUE, 1e10],
  ['specular', 'specularFactor', 'specularIntensity'],
  ['specular', 'specularColorFactor', 'specularColor', 'rgb'],
  ['sheen', 'sheenRoughnessFactor', 'sheenRoughness'],
  ['sheen', 'sheenColorFactor', 'sheenColor', 'rgb'],
  ['iridescence', 'iridescenceFactor', 'iridescence'],
  ['iridescence', 'iridescenceIor', 'iridescenceIOR', 1, 2.33334],
  ['iridescence', 'iridescenceThicknessMinimum', 'iridescenceMin', 0, 10000],
  ['iridescence', 'iridescenceThicknessMaximum', 'iridescenceMax', 0, 10000],
  ['dispersion', 'dispersion', 'dispersion', 0, 100]
]
export const extensionName = (type) => 'KHR_materials_' + type
export const physicalNames = [...new Set(physicalFields.map(([k]) => extensionName(k)))]
export const physicalMaps = [
  ['clearcoat', 'clearcoatTexture', 'clearcoatMap'],
  ['clearcoat', 'clearcoatRoughnessTexture', 'clearcoatRoughnessMap'],
  ['clearcoat', 'clearcoatNormalTexture', 'clearcoatNormalMap'],
  ['transmission', 'transmissionTexture', 'transmissionMap'],
  ['volume', 'thicknessTexture', 'thicknessMap'],
  ['specular', 'specularTexture', 'specularIntensityMap'],
  ['specular', 'specularColorTexture', 'specularColorMap'],
  ['sheen', 'sheenColorTexture', 'sheenColorMap'],
  ['sheen', 'sheenRoughnessTexture', 'sheenRoughnessMap'],
  ['iridescence', 'iridescenceTexture', 'iridescenceMap'],
  ['iridescence', 'iridescenceThicknessTexture', 'iridescenceThicknessMap']
]
export const textureKeys = ['map', 'normal', 'orm', 'emissive', 'ao', ...physicalMaps.map((q) => q[2])]
export function texturesOf(extensions) {
  return Object.fromEntries(
    physicalMaps.map(([type, field, key]) => [key, extensions?.[extensionName(type)]?.[field]])
  )
}
export function readPhysical(extensions, valid) {
  const values = {}
  for (const [type, field, key, min = 0, max = 1] of physicalFields) {
    const entry = extensions[extensionName(type)]
    if (!entry) continue
    const value = entry[field]
    if (value === undefined) continue
    valid(
      min === 'rgb'
        ? Array.isArray(value) &&
            value.length === 3 &&
            value.every((x) => Number.isFinite(x) && x >= 0 && x <= 1)
        : Number.isFinite(value) && value >= min && value <= max,
      'Invalid physical material parameter'
    )
    values[key] = value
  }
  const normal = extensions.KHR_materials_clearcoat?.clearcoatNormalTexture?.scale
  if (normal !== undefined) {
    valid(Number.isFinite(normal) && Math.abs(normal) <= 100, 'Invalid clearcoat normal scale')
    values.clearcoatNormalScale = normal
  }
  valid((values.iridescenceMin ?? 100) <= (values.iridescenceMax ?? 400), 'Invalid iridescence range')
  return values
}
export function writePhysical(out, m, textureRef) {
  for (const [type, field, key] of physicalFields) {
    const value = m.physical?.[key]
    if (value !== undefined) ((out.extensions ??= {})[extensionName(type)] ??= {})[field] = value
  }
  for (const [type, field, key] of physicalMaps) {
    if (m[key] === undefined) continue
    const ref = textureRef(key)
    if (key === 'clearcoatNormalMap' && m.physical?.clearcoatNormalScale !== undefined)
      ref.scale = m.physical.clearcoatNormalScale
    ;((out.extensions ??= {})[extensionName(type)] ??= {})[field] = ref
  }
}
