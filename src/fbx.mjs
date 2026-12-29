// Optional binary FBX reader in a disposable worker. All texture references
// are resolved from the file selection, never via Three's network loaders.
import { LoadingManager, Texture } from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { budgets, requireThat } from './geometry.mjs'
import { resource } from './files.mjs'
import { decompress } from './archive.mjs'
import { captureScene } from './capture.mjs'

const valid = (ok) => requireThat(ok, 'fbx', 'Expected a bounded binary FBX with triangle geometry')
const decoder = new TextDecoder()
async function inspect(bytes) {
  valid(
    bytes.length > 160 &&
      bytes.length <= budgets.file &&
      decoder.decode(bytes.subarray(0, 21)) === 'Kaydara FBX Binary  \x00'
  )
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const version = d.getUint32(23, true)
  valid(version >= 7000 && version < 8000)
  let at = 27,
    total = 0,
    nodes = 0,
    properties = 0,
    units,
    up
  const blocks = []
  function u32() {
    const n = d.getUint32(at, true)
    at += 4
    return n
  }
  function word() {
    const n = u32()
    if (version >= 7500) valid(u32() === 0)
    return n
  }
  function readText(n) {
    valid(at + n <= d.byteLength)
    const name = decoder.decode(bytes.subarray(at, at + n))
    at += n
    valid(!['__proto__', 'prototype', 'constructor'].includes(name))
    return name
  }
  function node(limit, depth) {
    valid(++nodes <= 100000 && depth < 64)
    const end = word(),
      count = word(),
      length = word(),
      tag = readText(bytes[at++])
    if (!end) {
      valid(!count && !length && !tag)
      return false
    }
    properties += count
    valid(end <= limit && end >= at + length && properties <= 600000)
    const last = at + length
    let key
    for (let i = 0; i < count; i++) {
      const kind = String.fromCharCode(bytes[at++])
      const scalar = { C: 1, Y: 2, I: 4, F: 4, D: 8, L: 8 }[kind]
      if (scalar) {
        if (tag === 'P' && key === 'UnitScaleFactor' && kind === 'D') units = d.getFloat64(at, true)
        if (tag === 'P' && key === 'UpAxis' && kind === 'I') up = d.getInt32(at, true)
        at += scalar
      } else if (kind === 'R' || kind === 'S') {
        const n = u32()
        if (kind === 'S' && n <= 8192) {
          const name = readText(n)
          if (!i) key = name
        } else at += n
      } else {
        const stride = { b: 1, c: 1, i: 4, l: 8, f: 4, d: 8 }[kind]
        valid(stride && at + 12 <= last)
        const n = u32(),
          method = u32(),
          length = u32(),
          size = n * stride
        total += size
        valid(n <= 4200000 && total <= 48 * 1024 ** 2 && at + length <= last)
        if (method) {
          valid(method === 1 && size && blocks.length < 2048)
          blocks.push([at, length, size])
        } else valid(length === size)
        at += length
      }
      valid(at <= last)
    }
    valid(at === last)
    while (at < end) node(end, depth + 1)
    valid(at === end)
    return true
  }
  while (at + 176 <= d.byteLength && node(d.byteLength, 0)) {}
  for (const [begin, length, size] of blocks) {
    const decoded = await decompress(bytes.subarray(begin, begin + length), size, false)
    valid(decoded.length === size)
  }
  return { units, up }
}

export async function fbxGLB(file) {
  const { units, up } = await inspect(file.bytes)
  const manager = new LoadingManager()
  const pending = new Map(),
    blobs = new Map()
  manager.setURLModifier(() => {
    throw Error('No external files')
  })
  manager.addHandler(/.*/, {
    setPath(p) {
      this.path = p
      return this
    },
    load(raw) {
      if (pending.has(raw)) return pending.get(raw)
      valid(pending.size < budgets.images)
      const texture = new Texture()
      pending.set(raw, texture)
      return texture
    }
  })
  // FBXLoader uses window.URL for embedded images even when no DOM exists.
  // Keep those blobs in memory. The shim lives only for this synchronous parse.
  const shim = typeof window === 'undefined'
  if (shim)
    globalThis.window = {
      innerWidth: 1024,
      innerHeight: 768,
      URL: {
        createObjectURL(blob) {
          const id = 'blob:embedded-' + blobs.size
          blobs.set(id, blob)
          return id
        }
      }
    }
  let root
  try {
    const data = file.bytes
    root = new FBXLoader(manager).parse(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      ''
    )
  } finally {
    if (shim) delete globalThis.window
  }
  const factor = (units ?? root.userData.unitScaleFactor ?? 1) / 100
  valid(Number.isFinite(factor) && factor > 0 && factor < 10000)
  root.scale.multiplyScalar(factor)
  if (up === 2) root.rotateOnWorldAxis(root.position.clone().set(1, 0, 0), -Math.PI / 2)
  else if (up === 0) root.rotateOnWorldAxis(root.position.clone().set(0, 0, 1), Math.PI / 2)
  const images = new Map()
  for (const [ref, tex] of pending) {
    const blob = blobs.get(ref)
    if (!shim && ref.startsWith('blob:')) URL.revokeObjectURL(ref)
    const image = blob
      ? { mimeType: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) }
      : resource(ref, file)
    valid(image.mimeType === 'image/jpeg' || image.mimeType === 'image/png')
    images.set(tex, image)
    if (tex.flipY) {
      tex.repeat.y *= -1
      tex.offset.y = 1 - tex.offset.y
      tex.flipY = false
    }
  }
  const result = await captureScene(root, {
    approximate: true,
    readImage: (t) => {
      const data = images.get(t)
      requireThat(data, 'resources', 'Missing a local texture')
      return data
    }
  })
  return { bytes: result.bytes, scale: factor, animated: !!root.animations?.length }
}
