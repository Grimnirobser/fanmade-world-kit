import { shapes } from './shapes.mjs'
import { encodeModel } from '../export.mjs'
import { requireThat } from '../geometry.mjs'

export const templates = Object.freeze({
  walk: { size: [6, 8], min: [5, 5], label: 'Courtyard walk', cn: '校园步道' },
  building: { size: [12, 9], min: [8, 7], label: 'Campus pavilion', cn: '单层教学楼' },
  hall: { size: [8, 7], min: [7, 6], label: 'Entrance hall', cn: '教学楼门厅' },
  passage: { size: [10, 4], min: [6, 3.4], label: 'Gallery', cn: '玻璃连廊' },
  class: { size: [9, 8], min: [7.8, 6.5], label: 'Classroom', cn: '研讨教室' }
})
const trim = 0x31545b,
  oak = 0xdba971,
  edge = 0x935e39,
  chalk = 0x256259,
  linen = 0xf6f3e8
const metal = 0x455760,
  honey = 0xf0ac4c,
  clay = 0xc56647,
  glass = 0xb2d6dd
const heading = { north: 0, south: Math.PI, west: Math.PI / 2, east: -Math.PI / 2 }

export function templateGLB(type, options = {}) {
  const def = Object.hasOwn(templates, type) && templates[type]
  requireThat(def, 'template', 'Unknown template')
  const [W, D] = options.size ?? def.size
  requireThat(
    [W, D].every((v, i) => Number.isFinite(v) && v >= def.min[i] && v <= 18),
    'size',
    'Template dimensions outside supported range'
  )
  const [width, height] = options.opening ?? [1.4, 2.35]
  requireThat(
    Number.isFinite(width) &&
      width >= 0.72 &&
      width <= 1.6 &&
      Number.isFinite(height) &&
      height >= 2.04 &&
      height <= 2.78,
    'size',
    'Opening must be 0.72–1.60 m wide and 2.04–2.78 m high'
  )
  const w = W / 2,
    d = D / 2,
    H = type === 'building' ? 4.1 : type === 'hall' ? 3.85 : 3.25
  const { box, bar, pot, foliage, section, finish, rand } = shapes()
  const markers = []
  function portal(side, along = 0) {
    const yaw = heading[side]
    const frame =
      side === 'north' || side === 'south'
        ? [along, 0, side === 'north' ? -d : d, yaw]
        : [side === 'west' ? -w : w, 0, along, yaw]
    markers.push({ id: side, frame, width, height })
  }
  function plant(x, z, tall = 1) {
    pot(0xe3dacf, x, 0, z, 0.185 * tall, 0.37 * tall, 0.24 * tall)
    pot(0x685942, x, 0.36 * tall, z, 0.221 * tall, 0.02 * tall)
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4,
        y = (0.6 + rand() * 0.6) * tall,
        r = (0.1 + rand() * 0.235) * tall
      bar(
        i % 2 ? 0x508966 : 0x346847,
        [x, 0.34 * tall, z],
        [x + Math.cos(a) * r, y, z + Math.sin(a) * r],
        0.075 * tall,
        0.036 * tall
      )
    }
  }
  function bench(x, z, yaw = 0) {
    const at = (c, u, h, v, l, b, t) =>
      box(
        c,
        x + u * Math.cos(yaw) + v * Math.sin(yaw),
        h,
        z + v * Math.cos(yaw) - u * Math.sin(yaw),
        l,
        b,
        t,
        yaw
      )
    for (const a of [-0.69, 0.69]) {
      at(metal, a, 0.22, 0, 0.08, 0.44, 0.44)
      at(metal, a, 0.55, -0.195, 0.045, 0.64, 0.065)
    }
    for (let j = 0; j < 5; j++) at(j % 2 ? oak : 0xcd9257, 0, 0.46, -0.2 + j * 0.1, 1.94, 0.068, 0.087)
    for (const h of [0.655, 0.793]) at(oak, 0, h, -0.233, 1.94, 0.11, 0.06)
  }
  function tiles(outside) {
    const pitch = outside ? 0.68 : 0.82
    const cols = Math.ceil(W / pitch),
      rows = Math.ceil(D / pitch),
      a = W / cols,
      b = D / rows
    const palette = outside
      ? [0xbbbbaf, 0xd5ccba, 0xc6bfaf, 0xc8c3b6]
      : [0xe8e4d8, 0xebe8df, 0xe7e3d6, 0xeae7df]
    box(0x939a92, 0, -0.106, 0, W, 0.19, D)
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        const x = -w + (i + 0.5) * a,
          z = -d + (j + 0.5) * b
        const grass = outside && Math.abs(x) > 1.7
        box(
          grass ? (i % 2 ? 0x779963 : 0x7ea069) : palette[Math.floor(rand() * palette.length)],
          x,
          -0.016,
          z,
          a - 0.007,
          0.032,
          b - 0.007
        )
      }
  }
  function envelope() {
    for (const side of Object.keys(heading)) {
      const horizontal = side === 'north' || side === 'south',
        extent = horizontal ? w : d
      const normal = side === 'north' || side === 'west' ? 1 : -1
      const at = (c, u, y, inset, width, height, depth) =>
        horizontal
          ? box(c, u, y, -normal * (d - inset), width, height, depth)
          : box(c, -normal * (w - inset), y, u, depth, height, width)
      const gate = markers.find((q) => q.id === side)
      const pane = (from, to) => {
        const n = Math.ceil((to - from) / 1.65),
          span = (to - from) / n
        for (let k = 0; k < n; k++) {
          const t = from + span * (k + 0.5)
          at(glass, t, 1.83, 0.035, span - 0.024, 2.22, 0.04)
          at(0xcde5e4, t, 2.68, 0.059, span - 0.08, 0.44, 0.012)
          at(trim, t + span / 2 - 0.023, 1.8, 0.08, 0.053, 2.3, 0.11)
          at(trim, t, 2.428, 0.075, span, 0.045, 0.096)
          at(0xe2ecec, t, 1.465, 0.067, span - 0.09, 0.032, 0.02)
        }
        at(0xc5d4cb, (from + to) / 2, 0.36, 0.065, to - from, 0.72, 0.13)
        at(linen, (from + to) / 2, (H + 2.94) / 2, 0.065, to - from, H - 2.94, 0.13)
        at(oak, (from + to) / 2, 0.745, 0.113, to - from, 0.055, 0.215)
      }
      section(side, () => {
        if (gate) {
          const c = gate.frame[horizontal ? 0 : 2],
            h = gate.height + 0.038,
            r = gate.width / 2 + 0.04
          for (const [lo, hi] of [
            [-extent, c - r],
            [c + r, extent]
          ]) {
            at(linen, (lo + hi) / 2, H / 2, type === 'building' ? 0.118 : 0.071, hi - lo, H, 0.142)
            at(0x9eb4ac, (lo + hi) / 2, 0.105, type === 'building' ? 0.199 : 0.15, hi - lo, 0.21, 0.03)
          }
          at(linen, c, (H + h) / 2, type === 'building' ? 0.118 : 0.071, 2 * r, H - h, 0.142)
          for (const sign of [-1, 1])
            at(trim, c + sign * (r + 0.001), h / 2, 0.091, 0.078, h, type === 'building' ? 0.213 : 0.18)
          at(trim, c, h + 0.046, 0.087, 2 * r + 0.08, 0.095, 0.18)
          at(type === 'class' ? honey : 0x63ad96, c, h + 0.255, 0.16, 0.68, 0.203, 0.06)
          for (let k = -1; k <= 1; k++) at(linen, c + k * 0.105, h + 0.255, 0.199, 0.043, 0.097, 0.022)
        } else if (side === 'west' || side === 'east' || type === 'passage' || type === 'hall') {
          pane(-extent, extent)
        } else {
          at(linen, 0, H / 2, 0.066, extent * 2, H, 0.132)
          at(0x97aba7, 0, 0.095, 0.139, extent * 2, 0.19, 0.022)
        }
        at(0xecefe8, 0, H - 0.073, 0.088, extent * 2, 0.148, 0.177)
      })
    }
    section('roof', () => {
      box(0xf4eee0, 0, H + 0.068, 0, W, 0.14, D)
      for (const x of [-W * 0.23, W * 0.23]) {
        box(metal, x, H - 0.097, 0, 0.16, 0.15, D * 0.69)
        box(0xfff9dd, x, H - 0.179, 0, 0.14, 0.025, D * 0.68)
      }
    })
  }
  function desk(x, z, i) {
    box(oak, x, 0.753, z, 1.28, 0.065, 0.64)
    box(edge, x, 0.707, z, 1.25, 0.052, 0.607)
    for (const a of [-0.54, 0.54]) {
      box(metal, x + a, 0.366, z, 0.06, 0.692, 0.47)
      box(0x263f43, x + a, 0.036, z, 0.088, 0.072, 0.58)
    }
    box(0xa17950, x, 0.555, z - 0.238, 1.08, 0.23, 0.038)
    const color = i % 4 === 0 ? 0x367c78 : 0x416777
    for (const dx of [-0.19, 0.19])
      for (const v of [0.416, 0.785]) {
        box(metal, x + dx, 0.231, z + v, 0.034, 0.45, 0.035)
      }
    box(color, x, 0.465, z + 0.604, 0.457, 0.07, 0.47)
    box(color, x, 0.689, z + 0.814, 0.452, 0.4, 0.065)
    box(0x224554, x, 0.82, z + 0.847, 0.372, 0.024, 0.017)
    if (i % 3 !== 1) {
      const angle = rand() * 0.28 - 0.14
      box(i % 2 ? clay : chalk, x - 0.2, 0.8, z, 0.282, 0.033, 0.345, angle)
      box(linen, x - 0.2, 0.819, z, 0.251, 0.007, 0.329, angle)
      box(metal, x + 0.161, 0.793, z + 0.078, 0.015, 0.015, 0.202, -0.43)
    }
  }
  function classroom() {
    const stationCount = Math.max(3, Math.floor((D - 1.85) / 1.51))
    for (let row = 0; row < stationCount; row++)
      for (let col = 0; col < 3; col++) {
        desk(
          (col - 1) * Math.min(W * 0.214, 2.4) + 0.18,
          -d + 1.5 + ((D - 2.76) * row) / (stationCount - 1),
          row * 3 + col
        )
      }
    section('north', () => {
      const c = 0.82
      box(edge, c, 1.64, -d + 0.162, 4.44, 1.546, 0.085)
      box(chalk, c, 1.64, -d + 0.217, 4.34, 1.424, 0.042)
      box(0xdedcbe, c, 0.911, -d + 0.287, 4.42, 0.059, 0.162)
      for (let i = 0; i < 5; i++)
        box(
          linen,
          c - 1.42 + rand() * 0.19,
          2.105 - i * 0.189,
          -d + 0.244,
          0.545 + rand() * 0.82,
          0.018,
          0.008
        )
      for (let i = 0; i < 26; i++) {
        const x = i * 0.078
        box(0xb2d8c8, c - 0.099 + x, 1.67 + 0.29 * Math.sin(x * 5), -d + 0.245, 0.047, 0.032, 0.009)
      }
      pot(0xe0dfd0, c, 0, -d + 0.331, 0.043, 0.8)
    })
    section('south', () => {
      for (let i = -1; i <= 1; i++) {
        const x = i * 1.68
        box(edge, x, 0.56, d - 0.36, 1.61, 1.12, 0.408)
        for (const y of [0.28, 0.8])
          for (let b = 0; b < 12; b++) {
            const h = 0.24 + rand() * 0.182
            box(
              [0x547979, 0xe7ccb2, 0xa35e45, 0xe5a65b, 0x778293][(b + i + 6) % 5],
              x - 0.701 + b * 0.123,
              y - 0.205 + h / 2,
              d - 0.192,
              0.1,
              h,
              0.19
            )
          }
        box(oak, x, 0.598, d - 0.332, 1.61, 0.059, 0.512)
        box(oak, x, 1.137, d - 0.332, 1.68, 0.076, 0.512)
      }
    })
    plant(w - 0.583, -d + 0.7, 1.12)
  }
  // A level building shell with two opposite entrances. Cladding stays
  // outside the usable doorway clearance.
  function building() {
    for (const side of ['north', 'south']) {
      const dir = side === 'south' ? 1 : -1,
        z = dir * (d - 0.022)
      section(side, () => {
        for (const sign of [-1, 1]) {
          const begin = width / 2 + 0.34,
            length = w - begin
          const bays = Math.max(2, Math.floor(length / 1.43))
          const span = length / bays
          for (let i = 0; i < bays; i++) {
            const x = sign * (begin + (i + 0.5) * span)
            box(0xa56749, x, H / 2, z, span - 0.012, H - 0.02, 0.044)
            box(0x7897a4, x, 1.94, z + dir * 0.026, span - 0.19, 2.21, 0.012)
            box(0x42666c, x, 1.86, z + dir * 0.035, 0.035, 2.08, 0.018)
            box(trim, x, 2.45, z + dir * 0.035, span - 0.17, 0.053, 0.02)
            box(0xd9d4c7, x, 0.814, z + dir * 0.051, span - 0.075, 0.101, 0.093)
            box(0xb98862, x, 3.52, z + dir * 0.028, span - 0.117, 0.18, 0.035)
          }
          box(0xccc6b7, sign * (width / 2 + 0.165), 1.7, z, 0.214, 3.4, 0.17)
        }
        box(trim, 0, height + 0.33, z, width + 0.51, 0.38, 0.12)
        for (let i = -3; i <= 3; i++)
          box(linen, i * 0.106, height + 0.33, z + dir * 0.069, 0.036, 0.147, 0.022)
        box(0xc1b6a1, 0, 3.96, z, W, 0.238, 0.119)
      })
    }
    for (const sign of [-1, 1])
      section(sign > 0 ? 'east' : 'west', () => {
        const n = Math.ceil(D / 1.62)
        for (let i = 0; i < n; i++)
          box(0xab795b, sign * (w - 0.074), 1.91, -d + ((i + 0.5) * D) / n, 0.186, 3.82, 0.116)
      })
    section('roof', () => {
      for (const edge of [-1, 1]) {
        box(0xb1ae9d, edge * (w - 0.1), H + 0.202, 0, 0.2, 0.22, D)
        box(0xb1ae9d, 0, H + 0.202, edge * (d - 0.1), W - 0.4, 0.22, 0.2)
      }
      const skylights = Math.floor(W / 2.55)
      for (let i = 0; i < skylights; i++) {
        const x = ((i + 0.5) / skylights - 0.5) * W
        box(0x45616b, x, H + 0.171, 0, 1.67, 0.08, D * 0.46)
        box(0x90babe, x, H + 0.24, 0, 1.55, 0.08, D * 0.445)
        for (let j = -1; j <= 1; j++) box(trim, x, H + 0.289, j * D * 0.11, 1.57, 0.032, 0.049)
      }
    })
    for (const sign of [-1, 1]) {
      bench(sign * (w - 1.1), 0, sign > 0 ? -Math.PI / 2 : Math.PI / 2)
      plant(sign * (w - 0.82), -d + 0.87, 1.58)
      plant(sign * (w - 0.82), d - 0.87, 1.4)
      box(0x648b81, sign * 0.95, 0.005, 0, 0.068, 0.01, D - 0.28)
    }
  }
  function tree(x, z, scale) {
    pot(0x79563f, x, 0.14, z, 0.123 * scale, 2.29 * scale, 0.091 * scale, 9)
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4,
        r = scale * (i === 5 ? 0 : 0.423)
      const x1 = x + Math.cos(a) * r,
        z1 = z + Math.sin(a) * r,
        y = (2.18 + rand() * 0.45 + (i === 5 ? 0.73 : 0)) * scale
      bar(0x886548, [x, 1.16 * scale, z], [x1, y, z1], 0.079)
      foliage(
        [0x83aa59, 0x6d9c55, 0x93b95f, 0x55926b, 0x619d63, 0x91b967][i],
        x1,
        y,
        z1,
        0.62 * scale,
        0.84 * scale,
        0.61 * scale
      )
    }
  }
  tiles(type === 'walk')
  if (type === 'walk') {
    portal('south')
    portal('north')
    for (const side of [-1, 1]) {
      const x = side * (w - 0.72)
      box(0xe1dcc8, x, 0.125, 0, 1.21, 0.25, D - 0.16)
      box(0x788f51, x, 0.27, 0, 1.087, 0.08, D - 0.31)
      for (let i = 0; i < Math.floor(D * 4); i++) {
        const p = x + (rand() - 0.5) * 0.64,
          z = (rand() - 0.5) * (D - 0.64)
        foliage(i % 3 === 0 ? 0x95b157 : 0x69995e, p, 0.36, z, 0.21, 0.095 + rand() * 0.28, 0.25)
      }
      for (let i = 0; i < 2; i++) tree(x, side * (i === 0 ? -d * 0.65 : d * 0.57), 0.85 + rand() * 0.14)
      for (let k = 0; k < 8; k++)
        box(0xcaad69, side * 0.65, 0.004, -d + 0.38 + ((D - 0.76) * k) / 7, 0.047, 0.008, 0.24)
    }
    if (W >= 5.8) bench(-w + 1.62, 0, Math.PI / 2)
  } else {
    if (type === 'building') {
      portal('south')
      portal('north')
    }
    if (type === 'hall') {
      portal('south')
      portal('east')
      portal('north')
    }
    if (type === 'passage') {
      portal('west')
      portal('east')
      portal('south')
    }
    if (type === 'class') portal('north', -w + 1.048)
    envelope()
    if (type === 'building') building()
    if (type === 'class') classroom()
    if (type === 'hall') {
      bench(-w + 0.61, d * 0.48, Math.PI / 2)
      box(0x497b77, -w + 1.55, 0.55, -1.14, 2.27, 1.1, 0.73)
      box(oak, -w + 1.55, 1.118, -1.14, 2.385, 0.084, 0.82)
      for (let i = 0; i < 14; i++) box(oak, -w + 0.54 + 0.15 * i, 0.55, -0.753, 0.039, 1.03, 0.04)
      box(metal, -w + 1.3, 1.218, -1.24, 0.26, 0.115, 0.14)
      box(0x263f4b, -w + 1.3, 1.42, -1.24, 0.53, 0.31, 0.062)
      box(0xdfe8eb, -w + 1.3, 1.414, -1.203, 0.485, 0.273, 0.018)
      plant(w - 0.7, d - 0.69, 1.63)
      plant(-w + 0.7, -d + 0.74, 1.34)
      section('north', () => {
        box(trim, 1.95, 1.69, -d + 0.155, 1.83, 1.19, 0.068)
        for (let i = 0; i < 3; i++) {
          box([0xd5ebe8, honey, 0xf0c7ab][i], 1.39 + i * 0.556, 1.67, -d + 0.198, 0.468, 0.91, 0.017)
          for (let j = 0; j < 4; j++)
            box(
              trim,
              1.39 + i * 0.556,
              1.963 - j * 0.121,
              -d + 0.208,
              0.32 - rand() * 0.075,
              0.024,
              0.013
            )
        }
      })
    }
    if (type === 'passage') {
      for (const s of [-1, 1]) {
        bench(s * W * 0.24, -d + 0.51)
        plant(s * (w - 0.59), d - 0.63, 0.93)
      }
      box(honey, 0, 0.006, -0.56, W - 0.08, 0.011, 0.06)
      box(0x548a7b, 0, 0.006, 0.56, W - 0.08, 0.011, 0.06)
    }
  }
  return encodeModel(finish(markers))
}
