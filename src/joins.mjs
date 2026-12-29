// A project stays editable when inserted into another project. Only IDs
// that collide change. All source parts, materials and internal links survive.
import { requireThat } from './geometry.mjs'
import { encodeModel } from './export.mjs'
import { space, available, projectStats } from './project.mjs'
import { shapes } from './templates/shapes.mjs'
import { assemble } from './walk.mjs'
import { limits } from './openings.mjs'

function unique(used, id) {
  let next = id
  for (let n = 2; used.has(next); n++) next = id.slice(0, 31 - String(n).length) + '-' + n
  used.add(next)
  return next
}

// Independent walkway. Its two ends can have different clearances.
// The floor is flush at each sill, including at the edges of the kerb.
export function promenade(id, name, a, b, length = 5) {
  requireThat(
    [a, b].every((d) => d.width >= 0.7 && d.width <= 10 && d.height >= 2.02 && d.height <= 6) &&
      Number.isFinite(length) &&
      length >= 2 &&
      length <= 16,
    'scale',
    'Invalid transition dimensions'
  )
  const { box, bar, section, finish } = shapes()
  const width = Math.max(2.6, a.width + 0.24, b.width + 0.24),
    r = width / 2
  const stone = 0xd5cabb,
    bronze = 0x936441,
    oak = 0xba8450,
    steel = 0x374848
  box(0x696862, 0, -0.09, length / 2, width, 0.15, length)
  const count = Math.round(length / 0.38)
  for (let j = 0; j < count; j++) {
    const z = ((j + 0.5) * length) / count
    box(j % 3 === 0 ? 0xaea296 : stone, 0, -0.016, z, width - 0.34, 0.032, length / count - 0.004)
  }
  for (const side of [-1, 1]) {
    const x = side * (r - 0.07)
    box(steel, x, 0.05, length / 2, 0.14, 0.1, length)
    box(bronze, side * (r - 0.24), 0.002, length / 2, 0.023, 0.004, length)
    box(steel, x, 0.4, length / 2, 0.035, 0.05, length)
    box(oak, x, 0.94, length / 2, 0.07, 0.08, length)
    const posts = Math.ceil(length / 0.46)
    for (let j = 0; j <= posts; j++)
      box(steel, x, 0.46, 0.09 + (j * (length - 0.18)) / posts, 0.038, 0.92, 0.038)
  }
  // Recess the timber arches so they never touch an author's facade.
  const n = Math.max(2, Math.round(length / 2.4))
  for (let k = 0; k < n; k++) {
    const z = 0.34 + ((length - 0.68) * k) / (n - 1)
    const h = Math.max(2.45, a.height, b.height) + 0.08
    for (const s of [-1, 1]) {
      box(steel, s * (r - 0.06), h / 2, z, 0.115, h, 0.155)
      box(bronze, s * (r - 0.06), 0.2, z, 0.14, 0.4, 0.185)
      box(0xffda88, s * (r - 0.13), 1.44, z, 0.021, 0.41, 0.064)
    }
    section('roof', () => {
      const at = (j) => [
        Math.cos((j * Math.PI) / 12) * (r - 0.06),
        h + 0.49 * Math.sin((j * Math.PI) / 12),
        z
      ]
      for (let j = 0; j < 12; j++) bar(oak, at(j), at(j + 1), 0.12, 0.14)
      box(0xf8c877, 0, h + 0.36, z, 0.5, 0.042, 0.075)
    })
  }
  return space(
    id,
    name,
    encodeModel(
      finish([
        { id: 'in', frame: [0, 0, 0, 0], width: a.width, height: a.height },
        { id: 'out', frame: [0, 0, length, Math.PI], width: b.width, height: b.height }
      ])
    )
  )
}

export function joinProjects(host, guest, { from, exit, to, entry, bridge = 0, zh = false }) {
  projectStats(host)
  projectStats(guest)
  const a = available(host).find((p) => p.part === from && p.door.id === exit)?.door
  const b = available(guest).find((p) => p.part === to && p.door.id === entry)?.door
  requireThat(a && b, 'missing', 'Select two free entrances')
  const ids = new Set(host.parts.map((p) => p.id))
  const names = new Map(guest.parts.map((p) => [p.id, unique(ids, p.id)]))
  const links = [...host.links]
  const parts = [...host.parts]
  if (bridge) {
    const id = unique(ids, 'arcade')
    parts.push(promenade(id, zh ? '连接长廊' : 'Arcade', a, b, bridge))
    links.push({ from, exit, to: id, entry: 'in' }, { from: id, exit: 'out', to: names.get(to), entry })
  } else links.push({ from, exit, to: names.get(to), entry })
  parts.push(...guest.parts.map((p) => ({ ...p, id: names.get(p.id) })))
  links.push(...guest.links.map((l) => ({ ...l, from: names.get(l.from), to: names.get(l.to) })))
  const joined = { ...host, parts, links }
  projectStats(joined)
  return joined
}

export function suggestJoin(
  host,
  guest,
  { preferred, source, target, mode = 'auto', zh = false } = {}
) {
  const choices = []
  const free = available(guest)
  const bound = target ? free.filter((q) => q.part + '/' + q.door.id === target) : free
  const left = available(host)
  // Interleave different entrances before trying another bridge length.
  for (const { part: from, door: a } of left) {
    if (source && source !== from + '/' + a.id) continue
    for (const { part: to, door: b } of bound) {
      const width = Math.abs(a.width - b.width),
        height = Math.abs(a.height - b.height)
      const direct = width <= limits.width + 1e-9 && height <= limits.height + 1e-9
      const pair = { from, exit: a.id, to, entry: b.id, zh }
      const rank =
        (from === preferred ? 0 : 3) + Math.cos(a.frame[3] - b.frame[3]) + Math.min(0.5, width + height)
      if (direct && mode !== 'bridge') choices.push({ ...pair, rank, bridge: 0 })
      if (mode !== 'direct')
        for (const bridge of [5, 10]) choices.push({ ...pair, rank: rank + bridge, bridge })
    }
  }
  const ordered = choices.sort((a, b) => a.rank - b.rank)
  const seen = new Set()
  const limit =
    host.parts.length + guest.parts.length > 8 ||
    guest.parts.some((p) => p.model.stats.triangles > 100000)
      ? 6
      : 12
  // Reserve a turn for an adapter even when many direct pairs are possible.
  const trials = [
    ...ordered.slice(0, Math.ceil(limit / 2)),
    ...ordered.filter((c) => c.bridge).slice(0, 3),
    ...ordered
  ]
  let failure
  for (const choice of trials) {
    if (seen.has(choice)) continue
    if (seen.size >= limit) break
    seen.add(choice)
    try {
      const project = joinProjects(host, guest, choice)
      const scene = assemble(project)
      if (scene.ok) return { project, choice }
      failure ??= scene.issues.find((i) => i.level === 'error')?.code
    } catch (e) {
      if (!['extent', 'complex', 'project', 'budget', 'scale'].includes(e.code)) throw e
      failure ??= e.code
    }
  }
  return { project: null, reason: failure ?? 'missing' }
}
