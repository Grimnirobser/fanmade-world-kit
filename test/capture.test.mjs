import assert from 'node:assert/strict'
import test from 'node:test'
import { zipSync } from 'three/addons/libs/fflate.module.js'
import * as T from 'three'
import draco from 'draco3dgltf'
import { ingestFiles, decodeModel, unzipScene, templateGLB, encodeModel } from '../src/index.mjs'
import { captureScene } from '../src/capture.mjs'
import { packGLB } from '../src/export.mjs'
const text = (s) => new TextEncoder().encode(s)

test('capture live, grouped and instanced meshes while refusing custom shading by default', async () => {
  const scene = new T.Group()
  scene.position.set(-12, 7.2, 3)
  scene.rotation.y = 0.34
  const floor = new T.Mesh(new T.BoxGeometry(12, 0.26, 9), new T.MeshBasicMaterial({ color: 0xeab167 }))
  floor.position.y = -0.13
  const m = new T.MeshStandardMaterial({ color: 0x608060, emissive: 0x46a65f, emissiveIntensity: 3.2 })
  const post = new T.InstancedMesh(new T.BoxGeometry(0.2, 2, 0.2), m, 3)
  for (let i = 0; i < 3; i++) {
    post.setMatrixAt(i, new T.Matrix4().makeTranslation(4.5, 1, i - 1))
    post.setColorAt(i, new T.Color(i === 1 ? 0x6699ff : 0xff7799))
  }
  const hidden = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.ShaderMaterial())
  hidden.visible = false
  scene.add(floor, post, hidden)
  const { bytes, stats } = await captureScene(scene)
  assert.equal(stats.triangles, 48)
  assert.equal(stats.draws, 2)
  const g = decodeModel(bytes)
  assert(g.materials[0].unlit)
  assert.equal(g.materials[1].strength, 3.2)
  assert(g.meshes[1].color.length)
  assert((await ingestFiles([{ name: 'street.glb', data: bytes }])).info.ready)
  hidden.visible = true
  await assert.rejects(captureScene(scene), { code: 'bake' })
  assert((await captureScene(scene, { approximate: true })).notices.length)
  assert.equal(scene.children.length, 3)
})
test('ZIP import ignores non-model content, checks CRC and rejects ambiguous or external references', async () => {
  const bytes = templateGLB('walk')
  const good = zipSync({
    'local/entrance.glb': bytes,
    'run.js': text('ignored'),
    '__MACOSX/._other.glb': text('ignored')
  })
  const sources = await unzipScene(good)
  assert.deepEqual(
    sources.map((s) => s.name),
    ['local/entrance.glb']
  )
  const result = await ingestFiles([{ name: 'room.zip', data: good }])
  assert(result.info.ready)
  assert.equal(result.info.stats.triangles, decodeModel(bytes).stats.triangles)
  const ambiguous = zipSync({ 'one.glb': bytes, 'two.glb': bytes })
  await assert.rejects(ingestFiles([{ name: 'two.zip', data: ambiguous }]), { code: 'bundle' })
  for (const n of ['../bad.glb', '/root.glb', 'x\\..\\z.glb', 'file://bad.glb']) {
    await assert.rejects(unzipScene(zipSync({ [n]: bytes })), { code: 'external' })
  }
  const stored = zipSync({ 'a.glb': bytes }, { level: 0 })
  stored[80] ^= 1
  await assert.rejects(unzipScene(stored), { code: 'archive' })
  await assert.rejects(unzipScene(stored.subarray(0, 10)), { code: 'archive' })
})
test('a real Draco bitstream is expanded before checking and stored as ordinary triangles', async () => {
  const lib = await draco.createEncoderModule({})
  const encoder = new lib.Encoder(),
    mesh = new lib.Mesh(),
    builder = new lib.MeshBuilder(),
    output = new lib.DracoInt8Array()
  try {
    const index = new Uint32Array([0, 1, 2, 0, 2, 3])
    builder.AddFacesToMesh(mesh, 2, index)
    const position = builder.AddFloatAttributeToMesh(
      mesh,
      lib.POSITION,
      4,
      3,
      new Float32Array([0, 0, 0, 0, 0, 8, 7, 0, 8, 7, 0, 0])
    )
    const count = encoder.EncodeMeshToDracoBuffer(mesh, output)
    const data = Uint8Array.from({ length: count }, (_, i) => output.GetValue(i))
    const key = 'KHR_draco_mesh_compression'
    const doc = {
      asset: { version: '2.0' },
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      buffers: [{ byteLength: count }],
      bufferViews: [{ buffer: 0, byteLength: count }],
      extensionsUsed: [key],
      extensionsRequired: [key],
      accessors: [
        { componentType: 5126, count: 4, type: 'VEC3' },
        { componentType: 5123, count: 6, type: 'SCALAR' }
      ],
      meshes: [
        {
          primitives: [
            {
              attributes: { POSITION: 0 },
              indices: 1,
              extensions: { [key]: { bufferView: 0, attributes: { POSITION: position } } }
            }
          ]
        }
      ]
    }
    const load = () =>
      ingestFiles([{ name: 'input.glb', data: packGLB(doc, [[0, data]], Math.ceil(count / 4) * 4) }])
    const { project, info } = await load()
    assert(info.ready)
    assert.equal(info.stats.triangles, 2)
    const clean = encodeModel(project.parts[0].model)
    assert(!new TextDecoder().decode(clean).includes(key))
    doc.accessors[0].count = 14
    await assert.rejects(load(), { code: 'compression' })
  } finally {
    for (const v of [builder, encoder, mesh, output]) lib.destroy(v)
  }
})

test('use physical material parameters, the second texture coordinate set and a night preset', async () => {
  const map = new T.Texture()
  map.channel = 1
  map.repeat.set(2, 3)
  const m = new T.MeshPhysicalMaterial({
    clearcoat: 0.55,
    clearcoatRoughness: 0.27,
    ior: 1.55,
    specularIntensity: 0.84,
    transmission: 0.17,
    thickness: 0.08,
    iridescence: 0.3,
    sheen: 0.21,
    transmissionMap: map
  })
  const g = new T.BoxGeometry()
  g.setAttribute('uv1', g.getAttribute('uv').clone())
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  )
  const { bytes } = await captureScene(new T.Mesh(g, m), {
    look: 'night',
    readImage: () => ({ bytes: png, mimeType: 'image/png' })
  })
  const saved = decodeModel(bytes)
  assert.equal(saved.look, 'night')
  assert.equal(saved.materials[0].physical.ior, 1.55)
  assert.equal(saved.materials[0].physical.transmission, 0.17)
  assert.equal(saved.materials[0].physical.clearcoat, 0.55)
  assert.equal(saved.materials[0].channels.transmissionMap, 1)
  assert.equal(saved.meshes[0].uv1.length, saved.meshes[0].uv.length)
  assert.deepEqual(bytes, encodeModel(saved))
})
