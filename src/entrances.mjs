// Door hints are derived from the level surface. No vertices or walls are changed.
// Work in the dominant floor axes so that exporters can choose any origin or yaw.
import { slope } from './terrain.mjs'
import { roomFloor, worldPoint } from './layout.mjs'
import { withMarkers, createProject } from './project.mjs'
import { assemble } from './walk.mjs'

export function floorFrame(model) {
  const level = roomFloor(model)
  const edges = new Map()
  const pointSets = []
  for (const { pos, index, mode, material } of model.meshes) {
    if (mode === 0) continue
    const used = new Uint8Array(pos.length / 3)
    pointSets.push([pos, used])
    for (let j = 0; j < index.length; j += 3) {
      const a = index[j] * 3,
        b = index[j + 1] * 3,
        c = index[j + 2] * 3
      if (model.terrain) {
        const at = (i) => [pos[i], pos[i + 1], pos[i + 2]]
        if (!slope(at(a), at(b), at(c), model.materials[material].double)) continue
      } else if (
        Math.max(
          Math.abs(pos[a + 1] - level),
          Math.abs(pos[b + 1] - level),
          Math.abs(pos[c + 1] - level)
        ) > 0.02499
      )
        continue
      if (
        Math.abs(
          (pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2])
        ) < 1e-9
      )
        continue
      for (const [i, k] of [
        [a, b],
        [b, c],
        [c, a]
      ]) {
        used[i / 3] = 1
        const dx = pos[k] - pos[i],
          dz = pos[k + 2] - pos[i + 2]
        if (dx * dx + dz * dz < 0.04) continue
        // Fold equal, parallel and perpendicular directions together.
        const phi = 4 * Math.atan2(dx, dz),
          bucket = Math.round(Math.atan2(Math.sin(phi), Math.cos(phi)) * 100)
        if (!edges.has(bucket)) edges.set(bucket, { weight: 0, c: 0, s: 0 })
        const e = edges.get(bucket),
          w = Math.hypot(dx, dz)
        e.weight += w
        e.c += w * Math.cos(phi)
        e.s += w * Math.sin(phi)
      }
    }
  }
  let best
  const angles = [
    0,
    ...[...edges.values()]
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 5)
      .map((e) => Math.atan2(e.s, e.c) / 4)
  ]
  for (const yaw of angles) {
    const c = Math.cos(yaw),
      s = Math.sin(yaw)
    let l = Infinity,
      r = -Infinity,
      t = Infinity,
      b = -Infinity
    for (const [pos, used] of pointSets)
      for (let j = 0; j < used.length; j++) {
        if (!used[j]) continue
        const x = pos[j * 3],
          z = pos[j * 3 + 2],
          u = c * x - s * z,
          v = s * x + c * z
        l = Math.min(l, u)
        r = Math.max(r, u)
        t = Math.min(t, v)
        b = Math.max(b, v)
      }
    if (l >= r || t >= b) continue
    const area = (r - l) * (b - t)
    if (!best || area < best.area * 0.999999)
      best = {
        area,
        width: r - l,
        depth: b - t,
        frame: worldPoint([0, level, 0, yaw], [(l + r) / 2, 0, (t + b) / 2])
      }
  }
  return best
}

function strips(grid, outer, span, depth, step) {
  const { cell, owner, solids, open } = grid
  const n = Math.floor(span / step),
    result = []
  const [x, , z, a] = outer,
    c = Math.cos(a),
    s = Math.sin(a)
  const at = (u, v) => cell(x + c * u + s * v, z - s * u + c * v)
  let run
  // Find the first floor from outside, including recessed doors. Continuous
  // samples must share a sill and clear the full landing, including headroom.
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5 - n / 2) * step
    let hit = 0
    // A deeply buried ledge isn't a good exterior entrance. Bound the
    // search even when a sparse district has kilometres of empty margins.
    const maxSteps = Math.min(180, Math.ceil((depth - 0.78) / step))
    while (hit < maxSteps && !owner[at(u, (hit + 0.5) * step)]) hit++
    const d = hit * step
    let clear = d <= depth - 0.78
    for (let j = 0; clear && j < 21; j++) {
      const k = at(u, d + (j + 0.5) * step)
      if (!owner[k] || solids[k]) clear = false
    }
    if (!clear) {
      run = null
      continue
    }
    if (!run || Math.abs(run.d - d) > 0.019) {
      run = { left: u - step / 2, d }
      result.push(run)
    }
    run.right = u + step / 2
  }
  const spans = []
  for (const q of result) {
    const width = q.right - q.left
    if (width < 0.68) continue
    const u = (q.right + q.left) / 2
    if (!open[at(u, q.d + 0.7)]) continue
    spans.push({
      width,
      frame: worldPoint(outer, [u, grid.elevation?.[at(u, q.d + 0.02)] ?? 0, q.d]),
      score: Math.min(width, 4) - 0.05 * Math.abs(u) - q.d
    })
  }
  return spans.sort((a, b) => b.score - a.score).slice(0, 2)
}

export function inferEntrances(part, { width = 1.4, height = 2.35 } = {}) {
  const bare = withMarkers(part, [])
  const bounds = floorFrame(bare.model)
  if (!bounds || bounds.area < 1 || Math.min(bounds.width, bounds.depth) < 0.7) return []
  // A transient anchor aligns the analysis grid. It is never exported.
  const draft = withMarkers(bare, [{ id: 'probe', frame: bounds.frame, width: 1, height: 2.1 }])
  const {
    walk: { grid, step }
  } = assemble(createProject('Probe', draft))
  const x = bounds.width,
    z = bounds.depth
  const matches = []
  for (const [side, frame, w, d] of [
    ['north', [0, 0, -z / 2, 0], x, z],
    ['south', [0, 0, z / 2, Math.PI], x, z],
    ['west', [-x / 2, 0, 0, Math.PI / 2], z, x],
    ['east', [x / 2, 0, 0, -Math.PI / 2], z, x]
  ]) {
    for (const [i, hit] of strips(grid, frame, w, d, step).entries()) {
      const id = 'auto-' + side + (i ? '-2' : '')
      matches.push({
        id,
        frame: worldPoint(bounds.frame, hit.frame),
        width: Math.min(width, Math.floor((hit.width + 0.001) * 100) / 100),
        height
      })
    }
  }
  // A raster gap alone isn't enough. Re-run the same geometric lintel test,
  // sweep and connected-component check as for an author-defined doorway.
  let candidates = matches.filter((d) => d.width >= 0.7)
  for (let pass = 0; pass < 5 && candidates.length; pass++) {
    const checked = assemble(createProject('Check', withMarkers(bare, candidates)))
    if (checked.ok) return candidates
    const errors = checked.issues.filter((i) => i.level === 'error')
    const invalid = errors.filter((i) => i.portal && i.code !== 'disconnected')
    const bad = new Set((invalid.length ? invalid : errors).map((i) => i.portal))
    const adjust = pass === 0 && errors.some((i) => i.code === 'blocked')
    const next = candidates.flatMap((d) => {
      if (!bad.has(d.id)) return [d]
      if (adjust && errors.some((i) => i.portal === d.id && i.code === 'blocked'))
        return [{ ...d, width: Math.min(0.92, d.width), height: 2.05 }]
      return []
    })
    if (next.length === candidates.length && !adjust) {
      // If the first opening belongs to an isolated pocket, try another.
      if (!errors.some((i) => i.code === 'partition')) break
      next.shift()
    }
    candidates = next
  }
  return []
}
