// Two fictional works deliberately use different units of composition,
// palettes and local frames. No campus data or third-party assets are used.
import { shapes } from '../src/templates/shapes.mjs'
import { encodeModel } from '../src/export.mjs'
import { transformMesh } from '../src/geometry.mjs'
import { worldPoint } from '../src/layout.mjs'
import { importScene } from '../src/import.mjs'

export function streetSource(night = false) {
  const base = shapes(),
    signs = shapes(),
    glass = shapes()
  const { box, bar, pot, foliage, rand } = base
  const ground = night ? 0x21203b : 0x948679
  const palette = night
    ? [0x242c51, 0x31254a, 0x383265, 0x233e60, 0x212748, 0x463253]
    : [0xd88f5c, 0x95ae98, 0xe6c88e, 0xc07962, 0xd4ac7b, 0x99aeac]
  const accents = night
    ? [0xff417d, 0x00f3e3, 0xffc43e, 0x78cbff, 0xff6cde, 0x8a65ff]
    : [0x276861, 0x964731, 0x3b5866, 0xb86637, 0x475c43, 0x963f36]
  const plaster = night ? 0x4a4c72 : 0xffefd5,
    iron = night ? 0x0e1728 : 0x34454a,
    wood = night ? 0x182846 : 0x824c36
  // A continuous structural slab supports the thin surface finishes.
  box(ground, 0, -0.09, 0, 12, 0.158, 12)
  for (let row = 0; row < 24; row++)
    for (let col = 0; col < 8; col++) {
      const color = night
        ? [0x39374e, 0x37364e, 0x35344b, 0x32314b]
        : [0xd5c0a7, 0xdbcdbb, 0xc5b19a, 0xddcbb5]
      box(
        color[Math.floor(rand() * 4)],
        col * 0.75 - 2.625,
        -0.007,
        row * 0.5 - 5.75,
        0.744,
        0.014,
        0.494
      )
    }
  for (const side of [-1, 1]) {
    const x = (n) => n * side
    const dashed = night ? signs : base
    for (const offset of [1.34, 1.46])
      dashed.box(night ? 0x3eeedf : 0x9e8875, x(offset), 0.002, 0, 0.035, 0.004, 11.99)
    for (let j = 0; j < 3; j++) {
      const index = j + (side < 0 ? 3 : 0),
        z = j * 4 - 4
      const tint = accents[index],
        wall = palette[index],
        height = (night ? 6.25 : 5.52) + [0.38, 1.36, 0][(index + 1) % 3]
      box(wall, x(4.5), height / 2, z, 3, height, 3.998)
      box(plaster, x(4.46), height + 0.1, z, 3.08, 0.2, 3.99)
      box(wood, x(4.57), height + 0.265, z, 2.7, 0.18, 3.58)
      box(iron, x(4.64), height + 0.5, z + 0.86, 0.92, 0.47, 0.82)
      box(plaster, x(2.92), 2.96, z, 0.28, 0.17, 4)
      box(wood, x(2.9), 0.22, z, 0.25, 0.44, 3.95)
      for (const dz of [-1.82, 1.82]) {
        box(plaster, x(2.88), 1.42, z + dz, 0.28, 2.81, 0.24)
        box(wood, x(2.83), 0.23, z + dz, 0.35, 0.46, 0.34)
        box(plaster, x(2.82), 2.52, z + dz, 0.36, 0.26, 0.36)
      }
      // Deep shop windows and a recessed timber or metal doorway.
      const door = z + (side === 1 ? 1.06 : -1.06)
      const store = z - (side === 1 ? 0.58 : -0.58)
      box(wood, x(2.92), 1.16, door, 0.19, 2.32, 1.01)
      box(tint, x(2.795), 1.11, door, 0.08, 2.22, 0.87)
      glass.box(night ? 0x111a38 : 0x497075, x(2.74), 1.46, door, 0.049, 1.23, 0.69)
      box(iron, x(2.695), 1.1, door + 0.31, 0.06, 0.36, 0.053)
      glass.box(night ? 0x112045 : 0x4b6f75, x(2.89), 1.3, store, 0.24, 1.75, 2.05)
      for (const offset of [-1.04, -0.35, 0.35, 1.04])
        box(wood, x(2.73), 1.35, store + offset, 0.085, 1.85, 0.065)
      for (const y of [0.428, 1.82, 2.21]) box(wood, x(2.705), y, store, 0.12, 0.07, 2.15)
      for (let k = 0; k < 5; k++) {
        const h = 0.17 + 0.27 * rand()
        const strand = store + (k - 2) * 0.36
        box(k % 2 ? tint : plaster, x(2.738), 0.48 + h / 2, strand, 0.066, h, 0.18)
        box(wood, x(2.73), 0.48 + h, strand, 0.082, 0.025, 0.2)
      }
      for (const dz of [-0.875, 0.875]) {
        const mid = z + dz
        box(plaster, x(2.945), 4.08, mid, 0.196, 1.64, 1.04)
        glass.box(night ? 0x1d2a50 : 0x4d707c, x(2.81), 4.08, mid, 0.105, 1.43, 0.85)
        box(plaster, x(2.735), 4.08, mid, 0.052, 1.51, 0.05)
        box(plaster, x(2.735), 4.24, mid, 0.052, 0.047, 0.87)
        box(plaster, x(2.72), 3.29, mid, 0.31, 0.096, 1.31)
        for (const ds of [-1, 1]) {
          const shutter = mid + ds * 0.619
          box(night ? iron : tint, x(2.849), 4.08, shutter, 0.116, 1.48, 0.299)
          for (let k = 0; k < 6; k++)
            box(night ? plaster : wood, x(2.784), 3.5 + 0.23 * k, shutter, 0.019, 0.035, 0.229)
        }
        if (!night) {
          box(wood, x(2.63), 3.432, mid, 0.22, 0.21, 1)
          for (const d of [-0.35, -0.13, 0.1, 0.35]) {
            pot(0x3e7647, x(2.61), 3.49, mid + d, 0.109, 0.22, 0.17, 7)
            pot(index % 2 ? 0xcc5257 : 0xffcc5f, x(2.585), 3.667, mid + d, 0.08, 0.098, 0.05, 6)
          }
        }
      }
      if (night) {
        signs.box(tint, x(2.71), 2.71, z, 0.135, 0.16, 3.72)
        box(iron, x(2.54), 2.54, z, 0.89, 0.21, 3.73)
        signs.box(tint, x(2.08), 2.546, z, 0.068, 0.051, 3.75)
        const panel = z - 0.93 * side
        box(iron, x(2.23), 3.98, panel, 0.77, 1.9, 0.18)
        signs.box(tint, x(2.23), 3.98, panel, 0.645, 1.76, 0.195)
        for (const dz of [-0.112, 0.112]) {
          const z0 = panel + dz,
            midX = x(2.23)
          for (let k = 0; k < 3; k++) {
            const y = 3.5 + 0.46 * k,
              variant = (index + k) % 3
            if (variant === 0) {
              for (const dx of [-1, 1])
                for (const dy of [-1, 1])
                  bar(iron, [midX + dx * 0.18, y, z0], [midX, y + dy * 0.18, z0], 0.049, 0.033)
            } else if (variant === 1) {
              for (const dx of [-0.126, 0, 0.126])
                bar(
                  iron,
                  [midX + dx - 0.066, y - 0.131, z0],
                  [midX + dx + 0.066, y + 0.131, z0],
                  0.055,
                  0.035
                )
            } else {
              const at = (i) => [
                midX + 0.15 * Math.cos((i * Math.PI) / 5),
                y + 0.15 * Math.sin((i * Math.PI) / 5),
                z0
              ]
              for (let i = 0; i < 10; i++) bar(iron, at(i), at(i + 1), 0.044, 0.037)
            }
          }
        }
        for (const dz of [-1.48, -0.68, 0.12, 0.92, 1.52]) {
          bar(iron, [x(2.32), 2.12, z + dz], [x(2.32), 2.47, z + dz], 0.035)
          signs.pot(tint, x(2.32), 2.05, z + dz, 0.121, 0.31, 0.136, 10)
          pot(iron, x(2.32), 2.035, z + dz, 0.125, 0.039, 0.125, 10)
        }
        for (let k = 0; k < 6; k++)
          signs.box(tint, x(1.8), 0.007, z + 1.51 - 0.6 * k, 0.24, 0.013, 0.062)
      } else {
        for (let k = 0; k < 11; k++) {
          const strip = z - 1.63 + 0.326 * k
          const shade = k % 2 === 0 ? tint : 0xffead0
          bar(shade, [x(2.03), 2.43, strip], [x(2.95), 2.78, strip], 0.05, 0.325)
          box(shade, x(2.03), 2.335, strip, 0.048, 0.205, 0.325)
        }
        for (const d of [-1, 1])
          bar(wood, [x(2.026), 2.39, z + 1.63 * d], [x(2.8), 2.12, z + 1.63 * d], 0.037)
        const zSign = z + 1.52 * side
        box(iron, x(2.42), 3.7, zSign, 1, 0.065, 0.069)
        box(wood, x(2.22), 3.33, zSign, 0.53, 0.56, 0.092)
        for (const d of [-1, 1]) {
          box(tint, x(2.22), 3.33, zSign + d * 0.05, 0.445, 0.477, 0.016)
          box(plaster, x(2.22), 3.34, zSign + d * 0.067, 0.221, 0.068, 0.027)
        }
      }
      const pz = z - side * 1.44
      pot(night ? 0x945168 : 0xbb7250, x(2.29), 0.01, pz, 0.188, 0.48, 0.279)
      pot(iron, x(2.29), 0.451, pz, 0.299, 0.072, 0.298)
      for (const [u, v] of [
        [0, 0],
        [-0.16, 0.13],
        [0.16, -0.11]
      ])
        foliage(
          night ? 0x376e67 : 0x638347,
          x(2.29 + u),
          0.78,
          pz + v,
          0.198,
          0.3 + rand() * 0.26,
          0.209
        )
      if (!night && j !== 1) {
        const table = z + side * 0.05
        pot(iron, x(2.11), 0.01, table, 0.13, 0.76, 0.04, 7)
        pot(0xba824a, x(2.11), 0.76, table, 0.372, 0.065, 0.372, 18)
        pot(plaster, x(2.11), 0.83, table, 0.057, 0.1, 0.073, 9)
        for (const dz of [-0.6, 0.6]) {
          pot(iron, x(2.11), 0, table + dz, 0.122, 0.45, 0.07, 8)
          pot(tint, x(2.11), 0.45, table + dz, 0.185, 0.072, 0.185, 12)
        }
      }
    }
  }
  for (let n = -1; n <= 1; n++) {
    const z = n * 3.75
    const p = (i) => [-2.88 + 0.576 * i, 4.48 + 0.53 * Math.cos((i / 5) * Math.PI), z]
    for (let j = 0; j < 10; j++) {
      bar(iron, p(j), p(j + 1), 0.023)
      if (j > 0) {
        const [x, y] = p(j)
        signs.pot(
          night ? (j % 2 ? 0xff6cba : 0x36fff7) : 0xffdd83,
          x,
          y - 0.14,
          z,
          0.061,
          0.125,
          0.076,
          9
        )
      }
    }
  }
  const pose = night ? [-34, 3, 17, (-24 * Math.PI) / 180] : [8, 1.6, 41, (37 * Math.PI) / 180]
  const [x, y, z, yaw] = pose,
    c = Math.cos(yaw),
    s = Math.sin(yaw)
  const matrix = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1]
  const data = base.finish([])
  for (const [shape, material] of [
    [signs, { color: [1, 1, 1, 1], unlit: true, metal: 0, rough: 0.7 }],
    [
      glass,
      {
        color: [1, 1, 1, 1],
        metal: 0.31,
        rough: 0.25,
        glow: night ? [0.018, 0.046, 0.139] : [0.008, 0.021, 0.024],
        strength: 1.7
      }
    ]
  ]) {
    const k = data.materials.push(material) - 1
    data.meshes.push(...shape.finish([]).meshes.map((q) => ({ ...q, material: k })))
  }
  data.meshes = data.meshes.map((g) => transformMesh(g, matrix))
  if (night) data.look = 'night'
  if (night)
    data.markers = [
      { id: 'front', frame: worldPoint(pose, [0, 0, -6, 0]), width: 1.8, height: 2.5 },
      { id: 'back', frame: worldPoint(pose, [0, 0, 6, Math.PI]), width: 1.8, height: 2.5 }
    ]
  return encodeModel(data)
}

export function exampleWorks(zh = false) {
  return [false, true].map((night) => {
    const name = night ? (zh ? '灯影街区' : 'Lantern Lane') : zh ? '晴川街巷' : 'Willow Market'
    const source = streetSource(night)
    const { project, info } = importScene([{ name: name + '.glb', data: source }], { id: 'street' })
    if (!info.ready) throw Error('Example failed its walk check')
    return {
      name,
      source,
      project,
      slot: night ? 'east' : 'north',
      entry: night ? 'street/front' : 'street/auto-south'
    }
  })
}
