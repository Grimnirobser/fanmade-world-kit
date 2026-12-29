import { budgets, decodeModel, requireThat } from './geometry.mjs'
import { encodeModel } from './export.mjs'
import { checkOpenings } from './openings.mjs'
import { templates, templateGLB } from './templates/campus.mjs'

const format = 'world-kit/1'
const clean = (s, n) =>
  typeof s === 'string' && s.trim() && s.length <= n && !/[\p{Cc}\u2028-\u202e\u2066-\u2069]/u.test(s)
const validId = (s) => typeof s === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(s)
const known = (obj, fields) =>
  obj &&
  typeof obj === 'object' &&
  !Array.isArray(obj) &&
  Object.keys(obj).every((k) => fields.includes(k))

export function space(id, name, bytes) {
  requireThat(validId(id) && clean(name, 64), 'identity', 'Invalid space ID or name')
  return { id, name: name.trim(), model: decodeModel(bytes) }
}

export function withMarkers(part, markers) {
  if (markers.length) {
    const table = { format: 'world-openings/1', place: part.id, revision: '1', openings: markers }
    checkOpenings(table, table)
  }
  return {
    ...part,
    model: {
      ...part.model,
      markers: markers.map(({ id, frame, width, height }) => ({ id, frame: [...frame], width, height }))
    }
  }
}

export function sampleProject(zh = false) {
  const parts = ['walk', 'hall', 'passage', 'class'].map((id) =>
    space(id, templates[id][zh ? 'cn' : 'label'], templateGLB(id))
  )
  return {
    format,
    title: zh ? '校园开放日' : 'Campus open day',
    parts,
    links: [
      { from: 'walk', exit: 'north', to: 'hall', entry: 'south' },
      { from: 'hall', exit: 'east', to: 'passage', entry: 'west' },
      { from: 'passage', exit: 'south', to: 'class', entry: 'north' }
    ]
  }
}

export function projectStats(project) {
  requireThat(
    project?.format === format &&
      clean(project.title, 80) &&
      Array.isArray(project.parts) &&
      project.parts.length > 0 &&
      project.parts.length <= budgets.parts &&
      Array.isArray(project.links) &&
      project.links.length <= 64,
    'project',
    'Expected a world-kit/1 project with 1 to 12 spaces'
  )
  const ids = new Set(),
    totals = { triangles: 0, vertices: 0, draws: 0, textures: 0, pixels: 0, markers: 0 }
  for (const part of project.parts) {
    requireThat(
      validId(part?.id) && !ids.has(part.id) && clean(part.name, 64),
      'identity',
      'Invalid or repeated space ID'
    )
    ids.add(part.id)
    for (const k of ['triangles', 'vertices', 'draws', 'textures', 'pixels'])
      totals[k] += part.model.stats[k]
    if (part.model.stats.points) totals.points = (totals.points ?? 0) + part.model.stats.points
    totals.markers += part.model.markers.length
  }
  requireThat(
    (totals.points ?? 0) <= budgets.points &&
      totals.vertices <= budgets.vertices &&
      totals.triangles <= budgets.triangles &&
      totals.draws <= budgets.draws &&
      totals.pixels <= budgets.pixels &&
      totals.textures <= budgets.images &&
      totals.markers <= 96,
    'budget',
    'Combined project exceeds the scene budget'
  )
  const occupied = new Set()
  for (const link of project.links) {
    requireThat(
      known(link, ['from', 'exit', 'to', 'entry']) &&
        ids.has(link.from) &&
        ids.has(link.to) &&
        link.from !== link.to &&
        validId(link.exit) &&
        validId(link.entry),
      'links',
      'Invalid connection'
    )
    for (const key of [link.from + '/' + link.exit, link.to + '/' + link.entry]) {
      requireThat(!occupied.has(key), 'occupied', 'This doorway is already in use')
      occupied.add(key)
    }
  }
  return totals
}

function toBase64(data) {
  if (typeof Buffer !== 'undefined')
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64')
  const list = []
  for (let i = 0; i < data.length; i += 24576)
    list.push(btoa(String.fromCharCode(...data.subarray(i, i + 24576))))
  return list.join('')
}
export function fromBase64(raw) {
  requireThat(
    typeof raw === 'string' &&
      raw.length <= (budgets.file * 4) / 3 &&
      raw.length % 4 === 0 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(raw),
    'encoding',
    'Invalid embedded file'
  )
  if (typeof Buffer !== 'undefined') return Buffer.from(raw, 'base64')
  const str = atob(raw),
    bytes = new Uint8Array(str.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = str.charCodeAt(i)
  return bytes
}

export function saveProject(project) {
  projectStats(project)
  const parts = project.parts.map(({ id, name, model }) => ({
    id,
    name,
    glb: toBase64(encodeModel(model))
  }))
  const links = project.links.map(({ from, exit, to, entry }) => ({ from, exit, to, entry }))
  const data = new TextEncoder().encode(JSON.stringify({ format, title: project.title, parts, links }))
  requireThat(data.length <= budgets.project, 'size', 'Project file exceeds 48 MiB')
  return data
}

export function openProject(bytes) {
  requireThat(
    bytes?.byteLength > 0 && bytes.byteLength <= budgets.project,
    'size',
    'Project file exceeds 48 MiB'
  )
  let doc
  try {
    doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {}
  requireThat(
    known(doc, ['format', 'title', 'parts', 'links']) &&
      doc.format === format &&
      Array.isArray(doc.parts) &&
      doc.parts.length <= budgets.parts,
    'project',
    'Invalid project file'
  )
  const parts = []
  for (const item of doc.parts) {
    requireThat(known(item, ['id', 'name', 'glb']), 'project', 'Unexpected project data')
    parts.push(space(item.id, item.name, fromBase64(item.glb)))
    // Stop oversized projects without allocating every expanded model.
    projectStats({ format, title: doc.title, parts, links: [] })
  }
  const project = { format, title: doc.title, parts, links: doc.links }
  projectStats(project)
  return project
}

export function createProject(title, first) {
  const project = { format: 'world-kit/1', title, parts: [first], links: [] }
  projectStats(project)
  return project
}

export function available(project) {
  const taken = new Set(project.links.flatMap((e) => [e.from + '/' + e.exit, e.to + '/' + e.entry]))
  return project.parts.flatMap((part) =>
    part.model.markers
      .filter((d) => !taken.has(part.id + '/' + d.id))
      .map((door) => ({ part: part.id, door }))
  )
}
