// Read static portal transforms from the JSON chunk only. Mesh buffers and
// images are never decoded. No external resources are resolved.
const fail = (message) => {
  throw Error(message)
}
function vec(value, n) {
  if (!Array.isArray(value) || value.length !== n || !value.every(Number.isFinite)) {
    fail('Invalid node transform')
  }
  return value
}
export function transform(node) {
  if (node.matrix !== undefined) {
    if (['rotation', 'translation', 'scale'].some((k) => k in node)) fail('Mixed node transforms')
    const m = vec(node.matrix, 16)
    if (m[3] || m[7] || m[11] || m[15] !== 1) fail('Expected an affine matrix')
    return m
  }
  const [x, y, z, w] = vec(node.rotation ?? [0, 0, 0, 1], 4)
  const [a, b, c] = vec(node.scale ?? [1, 1, 1], 3)
  const p = vec(node.translation ?? [0, 0, 0], 3)
  if (Math.abs(Math.hypot(x, y, z, w) - 1) > 1e-5) fail('Invalid node rotation')
  return [
    a * (1 - 2 * (y * y + z * z)),
    2 * a * (x * y + z * w),
    2 * a * (x * z - y * w),
    0,
    2 * b * (x * y - z * w),
    b * (1 - 2 * (x * x + z * z)),
    2 * b * (y * z + x * w),
    0,
    2 * c * (x * z + y * w),
    2 * c * (y * z - x * w),
    c * (1 - 2 * (x * x + y * y)),
    0,
    ...p,
    1
  ]
}
export function compose(a, b) {
  return b.map((_, i) => {
    const row = i % 4,
      col = i - row
    return (
      a[row] * b[col] + a[row + 4] * b[col + 1] + a[row + 8] * b[col + 2] + a[row + 12] * b[col + 3]
    )
  })
}

export function unpack(input, { source = false } = {}) {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input
  if (!(bytes instanceof Uint8Array) || bytes.length < 24 || bytes.length > 24 * 1024 ** 2)
    fail('Expected a GLB up to 24 MiB')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (at) => view.getUint32(at, true)
  if (word(0) !== 0x46546c67 || word(4) !== 2 || word(8) !== bytes.length || word(16) !== 0x4e4f534a)
    fail('Expected a GLB 2.0 file')
  const len = word(12)
  if (!len || len % 4 || len > 1024 ** 2 || 20 + len > bytes.length) fail('Invalid GLB JSON chunk')
  let doc
  try {
    doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, 20 + len)))
  } catch {
    fail('Unreadable GLB JSON')
  }
  if (
    doc?.asset?.version !== '2.0' ||
    !Array.isArray(doc.nodes) ||
    doc.nodes.length > 2048 ||
    !Array.isArray(doc.scenes) ||
    !Array.isArray(doc.scenes[doc.scene ?? 0]?.nodes) ||
    (!source && (doc.scenes.length !== 1 || (doc.scene ?? 0) !== 0 || doc.animations?.length))
  )
    fail('Expected one static scene')
  const end = 20 + len
  if (end === bytes.length) return { doc, bin: null }
  if (
    end + 8 > bytes.length ||
    word(end + 4) !== 0x004e4942 ||
    word(end) % 4 ||
    end + 8 + word(end) !== bytes.length
  )
    fail('Invalid GLB binary chunk')
  return { doc, bin: new Uint8Array(bytes.buffer, bytes.byteOffset + end + 8, word(end)) }
}

export function inspectNodes(doc, onNode = () => {}) {
  const seen = new Set(),
    openings = []
  function visit(index, parent, depth) {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= doc.nodes.length ||
      seen.has(index) ||
      depth > 64
    )
      fail('Invalid or repeated scene node')
    seen.add(index)
    const node = doc.nodes[index]
    if (!node || typeof node !== 'object' || !Array.isArray(node.children ?? []))
      fail('Invalid scene node')
    const m = vec(compose(parent, transform(node)), 16)
    onNode(node, m)
    if (typeof node.name === 'string' && node.name.startsWith('PORTAL_')) {
      const deviation = Math.hypot(
        m[1],
        m[4],
        m[5] - 1,
        m[6],
        m[9],
        m[0] - m[10],
        m[2] + m[8],
        Math.hypot(m[0], m[8]) - 1
      )
      if (node.mesh !== undefined || node.children?.length || deviation > 1e-5) {
        fail('Portal markers must be unscaled upright empty nodes')
      }
      openings.push({
        id: node.name.slice(7),
        width: node.extras?.width,
        height: node.extras?.height,
        frame: [m[12], m[13], m[14], Math.atan2(m[8], m[10])]
      })
    }
    for (const child of node.children ?? []) visit(child, m, depth + 1)
  }
  for (const root of doc.scenes[0].nodes) visit(root, transform({}), 0)
  return openings
}

export function readMarkers(bytes) {
  const openings = inspectNodes(unpack(bytes).doc)
  if (!openings.length) fail('No PORTAL_ markers in the scene')
  return openings
}
