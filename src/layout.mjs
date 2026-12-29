import { measure, transformMesh } from './geometry.mjs'
import { limits } from './openings.mjs'
import { projectStats } from './project.mjs'

const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a))
export function worldPoint([x, y, z, yaw], [u, v, w, heading = 0]) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw)
  return [x + u * c + w * s, y + v, z + w * c - u * s, turn(yaw + heading)]
}
export function localPoint([x, y, z, yaw], [u, v, w, heading = 0]) {
  return worldPoint([0, 0, 0, -yaw], [u - x, v - y, w - z, heading])
}

function join(parent, enter) {
  // A pair of doors must coincide on the sill and face opposite ways.
  const yaw = turn(parent[3] + Math.PI - enter[3])
  const [x, y, z] = worldPoint([0, 0, 0, yaw], enter)
  return [parent[0] - x, parent[1] - y, parent[2] - z, yaw]
}

export function roomFloor(model) {
  if (model.markers.length) return model.markers[0].frame[1]
  const surfaces = new Map()
  for (const { pos, index } of model.meshes.filter((g) => g.mode !== 0))
    for (let j = 0; j < index.length; j += 3) {
      const a = index[j] * 3,
        b = index[j + 1] * 3,
        c = index[j + 2] * 3
      if (Math.abs(pos[a + 1] - pos[b + 1]) > 0.02 || Math.abs(pos[a + 1] - pos[c + 1]) > 0.02) continue
      const area =
        (pos[c] - pos[a]) * (pos[b + 2] - pos[a + 2]) - (pos[c + 2] - pos[a + 2]) * (pos[b] - pos[a])
      if (area <= 0) continue
      const level = Math.round(pos[a + 1] * 100) / 100
      surfaces.set(level, (surfaces.get(level) ?? 0) + area)
    }
  return [...surfaces].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? model.stats.min[1]
}

export function layout(project) {
  const stats = projectStats(project)
  const byID = new Map(project.parts.map((p) => [p.id, p]))
  const paths = new Map(project.parts.map((p) => [p.id, []]))
  const used = new Set(),
    poses = new Map(),
    issues = [],
    seams = []
  const issue = (code, part, portal, value) =>
    issues.push({ level: 'error', code, part, portal, value })
  const find = (part, id) => byID.get(part).model.markers.find((m) => m.id === id)
  for (const link of project.links) {
    const { from, to, exit, entry } = link
    const a = find(from, exit),
      b = find(to, entry)
    if (!a || !b) {
      if (!a) issue('missing', from, exit)
      if (!b) issue('missing', to, entry)
      continue
    }
    paths.get(from).push({ id: to, a, b })
    paths.get(to).push({ id: from, a: b, b: a })
    used.add(from + '/' + exit)
    used.add(to + '/' + entry)
  }
  let right = 0
  for (const part of project.parts) {
    if (poses.has(part.id)) continue
    const { min, max } = part.model.stats
    const loose = poses.size > 0
    if (loose) issue('island', part.id)
    // Disconnected components are parked away from the root for editing.
    // They cannot be exported as a joined scene, walked through or submitted.
    // A whole project may be exported in another author's coordinate system.
    // Anchor the first component to a stable marker rather than its source
    // axes. This also keeps the clearance grid invariant under a global turn.
    const anchor = part.model.markers
      .slice()
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0]
    if (!loose && anchor) poses.set(part.id, join([0, 0, 0, Math.PI], anchor.frame))
    else
      poses.set(part.id, [
        loose ? right + 3 - min[0] : -(min[0] + max[0]) / 2,
        -roomFloor(part.model),
        -(min[2] + max[2]) / 2,
        0
      ])
    const pending = [part.id]
    for (const id of pending) {
      const pose = poses.get(id)
      const bounds = byID.get(id).model.stats
      for (const x of [bounds.min[0], bounds.max[0]])
        for (const z of [bounds.min[2], bounds.max[2]])
          right = Math.max(right, worldPoint(pose, [x, 0, z])[0])
      for (const { id: next, a, b } of paths.get(id)) {
        if (poses.has(next)) continue
        poses.set(next, join(worldPoint(pose, a.frame), b.frame))
        pending.push(next)
      }
    }
  }
  const parts = project.parts.map((part) => {
    const pose = poses.get(part.id),
      [x, y, z, r] = pose,
      c = Math.cos(r),
      s = Math.sin(r)
    const matrix = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1]
    const meshes = part.model.meshes.map((mesh) => transformMesh(mesh, matrix))
    const markers = part.model.markers.map((m) => ({
      ...m,
      frame: worldPoint(pose, m.frame),
      linked: used.has(part.id + '/' + m.id)
    }))
    const floor = project.parts.some((p) => p.model.terrain) ? (markers[0]?.frame[1] ?? 0) : 0
    if (!part.model.terrain)
      for (const marker of markers)
        if (Math.abs(marker.frame[1] - floor) > limits.vertical + 1e-7)
          issue('level', part.id, marker.id, Math.abs(marker.frame[1] - floor))
    if (!markers.length) issue('markers', part.id)
    return { ...part, pose, meshes, markers, bounds: measure(meshes) }
  })
  // Verify every constraint, including extra doors and cycle-closing links.
  for (const link of project.links) {
    const { from, to, exit, entry } = link,
      a = find(from, exit),
      b = find(to, entry)
    if (!a || !b) continue
    const p = worldPoint(poses.get(from), a.frame),
      q = worldPoint(poses.get(to), b.frame)
    const diff = {
      horizontal: Math.hypot(p[0] - q[0], p[2] - q[2]),
      vertical: Math.abs(p[1] - q[1]),
      yaw: Math.abs(turn(p[3] - q[3] - Math.PI)),
      width: Math.abs(a.width - b.width),
      height: Math.abs(a.height - b.height)
    }
    const keys = Object.keys(diff).filter((k) => diff[k] > limits[k] + 1e-7)
    for (const key of keys) issue(key, to, entry, diff[key])
    seams.push({ ...link, p, q, diff, width: Math.min(a.width, b.width), ok: !keys.length })
  }
  const { min, max } = measure(parts.flatMap((p) => p.meshes))
  return { parts, stats, seams, issues, min, max }
}
