// A level walking surface sampled on a 4 cm grid. Floor coverage is sampled
// at cell centres. Obstacles conservatively cover every cell they touch.
import { elevationField, surfaceAt } from './terrain.mjs'
import { bands, coordinate } from './bands.mjs'
import { layout, localPoint, worldPoint } from './layout.mjs'
import { requireThat, measure } from './geometry.mjs'

const step = 0.04,
  radius = 0.21,
  head = 2.02,
  maxCells = 1500000
function clip(poly, axis, limit, sign) {
  const result = []
  let a = poly.at(-1)
  for (const b of poly) {
    const left = (a[axis] - limit) * sign >= 0,
      right = (b[axis] - limit) * sign >= 0
    if (left !== right) {
      const t = (limit - a[axis]) / (b[axis] - a[axis])
      result.push(a.map((v, i) => v + (b[i] - v) * t))
    }
    if (right) result.push(b)
    a = b
  }
  return result
}

function inOpening(tri, door) {
  const h = door.width / 2 - 0.012
  const local = tri.map((p) => localPoint(door.frame, p))
  let poly = local
  for (const [axis, min, max] of [
    [2, -0.06, 0.06],
    [0, -h, h],
    [1, 0.03, door.height - 0.012]
  ]) {
    if (poly.every((v) => v[axis] < min) || poly.every((v) => v[axis] > max)) return false
    poly = clip(clip(poly, axis, min, 1), axis, max, -1)
    if (!poly.length) return false
  }
  return true
}

function coordinates({ w, h, left, top, axisX, axisZ }) {
  if (axisX) {
    const coord = (k) => {
      const i = k % w,
        j = Math.floor(k / w)
      return [(axisX[i] + axisX[i + 1]) / 2, (axisZ[j] + axisZ[j + 1]) / 2]
    }
    const cell = (x, z) => {
      const i = Math.floor(coordinate(axisX, x)),
        j = Math.floor(coordinate(axisZ, z))
      return i < 0 || j < 0 || i >= w || j >= h ? -1 : j * w + i
    }
    return { coord, cell }
  }
  const coord = (k) => [left + ((k % w) + 0.5) * step, top + (Math.floor(k / w) + 0.5) * step]
  const cell = (x, z) => {
    const i = Math.floor((x - left) / step),
      j = Math.floor((z - top) / step)
    return i < 0 || i >= w || j < 0 || j >= h ? -1 : j * w + i
  }
  return { coord, cell }
}

