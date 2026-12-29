// The host's surroundings are render-only. All detailing outside the
// submitted bounds is excluded from collision, export and door discovery.
import * as T from 'three'
import { shapes } from '../src/templates/shapes.mjs'

function daylight() {
  const geometry = new T.SphereGeometry(267, 40, 24)
  const p = geometry.attributes.position
  const rgb = new Float32Array(p.count * 3)
  const top = new T.Color(0x679cd2),
    low = new T.Color(0xe9f0e7),
    sun = new T.Color(0xffefd0)
  const dir = new T.Vector3(-0.5, 0.3, 0.61).normalize()
  for (let k = 0; k < p.count; k++) {
    const q = new T.Vector3().fromBufferAttribute(p, k).normalize()
    const haze = low.clone().lerp(top, Math.sqrt(Math.max(0, q.y)))
    haze.lerp(sun, Math.max(0, q.dot(dir)) ** 18 * 0.83)
    haze.toArray(rgb, k * 3)
  }
  geometry.setAttribute('color', new T.BufferAttribute(rgb, 3))
  const mesh = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({ side: T.BackSide, vertexColors: true, fog: false, depthWrite: false })
  )
  mesh.frustumCulled = false
  mesh.renderOrder = -10
  return mesh
}

function greenEdge(x, z, yaw, width) {
  const parts = shapes()
  const { box, pot, foliage, rand } = parts
  const length = Math.min(118, width + 13),
    n = Math.ceil(length / 6)
  // Local +Z faces away from all authored geometry.
  box(0xbab398, 0, -0.14, 4.7, length, 0.22, 9)
  box(0xc3bdae, 0, -0.066, 1.46, length, 0.08, 2.48)
  box(0x72716b, 0, -0.045, 7.4, length, 0.07, 3.9)
  box(0x858d58, 0, -0.028, 4.05, length, 0.045, 2.65)
  for (const side of [-1, 1]) box(0xebe3ce, 0, 0.018, 7.4 + side * 1.73, length, 0.032, 0.052)
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) * length) / n - length / 2
    box(0xede0b0, u, 0.013, 7.4, 2.52, 0.026, 0.074)
    for (let j = 0; j < 3; j++) {
      const vx = u + (j - 1) * 1.66
      const h = 0.44 + rand() * 0.31
      box(0x88816f, vx, 0.19, 2.91, 1.6, 0.38, 0.63)
      box(j % 2 ? 0x738448 : 0x687f4e, vx, 0.36 + h / 2, 2.91, 1.54, h, 0.56)
    }
    const tall = 3.21 + rand() * 1.12
    const v = u - 0.82 + rand() * 1.64
    pot(0x685444, v, 0, 4.28, 0.19, tall, 0.098, 8)
    for (const [j, k] of [
      [0, 0],
      [-0.72, 0.31],
      [0.63, -0.22]
    ]) {
      foliage(
        i % 4 === 0 ? 0x82954a : i % 3 === 0 ? 0x91aa62 : 0x607f50,
        v + j,
        tall + (j === 0 ? 0.6 : -0.27),
        4.28 + k,
        1.53,
        1.53 + rand() * 1.1,
        1.36
      )
    }
    if (i % 2) {
      box(0x414b42, u + 1.37, 1.25, 2.16, 0.065, 2.5, 0.065)
      box(0x3a433f, u + 1.37, 2.65, 2.16, 0.3, 0.42, 0.3)
      box(0xffeac0, u + 1.37, 2.63, 2.16, 0.32, 0.28, 0.32)
      box(0x3a433f, u + 1.37, 2.91, 2.16, 0.38, 0.094, 0.38)
    } else {
      for (const end of [-1, 1]) box(0x3b4e4d, u + end * 0.85, 0.23, 1.77, 0.1, 0.46, 0.4)
      for (let j = 0; j < 4; j++) box(0x935c32, u, 0.48, 1.55 + j * 0.134, 2.13, 0.087, 0.107)
    }
  }
  // Distant blocks form a continuous silhouette beyond the treeline.
  const tones = [0x9eabaa, 0xaea998, 0xa9998a, 0xbab5a5, 0xaebdbe]
  for (let i = -6; i <= 6; i++) {
    const u = i * 10.6,
      h = 6.5 + Math.floor(rand() * 6) * 2.38,
      d = 24 + rand() * 10
    box(tones[Math.floor(rand() * tones.length)], u, h / 2, d, 10.2, h, 8.7)
    box(0xcbcac0, u, h + 0.19, d, 10.4, 0.4, 8.9)
    for (let y = 3; y < h - 1; y += 2.8) {
      box(0x677879, u, y, d - 4.38, 9.3, 1.22, 0.12)
      for (let k = -2; k <= 2; k++) box(0xa5a8a0, u + 1.82 * k, y, d - 4.47, 0.22, 1.22, 0.1)
    }
    box(0x849099, u + 1.6, h + 1, d + 0.25, 3.7, 1.8, 4.5)
  }
  const g = parts.finish([]).meshes[0]
  const geometry = new T.BufferGeometry()
  for (const [key, values] of [
    ['position', g.pos],
    ['normal', g.nor],
    ['color', g.color]
  ])
    geometry.setAttribute(key, new T.BufferAttribute(values, 3))
  geometry.setIndex(new T.BufferAttribute(g.index, 1))
  const mesh = new T.Mesh(geometry, new T.MeshLambertMaterial({ vertexColors: true }))
  mesh.position.set(x, 0, z)
  mesh.rotation.y = yaw
  return mesh
}
export function backdrop(scene) {
  const root = new T.Group(),
    sky = daylight()
  root.add(sky)
  root.userData.sky = sky
  const { min, max } = scene,
    x = (min[0] + max[0]) / 2,
    z = (min[2] + max[2]) / 2
  const w = max[0] - min[0],
    d = max[2] - min[2]
  const base = new T.Mesh(
    new T.PlaneGeometry(w + 490, d + 490),
    new T.MeshLambertMaterial({ color: 0xa1ab82 })
  )
  base.rotation.x = -Math.PI / 2
  base.position.set(x, -0.235, z)
  root.add(base)
  const mid = [
    [x, max[2], 0, w],
    [x, min[2], Math.PI, w],
    [min[0], z, -Math.PI / 2, d],
    [max[0], z, Math.PI / 2, d]
  ]
  for (const side of mid) root.add(greenEdge(...side))
  return root
}
