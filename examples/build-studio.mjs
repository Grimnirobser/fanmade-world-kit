// A fictional, metre-scale calibration room. Each surface is one-sided
// and visible from inside. Both doorways are holes in the front wall.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

export function buildStudio() {
  const table = JSON.parse(readFileSync(new URL('./studio.json', import.meta.url)))
  const chunks = [], bufferViews = [], accessors = [], meshes = [], nodes = []
  let size = 0
  const high = 3.2
  const materials = [
    ['Concrete', [0.44, 0.53, 0.62, 1]],
    ['Plaster', [0.85, 0.90, 0.95, 1]],
    ['Lintel', [0.10, 0.44, 0.54, 1]]
  ].map(([name, baseColorFactor]) => ({
    name, pbrMetallicRoughness: {baseColorFactor, metallicFactor: 0, roughnessFactor: 0.95}
  }))
  function vec3(values, position = false) {
    const bytes = Buffer.alloc(4 * values.length)
    values.forEach((v, i) => bytes.writeFloatLE(v, 4 * i))
    const bufferView = bufferViews.push({buffer: 0, byteOffset: size, byteLength: bytes.length, target: 34962}) - 1
    chunks.push(bytes)
    size += bytes.length
    const descriptor = {bufferView, componentType: 5126, count: values.length / 3, type: 'VEC3'}
    if (position) {
      const axes = [0,1,2].map(i => values.filter((_, j) => j % 3 === i).map(Math.fround))
      descriptor.min = axes.map(axis => Math.min(...axis))
      descriptor.max = axes.map(axis => Math.max(...axis))
    }
    return accessors.push(descriptor) - 1
  }
  function panel(name, point, u, v, material = 1) {
    const add = (a, b) => a.map((n, k) => n + b[k])
    const n = u.map((_, i) => u[(i+1)%3]*v[(i+2)%3] - u[(i+2)%3]*v[(i+1)%3])
    const normal = n.map(x => x / Math.hypot(...n))
    const b = add(point, u), c = add(b, v), d = add(point, v)
    const attributes = {
      POSITION: vec3([point,b,c,point,c,d].flat(), true),
      NORMAL: vec3(Array(6).fill(normal).flat())
    }
    const mesh = meshes.push({name, primitives: [{attributes, material}]}) - 1
    nodes.push({name, mesh})
  }
  panel('Floor', [-4,0,3], [8,0,0], [0,0,-6], 0)
  panel('Ceiling', [-4,high,-3], [8,0,0], [0,0,6])
  panel('Back', [-4,0,-3], [8,0,0], [0,high,0])
  panel('Left', [-4,0,3], [0,0,-6], [0,high,0])
  panel('Right', [4,0,-3], [0,0,6], [0,high,0])
  let edge = -4
  for (const {id, frame, width, height} of table.openings) {
    const [x,y,z,yaw] = frame, start = x - width / 2
    panel('Pier ' + id, [start,0,z], [edge-start,0,0], [0,high,0])
    edge = x + width / 2
    panel('Lintel ' + id, [edge,height,z], [-width,0,0], [0,high-height,0], 2)
    nodes.push({name: 'PORTAL_' + id, translation: [x,y,z],
      rotation: [0,Math.sin(yaw/2),0,Math.cos(yaw/2)], extras: {width, height}})
  }
  panel('End pier', [4,0,3], [edge-4,0,0], [0,high,0])
  const doc = {
    asset: {version: '2.0', generator: 'FanMade World Kit'},
    scene: 0, scenes: [{nodes: nodes.map((_, i) => i)}],
    nodes, meshes, materials, accessors, bufferViews, buffers: [{byteLength: size}]
  }
  const json = Buffer.from(JSON.stringify(doc)), aligned = Math.ceil(json.length / 4) * 4
  const header = Buffer.alloc(28 + aligned, 32)
  header.write('glTF', 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(header.length + size, 8)
  header.writeUInt32LE(aligned, 12)
  header.writeUInt32LE(0x4e4f534a, 16)
  json.copy(header, 20)
  header.writeUInt32LE(size, 20 + aligned)
  header.writeUInt32LE(0x004e4942, 24 + aligned)
  return Buffer.concat([header, ...chunks])
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = process.argv[2] || 'studio.generated.glb'
  writeFileSync(output, buildStudio(), {flag: 'wx'})
  console.log('Created ' + output)
}
