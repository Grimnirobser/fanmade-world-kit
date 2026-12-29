// Restrict the visitor copy to render data. Receipt data and originals
// stay in the inbox. This removes common metadata, not information visible
// in pixels, baked textures, geometry or colour profiles.
import { expect } from './inbox.mjs'

function png(bytes, retain) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  retain(0, 8)
  const keep = new Set([
    'IHDR',
    'PLTE',
    'IDAT',
    'IEND',
    'tRNS',
    'gAMA',
    'sRGB',
    'iCCP',
    'cHRM',
    'sBIT',
    'bKGD'
  ])
  let image = false
  for (let i = 8; i + 12 <= bytes.length; ) {
    const n = v.getUint32(i),
      end = i + 12 + n
    expect(end <= bytes.length, 'image')
    const key = String.fromCharCode(...bytes.subarray(i + 4, i + 8))
    if (key === 'IDAT') image = true
    if (keep.has(key)) retain(i, end)
    if (key === 'IEND') {
      expect(image && n === 0, 'image')
      return
    }
    i = end
  }
  expect(false, 'image')
}
function jpeg(bytes, retain) {
  let at = 2,
    sawScan = false
  retain(0, 2)
  while (at < bytes.length) {
    const from = at
    expect(bytes[at++] === 255, 'image')
    while (bytes[at] === 255) at++
    const id = bytes[at++]
    if (id === 217) {
      expect(sawScan, 'image')
      retain(from, at)
      return
    }
    expect(id && at + 2 <= bytes.length, 'image')
    const length = bytes[at] * 256 + bytes[at + 1]
    expect(length >= 2 && at + length <= bytes.length, 'image')
    const label = String.fromCharCode(...bytes.subarray(at + 2, at + 13))
    if (
      ((id < 224 || id > 239) && id !== 254) ||
      (id === 226 && label === 'ICC_PROFILE') ||
      (id === 238 && label.startsWith('Adobe'))
    )
      retain(from, at + length)
    at += length
    if (id !== 218) continue
    sawScan = true
    const image = at
    while (at < bytes.length) {
      if (bytes[at] !== 255) {
        at++
        continue
      }
      const c = bytes[at + 1]
      if (c === 0 || c === 255 || (c >= 208 && c <= 215)) {
        at += c === 255 ? 1 : 2
        continue
      }
      break
    }
    retain(image, at)
  }
  expect(false, 'image')
}
export function displayTexture(image) {
  const { bytes, mimeType } = image
  const result = new Uint8Array(bytes.length)
  let used = 0
  function retain(a, b) {
    result.set(bytes.subarray(a, b), used)
    used += b - a
  }
  if (mimeType === 'image/png') png(bytes, retain)
  else jpeg(bytes, retain)
  return { ...image, bytes: result.subarray(0, used) }
}