function raster(scene) {
  // Only raster coordinates are rounded (0.1 mm), to avoid Float32 export
  // noise changing which side of an exact cell boundary a vertex falls on.
  const stable = (v) => Math.round(v * 10000) / 10000
  const min = scene.min.map(stable),
    max = scene.max.map(stable),
    parts = scene.parts
  const left = min[0] - step * 8,
    top = min[2] - step * 8
  let w = Math.ceil((max[0] - min[0]) / step) + 17,
    h = Math.ceil((max[2] - min[2]) / step) + 17
  const terrain = parts.some((p) => p.model.terrain)
  requireThat(!terrain || w * h <= maxCells, 'extent', 'Select a smaller region for elevation checks')
  const wide =
    w * h > maxCells || w > 3500 || h > 3500
      ? bands(scene, { left, top, w, h, step, head, stable, maxCells })
      : {}
  if (wide.axisX) {
    w = wide.w
    h = wide.h
  }
  requireThat(
    w * h <= maxCells && w <= 3500 && h <= 3500,
    'extent',
    'Scene too large for level walking. Check metres and coordinates'
  )
  const n = w * h,
    floors = new Uint16Array(n),
    solids = new Uint8Array(n),
    blocked = new Set()
  const { cell, coord } = coordinates({ w, h, left, top, ...wide })
  let cost = 0
  function mark(polygon, mask, visitor) {
    if (!polygon.length) return
    const p = polygon.map(([x, , z]) =>
      wide.axisX
        ? [coordinate(wide.axisX, stable(x)), coordinate(wide.axisZ, stable(z))]
        : [(stable(x) - left) / step, (stable(z) - top) / step]
    )
    const rows = p.map((v) => v[1])
    const begin = Math.floor(Math.min(...rows)),
      end = Math.floor(Math.max(...rows))
    cost += (end - begin + 1) * p.length
    requireThat(cost < 70000000, 'complex', 'Geometry too dense for the walking grid')
    for (let j = begin; j <= end; j++) {
      const low = j + (mask ? 0.5 : 0),
        high = j + (mask ? 0.5 : 1)
      let l = Infinity,
        r = -Infinity,
        a = p.at(-1)
      for (const b of p) {
        if (b[1] >= low && b[1] <= high) {
          l = Math.min(l, b[0])
          r = Math.max(r, b[0])
        }
        if (a[1] !== b[1]) {
          for (const row of [low, high]) {
            if (a[1] < row !== b[1] < row) {
              const x = a[0] + ((b[0] - a[0]) * (row - a[1])) / (b[1] - a[1])
              l = Math.min(l, x)
              r = Math.max(r, x)
            }
          }
        }
        a = b
      }
      if (l > r) continue
      const from = mask ? Math.ceil(l - 0.5 - 1e-7) : Math.floor(l)
      const to = mask ? Math.ceil(r - 0.5 - 1e-7) - 1 : Math.floor(r)
      cost += to - from + 1
      requireThat(cost < 70000000, 'complex', 'Geometry too dense for the walking grid')
      for (let i = from; i <= to; i++) {
        const k = j * w + i
        if (mask) floors[k] |= mask
        else if (!visitor) solids[k] = 1
        if (visitor) visitor(k, left + (i + 0.5) * step, top + (j + 0.5) * step)
      }
    }
  }
  const relief = terrain
    ? elevationField(parts, { n, w, step, head, left, top, mark, solids, clip })
    : null
  let checks = 0
  const doors = parts.flatMap((part) => part.markers)
  for (const [i, part] of parts.entries()) {
    // A neighbour's facade may obstruct a still-unpaired doorway. Check
    // every nearby threshold, including those owned by another space.
    const nearby = doors.filter(({ frame: [x, , z], width }) => {
      const { min, max } = part.bounds,
        r = width * 0.5 + 0.09
      return x >= min[0] - r && x <= max[0] + r && z >= min[2] - r && z <= max[2] + r
    })
    let floorCount = relief?.floorsByPart.has(i) ? 1 : 0
    for (const mesh of part.meshes) {
      const { pos, index, material } = mesh
      if (mesh.mode === 0) {
        // A cloud is visual data. Reserve its whole bounding volume, and
        // never infer a floor from gaps between measured points.
        const { min: l, max: h } = measure([mesh])
        if (terrain || (l[1] <= head && h[1] > 0.03))
          mark(
            [
              [l[0], 0, l[2]],
              [h[0], 0, l[2]],
              [h[0], 0, h[2]],
              [l[0], 0, h[2]]
            ],
            0
          )
        for (const door of nearby) {
          const [x, , z] = door.frame,
            r = door.width * 0.5 + 0.09
          if (
            l[1] < door.frame[1] + door.height &&
            h[1] > door.frame[1] + 0.03 &&
            x >= l[0] - r &&
            x <= h[0] + r &&
            z >= l[2] - r &&
            z <= h[2] + r
          )
            blocked.add(door)
        }
        continue
      }
      const vertex = (k) => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]
      for (let j = 0; j < index.length; j += 3) {
        const a = vertex(index[j]),
          b = vertex(index[j + 1]),
          c = vertex(index[j + 2])
        const lo = Math.min(a[1], b[1], c[1]),
          hi = Math.max(a[1], b[1], c[1])
        if (!terrain && lo >= -0.025 && hi <= 0.025) {
          const area = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
          if (Math.abs(area) > 1e-9 && (area > 0 || part.model.materials[material].double)) {
            mark([a, b, c], 1 << i)
            floorCount++
          }
        }
        if (!terrain && hi <= 0.03) continue
        const tri = [a, b, c]
        for (const marker of nearby) {
          if (
            lo >= marker.height + marker.frame[1] ||
            hi <= marker.frame[1] + 0.03 ||
            blocked.has(marker)
          )
            continue
          const [x, , z] = marker.frame,
            r = marker.width * 0.5 + 0.09
          if (
            x < Math.min(a[0], b[0], c[0]) - r ||
            x > Math.max(a[0], b[0], c[0]) + r ||
            z < Math.min(a[2], b[2], c[2]) - r ||
            z > Math.max(a[2], b[2], c[2]) + r
          )
            continue
          requireThat(++checks <= 3000000, 'complex', 'Too many portal intersections')
          if (inOpening(tri, marker)) blocked.add(marker)
        }
        if (terrain) relief.obstacle(tri, lo, hi, part.model.terrain)
        else if (lo <= head) mark(clip(clip(tri, 1, 0.03, 1), 1, head, -1), 0)
      }
    }
    if (!floorCount) scene.issues.push({ level: 'error', code: 'floor', part: part.id })
  }
  const owner = new Uint8Array(n),
    open = new Uint8Array(n)
  const overlaps = new Set(),
    sum = new Uint32Array((w + 1) * (h + 1))
  for (let j = 0; j < h; j++) {
    let line = 0
    for (let i = 0; i < w; i++) {
      const k = j * w + i,
        bits = floors[k]
      if (bits) {
        owner[k] = 32 - Math.clz32(bits & -bits)
        if (bits & (bits - 1) && (bits & floors[k - 1] & floors[k - w]) === bits) overlaps.add(bits)
      }
      if (!bits || solids[k]) line++
      sum[(j + 1) * (w + 1) + i + 1] = sum[j * (w + 1) + i + 1] + line
    }
  }
  for (const bits of overlaps)
    scene.issues.push({
      level: 'error',
      code: 'overlap',
      part: parts
        .filter((_, i) => bits & (1 << i))
        .map((p) => p.id)
        .join(',')
    })
  // Circular clearance is invariant to the building's heading. Two cell
  // half-diagonals cover both the rounded player sample and the occupied cell.
  const reach = radius / step + Math.SQRT2,
    margin = Math.floor(reach)
  const rings = Array.from({ length: 2 * margin + 1 }, (_, i) =>
    Math.floor(Math.sqrt(reach ** 2 - (i - margin) ** 2))
  )
  for (let j = margin; j < h - margin; j++)
    for (let i = margin; i < w - margin; i++) {
      const cell = j * w + i
      if (!owner[cell] || solids[cell]) continue
      let free = true
      for (let k = -margin; k <= margin; k++) {
        const width = rings[k + margin],
          a = i - width,
          b = i + width + 1,
          row = (j + k) * (w + 1)
        if (sum[row + b + w + 1] - sum[row + b] !== sum[row + a + w + 1] - sum[row + a]) {
          free = false
          break
        }
      }
      if (free) open[cell] = 1
    }
  return {
    n,
    w,
    h,
    owner,
    floors,
    solids,
    open,
    coord,
    cell,
    left,
    top,
    blocked,
    ...wide,
    ...(relief ? { elevation: relief.elevation } : {})
  }
}

