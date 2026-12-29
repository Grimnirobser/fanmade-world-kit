// Optional single-valued elevation field. At each horizontal sample a
// terrain part contributes the lowest upward support. No stacked navigation.
import { requireThat } from './geometry.mjs'

const grade = 0.45
export const rise = 0.165

export function slope(a, b, c, double = false) {
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    uz = b[2] - a[2]
  const vx = c[0] - a[0],
    vy = c[1] - a[1],
    vz = c[2] - a[2]
  const nx = uy * vz - uz * vy,
    ny = uz * vx - ux * vz,
    nz = ux * vy - uy * vx
  if (Math.abs(ny) < 1e-9 || (!double && ny < 0) || Math.hypot(nx, nz) > Math.abs(ny) * grade) return
  const dx = -nx / ny,
    dz = -nz / ny
  return (x, z) => a[1] + dx * (x - a[0]) + dz * (z - a[2])
}

export function elevationField(parts, { n, w, step, head, left, top, mark, solids, clip }) {
  const elevation = new Float32Array(n).fill(Infinity)
  const floorsByPart = new Set()
  for (const [i, part] of parts.entries()) {
    const level = part.markers[0]?.frame[1] ?? 0
    for (const { pos, index, material, mode } of part.meshes) {
      if (mode === 0) continue
      const at = (k) => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]
      for (let j = 0; j < index.length; j += 3) {
        const a = at(index[j]),
          b = at(index[j + 1]),
          c = at(index[j + 2])
        const fn = slope(a, b, c, part.model.materials[material].double)
        if (!fn) continue
        if (!part.model.terrain && [a, b, c].some((v) => Math.abs(v[1] - level) > 0.025)) continue
        floorsByPart.add(i)
        mark([a, b, c], 1 << i, (k, x, z) => {
          const y = part.model.terrain ? fn(x, z) : level
          if (y < elevation[k]) elevation[k] = y
        })
      }
    }
  }
  // Reserve the margins of a ledge or step higher than a single stride.
  for (let k = w; k < n; k++) {
    const y = elevation[k]
    if (!Number.isFinite(y)) continue
    for (const near of [k - 1, k - w]) {
      if (Number.isFinite(elevation[near]) && Math.abs(y - elevation[near]) > rise + 0.0001)
        solids[near] = solids[k] = 1
    }
  }
  let intersections = 0
  function obstacle(tri, lo, hi, isTerrain) {
    const plane = isTerrain ? slope(...tri, true) : undefined
    const margin = step / 2 + 0.0001
    mark(tri, 0, (k, x, z) => {
      const floor = elevation[k]
      if (solids[k] || !Number.isFinite(floor) || hi <= floor + 0.03 || lo > floor + head) return
      // An inclined support that covers this sample is its own floor.
      if (plane && Math.abs(plane(x, z) - floor) < 0.031) return
      if (
        isTerrain &&
        hi <= floor + rise + 0.0001 &&
        [k - 1, k + 1, k - w, k + w].some((q) => Math.abs(elevation[q] - hi) < 0.015)
      )
        return
      if (lo > floor + 0.03 && hi <= floor + head) {
        solids[k] = 1
        return
      }
      requireThat(++intersections <= 1100000, 'complex', 'Too many detailed height intersections')
      let p = tri
      for (const [axis, low, high] of [
        [1, floor + 0.03, floor + head],
        [0, x - margin, x + margin],
        [2, z - margin, z + margin]
      ]) {
        p = clip(clip(p, axis, low, 1), axis, high, -1)
        if (!p.length) return
      }
      solids[k] = 1
    })
  }
  return { elevation, floorsByPart, obstacle }
}

export function surfaceAt(grid, x, z, step) {
  if (!grid.elevation) return 0
  const { left, top, w, cell, elevation } = grid
  const local = elevation[cell(x, z)]
  if (!Number.isFinite(local)) return 0
  const u = (x - left) / step - 0.5,
    v = (z - top) / step - 0.5
  const i = Math.floor(u),
    j = Math.floor(v),
    fx = u - i,
    fz = v - j,
    k = i + j * w
  const h = (index) => (Math.abs(elevation[index] - local) <= rise + 0.001 ? elevation[index] : local)
  return (h(k) * (1 - fx) + h(k + 1) * fx) * (1 - fz) + (h(k + w) * (1 - fx) + h(k + w + 1) * fx) * fz
}
