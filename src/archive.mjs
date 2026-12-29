import { budgets, requireThat } from './geometry.mjs'
import { localPath, extOf, textOf } from './files.mjs'

const supported = new Set([
  'glb',
  'gltf',
  'obj',
  'mtl',
  'bin',
  'png',
  'jpg',
  'jpeg',
  'ply',
  'stl',
  'off',
  'fbx',
  'splat',
  'worldkit'
])
const check = (ok) => requireThat(ok, 'archive', 'Use a standard, unencrypted ZIP with one scene')
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1
  return n
})
function checksum(data) {
  let crc = 0xffffffff
  for (const value of data) crc = (crc >>> 8) ^ table[(crc ^ value) & 255]
  return (crc ^ 0xffffffff) >>> 0
}
export async function decompress(bytes, expected, raw = true) {
  // Node 20 has a smaller set of DecompressionStream formats.
  if (typeof process !== 'undefined' && process.versions?.node) {
    const { inflateRawSync, inflateSync } = await import('node:zlib')
    return (raw ? inflateRawSync : inflateSync)(bytes, { maxOutputLength: expected })
  }
  const output = new Uint8Array(expected)
  const reader = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream(raw ? 'deflate-raw' : 'deflate'))
    .getReader()
  let length = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      check(length + value.length <= expected)
      output.set(value, length)
      length += value.length
    }
    check(length === expected)
    return output
  } finally {
    await reader.cancel()
  }
}

// No files are extracted to disk. The central directory is read first so
// both the advertised and the real decompressed sizes can be bounded.
export async function unzipScene(input) {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input
  check(bytes instanceof Uint8Array && bytes.length <= budgets.project && bytes.length >= 22)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const u16 = (i) => view.getUint16(i, true),
    u32 = (i) => view.getUint32(i, true)
  let end = bytes.length - 22
  for (; end >= Math.max(0, bytes.length - 65557); end--) {
    if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break
  }
  check(end >= 0 && u32(end) === 0x06054b50 && u32(end + 4) === 0)
  const count = u16(end + 10),
    base = u32(end + 16)
  check(count === u16(end + 8) && count <= 256 && base + u32(end + 12) === end)
  const list = [],
    ranges = [],
    names = new Set()
  let at = base,
    total = 0
  for (let j = 0; j < count; j++) {
    check(at + 46 <= end && u32(at) === 0x02014b50)
    const flags = u16(at + 8),
      method = u16(at + 10),
      crc = u32(at + 16),
      length = u32(at + 20),
      size = u32(at + 24)
    const str = u16(at + 28),
      offset = u32(at + 42)
    check(
      !(flags & 1) &&
        [0, 8].includes(method) &&
        str &&
        str <= 1024 &&
        at + 46 + str <= end &&
        u16(at + 34) === 0
    )
    check(
      offset + 30 <= base &&
        u32(offset) === 0x04034b50 &&
        flags === u16(offset + 6) &&
        method === u16(offset + 8) &&
        str === u16(offset + 26)
    )
    const start = offset + 30 + str + u16(offset + 28)
    check(start + length <= base && ranges.every(([a, b]) => b <= offset || a >= start + length))
    ranges.push([offset, start + length])
    const name = textOf(bytes.subarray(at + 46, at + 46 + str))
    check(name === textOf(bytes.subarray(offset + 30, offset + 30 + str)))
    at += 46 + str + u16(at + 30) + u16(at + 32)
    check(at <= end)
    total += size
    requireThat(total <= budgets.project, 'size', 'ZIP expands past 48 MiB')
    const dir = name.endsWith('/')
    const path = localPath(dir ? name.slice(0, -1) : name)
    if (
      dir ||
      path.split('/').some((v) => v === '__MACOSX' || v.startsWith('.')) ||
      !supported.has(extOf(path))
    )
      continue
    check(!names.has(path) && list.length < 65 && size > 0)
    names.add(path)
    list.push({ name: path, method, crc, size, bytes: bytes.subarray(start, start + length) })
  }
  check(at === end && list.length)
  const files = []
  for (const item of list) {
    let data
    try {
      data = item.method === 8 ? await decompress(item.bytes, item.size) : item.bytes
    } catch {
      check(false)
    }
    check(data.length === item.size && checksum(data) === item.crc)
    files.push({ name: item.name, data })
  }
  return files
}