function motion(scene, grid) {
  const { w, open, owner, cell, coord } = grid
  const { parts, seams } = scene
  const byID = new Map(parts.map((p, i) => [p.id, i + 1]))
  const joins = new Map()
  const pair = (a, b) => Math.min(a, b) * 16 + Math.max(a, b)
  for (const s of seams)
    if (s.ok) {
      const key = pair(byID.get(s.from), byID.get(s.to))
      if (!joins.has(key)) joins.set(key, [])
      joins.get(key).push(s)
    }
  function crosses(a, b) {
    if (!open[a] || !open[b]) return false
    if (owner[a] === owner[b]) return true
    if (grid.elevation && Math.abs(grid.elevation[a] - grid.elevation[b]) > 0.031) return false
    const options = joins.get(pair(owner[a], owner[b]))
    if (!options) return false
    const [x, z] = coord(a),
      [u, v] = coord(b)
    return options.some((s) => {
      const [side, , depth] = localPoint(s.p, [(x + u) / 2, 0, (z + v) / 2])
      return Math.abs(side) + radius < s.width / 2 && Math.abs(depth) < step * 1.5
    })
  }
  // Traverse every grid face intersected by the movement segment. Uniform
  // point samples near corners can choose different neighbours at each FPS.
  // When the ray goes through a corner, both adjacent cells must be clear.
  function canTravel([x, z], [u, v]) {
    const first = cell(x, z),
      last = cell(u, v)
    if (!open[first] || !open[last]) return false
    if (first === last) return true
    const dx = u - x,
      dz = v - z,
      sx = Math.sign(dx),
      sz = Math.sign(dz)
    const edgeX = (i) => (grid.axisX ? grid.axisX[i] : grid.left + i * step)
    const edgeZ = (i) => (grid.axisZ ? grid.axisZ[i] : grid.top + i * step)
    const targetX = last % w,
      targetZ = Math.floor(last / w)
    let col = first % w,
      row = Math.floor(first / w),
      at = first
    let budget = Math.abs(col - targetX) + Math.abs(row - targetZ)
    while (at !== last && budget-- > 0) {
      const tx = col === targetX ? Infinity : (edgeX(col + (sx > 0 ? 1 : 0)) - x) / dx
      const tz = row === targetZ ? Infinity : (edgeZ(row + (sz > 0 ? 1 : 0)) - z) / dz
      let next
      if (Math.abs(tx - tz) < 1e-8) {
        const a = at + sx,
          b = at + sz * w
        next = a + sz * w
        if (!crosses(at, a) || !crosses(a, next) || !crosses(at, b) || !crosses(b, next)) return false
        col += sx
        row += sz
      } else if (tx < tz) {
        next = at + sx
        col += sx
        if (!crosses(at, next)) return false
      } else {
        next = at + sz * w
        row += sz
        if (!crosses(at, next)) return false
      }
      at = next
    }
    return at === last
  }
  return {
    crosses,
    canTravel,
    ...(grid.elevation ? { groundAt: (x, z) => surfaceAt(grid, x, z, step) } : {}),
    roomAt: (x, z) => parts[owner[cell(x, z)] - 1]?.id
  }
}

