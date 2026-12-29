// Degree-zero ellipse snapshots. Higher view-dependent bands require
// per-band rotations when flattening a scene, so those are opt-in loss.
export const splatKey = 'KHR_gaussian_splatting'
export const sh0 = 1 / Math.sqrt(4 * Math.PI)
const prefix = splatKey + ':'
const clamp = (x) => Math.max(0, Math.min(1, x))
const linear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
export function pointColors(dc, space) {
  return Float32Array.from(dc, (v) => {
    const c = clamp(0.5 + sh0 * v)
    return space === 'srgb_rec709_display' ? linear(c) : c
  })
}
export function readSplats(p, n, read, valid) {
  const ext = p.extensions?.[splatKey]
  if (!ext) return null
  const { colorSpace } = ext
  valid(
    p.mode === 0 &&
      p.indices === undefined &&
      ext.kernel === 'ellipse' &&
      ['srgb_rec709_display', 'lin_rec709_display'].includes(colorSpace) &&
      (ext.projection ?? 'perspective') === 'perspective' &&
      (ext.sortingMethod ?? 'cameraDistance') === 'cameraDistance',
    'Unsupported Gaussian representation'
  )
  const attr = (k, type, kinds = [5126], raw = false) =>
    read(p.attributes[prefix + k], n, [type], kinds, false, raw)
  const scale = attr('SCALE', 'VEC3', [5126, 5121, 5123], true)
  const rotation = attr('ROTATION', 'VEC4', [5126, 5120, 5122])
  const opacity = attr('OPACITY', 'SCALAR', [5126, 5121, 5123])
  const dc = attr('SH_DEGREE_0_COEF_0', 'VEC3')
  valid(
    scale.every((v) => v >= 0) && opacity.every((v) => v >= 0 && v <= 1),
    'Invalid Gaussian parameters'
  )
  for (let i = 0; i < rotation.length; i += 4) {
    const len = Math.hypot(rotation[i], rotation[i + 1], rotation[i + 2], rotation[i + 3])
    valid(Math.abs(len - 1) < 0.02, 'Invalid splat rotation')
    if (Math.abs(len - 1) > 1e-6) for (let j = i; j < i + 4; j++) rotation[j] /= len
  }
  return { scale, rotation, opacity, dc, colorSpace }
}
export function writeSplats(splat, p, attr) {
  p.extensions = { [splatKey]: { kernel: 'ellipse', colorSpace: splat.colorSpace } }
  for (const [key, values, n] of [
    ['SCALE', splat.scale, 3],
    ['ROTATION', splat.rotation, 4],
    ['OPACITY', splat.opacity, 1],
    ['SH_DEGREE_0_COEF_0', splat.dc, 3]
  ])
    p.attributes[prefix + key] = attr(values, n)
}

// Rotate the principal axes of each ellipsoid. Arbitrary shear and unequal
// axis scales cannot be represented by merely rotating those axes.
export function transformSplats(g, m, valid) {
  const scale = Math.hypot(m[0], m[1], m[2])
  const [a, b, c, , d, e, f, , h, i, j] = m.map((x) => x / scale)
  const det = a * (e * j - i * f) - d * (b * j - i * c) + h * (b * f - e * c)
  valid(
    Math.abs(det - 1) < 1e-5 &&
      Math.abs(Math.hypot(d, e, f) - 1) < 1e-5 &&
      Math.abs(Math.hypot(h, i, j) - 1) < 1e-5 &&
      Math.abs(a * d + b * e + c * f) +
        Math.abs(a * h + b * i + c * j) +
        Math.abs(d * h + e * i + f * j) <
        1e-5,
    'Bake non-uniform splat transforms first'
  )
  if (a === 1 && e === 1 && j === 1 && scale === 1) return g
  let x, y, z, w
  if (a + e + j > 0) {
    const t = 2 * Math.sqrt(1 + a + e + j)
    x = (f - i) / t
    y = (h - c) / t
    z = (b - d) / t
    w = t / 4
  } else if (a > e && a > j) {
    const t = 2 * Math.sqrt(1 + a - e - j)
    x = t / 4
    y = (b + d) / t
    z = (c + h) / t
    w = (f - i) / t
  } else if (e > j) {
    const t = 2 * Math.sqrt(1 - a + e - j)
    x = (b + d) / t
    y = t / 4
    z = (f + i) / t
    w = (h - c) / t
  } else {
    const t = 2 * Math.sqrt(1 - a - e + j)
    x = (h + c) / t
    y = (f + i) / t
    z = t / 4
    w = (b - d) / t
  }
  const rotation = g.rotation.slice()
  for (let k = 0; k < rotation.length; k += 4) {
    const u = rotation[k],
      v = rotation[k + 1],
      p = rotation[k + 2],
      q = rotation[k + 3]
    rotation[k] = w * u + x * q + y * p - z * v
    rotation[k + 1] = w * v + y * q + z * u - x * p
    rotation[k + 2] = w * p + z * q + x * v - y * u
    rotation[k + 3] = w * q - x * u - y * v - z * p
  }
  const sizes = g.scale.map((v) => v * scale)
  valid(
    sizes.every((v) => v <= 100000),
    'Gaussian size exceeds the scene limit'
  )
  return { ...g, rotation, scale: sizes }
}
