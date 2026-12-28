// Small deterministic modelling primitives. Coordinates are metres, +Y up.
const tau = Math.PI * 2
const plus = (a, b) => a.map((v, i) => v + b[i])
const sub = (a, b) => a.map((v, i) => v - b[i])
const cross = (a, b) => a.map((_, i) => a[(i + 1) % 3] * b[(i + 2) % 3] - a[(i + 2) % 3] * b[(i + 1) % 3])
const unit = (a) => {
  const l = Math.hypot(...a)
  if (l < 1e-8) throw Error('Degenerate template face')
  return a.map((v) => v / l)
}
export function shapes() {
  let view,
    seed = 127
  const colors = new Map(),
    groups = new Map()
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const rgb = (hex) => {
    if (!colors.has(hex))
      colors.set(
        hex,
        [16, 8, 0].map((b) => {
          const v = ((hex >> b) & 255) / 255
          return v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
        })
      )
    return colors.get(hex)
  }
  function face(hex, points, gain = 1) {
    if (!groups.has(view)) groups.set(view, { pos: [], nor: [], color: [], index: [] })
    const g = groups.get(view),
      base = g.pos.length / 3
    const normal = unit(cross(sub(points[1], points[0]), sub(points[2], points[0])))
    const color = rgb(hex)
    for (const [x, y, z] of points) {
      g.pos.push(x, y, z)
      g.nor.push(...normal)
      const fade = Math.min(1, Math.max(0.72, 0.72 + y * 1.25))
      const factor = gain * (normal[1] > 0.95 ? 1 : fade)
      g.color.push(...color.map((t) => Math.min(1, t * factor)))
    }
    for (let k = 2; k < points.length; k++) g.index.push(base, base + k - 1, base + k)
  }
  function solid(hex, center, a, b, c) {
    for (const [u, v, w] of [
      [a, b, c],
      [b, c, a],
      [c, a, b]
    ])
      for (const sign of [-1, 1]) {
        face(
          hex,
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1]
          ].map(([s, t]) => center.map((x, i) => x + (w[i] * sign + s * u[i] * sign + t * v[i]) / 2))
        )
      }
  }
  function box(hex, x, y, z, w, h, d, yaw = 0) {
    const c = Math.cos(yaw),
      s = Math.sin(yaw)
    solid(hex, [x, y, z], [c * w, 0, -s * w], [0, h, 0], [s * d, 0, c * d])
  }
  function bar(hex, p, q, width, depth = width) {
    const dy = sub(q, p),
      n = unit(dy)
    const right = unit(cross(n, Math.abs(n[2]) < 0.97 ? [0, 0, 1] : [1, 0, 0]))
    solid(
      hex,
      plus(p, q).map((v) => v / 2),
      right.map((v) => v * width),
      dy,
      cross(right, n).map((v) => v * depth)
    )
  }
  function pot(hex, x, y, z, radius, height, upper = radius, sides = 12) {
    const ring = (r, h) =>
      Array.from({ length: sides }, (_, j) => [
        x + r * Math.cos((tau * j) / sides),
        h,
        z - r * Math.sin((tau * j) / sides)
      ])
    const low = ring(radius, y),
      high = ring(upper, y + height)
    for (let i = 0; i < sides; i++) {
      const next = (i + 1) % sides
      face(hex, [low[i], low[next], high[next], high[i]])
    }
    face(hex, high)
    face(hex, low.reverse())
  }
  function foliage(hex, x, y, z, r, h, d) {
    let last
    const count = 9
    for (let j = 0; j <= 5; j++) {
      const lat = (j / 5 - 0.5) * Math.PI
      const ring = Array.from({ length: count }, (_, k) => {
        const yaw = (tau * (k + 0.35 * (j % 2))) / count,
          rad = Math.cos(lat) * (0.88 + 0.22 * rand())
        return [x + r * rad * Math.cos(yaw), y + h * Math.sin(lat), z - d * rad * Math.sin(yaw)]
      })
      if (last)
        for (let k = 0; k < count; k++) {
          const t = (k + 1) % count
          const light = 0.66 + 0.055 * j + rand() * 0.2
          if (j !== 1) face(hex, [last[k], last[t], ring[t]], light)
          if (j !== 5) face(hex, [last[k], ring[t], ring[k]], light)
        }
      last = ring
    }
  }
  function section(side, fn) {
    const old = view
    view = side
    fn()
    view = old
  }
  function finish(markers) {
    const meshes = Array.from(groups, ([cut, g]) => ({
      cut,
      material: 0,
      pos: new Float32Array(g.pos),
      nor: new Float32Array(g.nor),
      color: new Float32Array(g.color),
      index: new Uint32Array(g.index)
    }))
    return {
      meshes,
      images: [],
      markers,
      materials: [{ color: [1, 1, 1, 1], rough: 0.82, metal: 0.015, double: false }]
    }
  }
  return { box, bar, pot, foliage, section, finish, rand }
}
