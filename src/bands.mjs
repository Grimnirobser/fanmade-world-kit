// Compress long, empty runs of an otherwise 4 cm collision grid. Only cells
// well away from a break in floor or obstacle coverage can become wider.
// Raw mesh coordinates, clearance tests and the player's speed stay in metres.
import { requireThat } from './geometry.mjs'

export function coordinate(edges, value) {
  if (value < edges[0]) return -1
  const last = edges.length - 1
  if (value >= edges[last]) return last
  let low = 0,
    high = last
  while (low + 1 < high) {
    const mid = (low + high) >> 1
    if (edges[mid] <= value) low = mid
    else high = mid
  }
  return low + (value - edges[low]) / (edges[high] - edges[low])
}

function axis(origin, length, step) {
  const events = new Int32Array(length + 1)
  const pad = Math.ceil(0.64 / step)
  function keep(a, b = a) {
    const left = Math.max(0, Math.floor((Math.min(a, b) - origin) / step) - pad)
    const right = Math.min(length, Math.ceil((Math.max(a, b) - origin) / step) + pad)
    if (left >= right) return
    events[left]++
    events[right]--
  }
  function compress(metres) {
    const edges = [origin]
    let n = 0,
      span = 0
    const max = Math.floor(metres / step)
    for (let i = 0; i < length; i++) {
      n += events[i]
      if (n && span) {
        edges.push(origin + i * step)
        span = 0
      }
      span++
      if (n || span === max || i === length - 1) {
        edges.push(origin + (i + 1) * step)
        span = 0
      }
    }
    return new Float64Array(edges)
  }
  return { keep, compress }
}

export function bands(scene, { left, top, w, h, step, head, stable, maxCells }) {
  requireThat(Math.max(w, h) * step <= 4097, 'extent', 'Select a smaller district for walking')
  const x = axis(left, w, step),
    z = axis(top, h, step)
  for (const part of scene.parts) {
    const rects = new Map()
    for (const { frame, width } of part.markers) {
      const r = width / 2 + 1
      x.keep(frame[0] - r, frame[0] + r)
      z.keep(frame[2] - r, frame[2] + r)
    }
    // A diagonal shared by two halves of the same floor rectangle is
    // internal. Every other diagonal stays at the original resolution.
    function floorEdge(a, b, c) {
      if (a[0] === b[0] || a[1] === b[1]) return
      if (Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) < 1) return
      if (a[0] > b[0]) [a, b] = [b, a]
      if ((a[0] === c[0] && b[1] === c[1]) || (b[0] === c[0] && a[1] === c[1])) {
        const key = a[0] + ',' + a[1] + ',' + b[0] + ',' + b[1]
        const q = rects.get(key) ?? { a, b, sides: 0 }
        q.sides |= a[0] === c[0] ? 1 : 2
        rects.set(key, q)
      } else {
        x.keep(a[0], b[0])
        z.keep(a[1], b[1])
      }
    }
    for (const { pos, index, material, mode } of part.meshes) {
      if (mode === 0) {
        for (let i = 0; i < pos.length; i += 3) {
          x.keep(pos[i])
          z.keep(pos[i + 2])
        }
        continue
      }
      const point = (i) => [stable(pos[i]), stable(pos[i + 2])]
      for (let j = 0; j < index.length; j += 3) {
        const i = index[j] * 3,
          k = index[j + 1] * 3,
          l = index[j + 2] * 3
        const lo = Math.min(pos[i + 1], pos[k + 1], pos[l + 1]),
          hi = Math.max(pos[i + 1], pos[k + 1], pos[l + 1])
        if (lo > head || hi < -0.025) continue
        const a = point(i),
          b = point(k),
          c = point(l)
        if (lo >= -0.025 && hi <= 0.025) {
          const area =
            (pos[k + 2] - pos[i + 2]) * (pos[l] - pos[i]) -
            (pos[k] - pos[i]) * (pos[l + 2] - pos[i + 2])
          if (Math.abs(area) <= 1e-9 || (area < 0 && !part.model.materials[material].double)) continue
          for (const [u, v] of [a, b, c]) {
            x.keep(u)
            z.keep(v)
          }
          floorEdge(a, b, c)
          floorEdge(b, c, a)
          floorEdge(c, a, b)
        } else if (hi > 0.03) {
          // This also protects any new vertices created by clipping a
          // triangle at ankle or head height. Never coarsen a thin wall.
          x.keep(Math.min(a[0], b[0], c[0]), Math.max(a[0], b[0], c[0]))
          z.keep(Math.min(a[1], b[1], c[1]), Math.max(a[1], b[1], c[1]))
        }
      }
    }
    for (const { a, b, sides } of rects.values())
      if (sides !== 3) {
        x.keep(a[0], b[0])
        z.keep(a[1], b[1])
      }
  }
  for (const span of [2, 4, 8, 16, 32]) {
    const axisX = x.compress(span),
      axisZ = z.compress(span)
    const w = axisX.length - 1,
      h = axisZ.length - 1
    if (w * h <= maxCells && Math.max(w, h) <= 3500) return { axisX, axisZ, w, h }
  }
  requireThat(false, 'extent', 'Too many detailed regions. Select a smaller district')
}