// Transfer only data from a worker. Both environments use identical
// navigation methods reconstructed over the checked grid.
export function hydrateScene(scene) {
  const { grid } = scene.walk
  Object.assign(grid, coordinates(grid))
  const { roomAt, canTravel, groundAt } = motion(scene, grid)
  Object.assign(scene.walk, { roomAt, canTravel, ...(groundAt ? { groundAt } : {}) })
  return scene
}

function plan(scene, grid) {
  const { w, n, open, owner, cell, coord, floors, solids, blocked } = grid
  const { parts, seams } = scene
  const { crosses, canTravel, roomAt, groundAt } = motion(scene, grid)
  const issue = (code, part, portal) => scene.issues.push({ level: 'error', code, part, portal })
  const walkable = parts.map(() => []),
    landings = []
  for (let k = 0; k < n; k++) if (open[k]) walkable[owner[k] - 1].push(k)
  function cellArea(k) {
    if (!grid.axisX) return step * step
    const i = k % w,
      j = Math.floor(k / w)
    return (grid.axisX[i + 1] - grid.axisX[i]) * (grid.axisZ[j + 1] - grid.axisZ[j])
  }
  const targets = parts.map((part, i) => {
    const { min, max } = part.bounds,
      available = walkable[i]
    const centre = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2]
    let nearest = -1,
      best = Infinity
    for (const k of available) {
      const [x, z] = coord(k),
        score = (x - centre[0]) ** 2 + (z - centre[1]) ** 2
      if (score < best - 1e-6) {
        best = score
        nearest = k
      }
    }
    part.area = grid.axisX
      ? available.reduce((sum, k) => sum + cellArea(k), 0)
      : available.length * step * step
    if (part.area < 1) issue('area', part.id)
    for (const marker of part.markers) {
      const { id, frame, width, height } = marker
      const at = (d, offset = 0) => {
        const [x, , z] = worldPoint(frame, [offset, 0, d])
        return cell(x, z)
      }
      if (width < 0.7 || height < head || height > 6 || width > 10) issue('scale', part.id, id)
      let solid = blocked.has(marker),
        missing = false
      for (let j = 1; j < 27; j++)
        for (const lateral of [-0.1, 0, 0.1]) {
          const k = at(j * 0.03, lateral)
          if (
            !(floors[k] & (1 << i)) ||
            (grid.elevation && j === 1 && Math.abs(grid.elevation[k] - frame[1]) > 0.037)
          )
            missing = true
          if (solids[k] || (j > 11 && !open[k])) solid = true
        }
      if (solid) issue('blocked', part.id, id)
      if (missing) issue('landing', part.id, id)
      const interior = floors[at(-0.25)] & (1 << i)
      if (interior) issue('interior', part.id, id)
      const k = at(0.72)
      // A blocked or floating marker cannot be the root of a connectivity
      // search. It may be in an enclosed pocket behind the facade.
      if (!solid && !missing && !interior && open[k])
        landings.push({ k, part: part.id, id, linked: marker.linked })
    }
    return nearest
  })
  for (const s of seams)
    if (s.ok) {
      const at = (d) => {
        const [x, , z] = worldPoint(s.p, [0, 0, d])
        return [x, z]
      }
      if (!canTravel(at(0.65), at(-0.65))) {
        s.ok = false
        issue('seam', s.from, s.exit)
      }
    }
  const queue = new Int32Array(n),
    prev = new Int32Array(n)
  function search(root) {
    prev.fill(-1)
    let count = 1
    queue[0] = root
    prev[root] = root
    for (let j = 0; j < count; j++) {
      const k = queue[j]
      for (const v of [k + 1, k + w, k - 1, k - w]) {
        if (prev[v] === -1 && crosses(k, v)) {
          prev[v] = k
          queue[count++] = v
        }
      }
    }
    return count
  }
  // Re-exporters may reorder the nodes, which must not move the starting door.
  landings.sort(
    (a, b) =>
      parts.findIndex((p) => p.id === a.part) - parts.findIndex((p) => p.id === b.part) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
  const start =
    landings.find((q) => q.part === parts[0].id && !q.linked)?.k ?? landings[0]?.k ?? targets[0]
  const route = []
  let area = 0
  if (start >= 0) {
    const reachable = search(start)
    area = grid.axisX
      ? queue.subarray(0, reachable).reduce((sum, k) => sum + cellArea(k), 0)
      : reachable * step * step
    for (const { k, part, id } of landings) if (prev[k] === -1) issue('disconnected', part, id)
    for (const [i, k] of targets.entries())
      if (k >= 0 && prev[k] === -1) issue('partition', parts[i].id)
    if (grid.elevation)
      for (const [i, part] of parts.entries())
        if (part.model.terrain) {
          const unseen = walkable[i].reduce((n, k) => n + (prev[k] === -1), 0)
          if (unseen * step * step > 1 && unseen > walkable[i].length * 0.22) issue('partial', part.id)
        }
    const stops = parts.length === 1 ? [targets[0], landings.at(-1)?.k ?? start] : targets
    let here = start
    route.push(coord(start))
    if (!scene.issues.some((q) => q.level === 'error'))
      for (const dest of stops) {
        if (here === dest) continue
        if (prev[here] !== here) search(here)
        if (prev[dest] < 0 || dest < 0) {
          issue('route')
          break
        }
        const path = []
        let k = dest
        while (k !== here) {
          path.push(k)
          k = prev[k]
        }
        path.reverse()
        for (let i = 0; i < path.length; ) {
          // Keep the farthest visible point within a short look-ahead.
          let j = Math.min(i + 42, path.length - 1)
          while (j > i && !canTravel(route.at(-1), coord(path[j]))) j--
          route.push(coord(path[j]))
          i = j + 1
        }
        here = dest
      }
  }
  const length = route
    .slice(1)
    .reduce((v, [x, z], i) => v + Math.hypot(x - route[i][0], z - route[i][1]), 0)
  return {
    step,
    radius,
    head,
    area,
    route,
    length,
    canTravel,
    spawn: route[0],
    ...(groundAt ? { groundAt } : {}),
    roomAt,
    grid: {
      open,
      owner,
      coord,
      cell,
      w,
      h: grid.h,
      left: grid.left,
      top: grid.top,
      solids,
      ...(grid.elevation ? { elevation: grid.elevation } : {}),
      ...(grid.axisX ? { axisX: grid.axisX, axisZ: grid.axisZ } : {})
    }
  }
}

export function assemble(project) {
  const scene = layout(project)
  scene.walk = plan(scene, raster(scene))
  if (!scene.issues.some((i) => i.level === 'error') && scene.walk.length < 0.1)
    scene.issues.push({ level: 'error', code: 'route' })
  for (const part of scene.parts) {
    const { stats } = part.model
    if (!stats.textures) scene.issues.push({ level: 'notice', code: 'visual', part: part.id })
    if (stats.max[1] - stats.min[1] > 15)
      scene.issues.push({ level: 'warning', code: 'tall', part: part.id })
  }
  if (scene.stats.triangles > 150000 || scene.stats.draws > 160 || scene.stats.pixels > 8388608)
    scene.issues.push({ level: 'warning', code: 'mobile' })
  scene.ok = !scene.issues.some((q) => q.level === 'error')
  return scene
}
