export { decodeModel, budgets, KitError } from './geometry.mjs'
export { readMarkers } from './glb.mjs'
export { checkOpenings, limits } from './openings.mjs'
export { encodeModel, exportGLB } from './export.mjs'
export { templateGLB, templates } from './templates/campus.mjs'
export { openProject, saveProject, sampleProject, space, withMarkers } from './project.mjs'
export { layout, worldPoint, localPoint } from './layout.mjs'
export { assemble } from './walk.mjs'
import { projectStats } from './project.mjs'
import { limits } from './openings.mjs'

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

// A suggestion is never persisted until the author confirms a pair. A size
// match does not imply that the two rooms have a shared real-world location.
export function candidates(project, incoming, preferred) {
  const result = []
  for (const { part, door } of available(project))
    for (const target of incoming.model.markers) {
      const width = Math.abs(door.width - target.width),
        height = Math.abs(door.height - target.height)
      if (width > limits.width + 1e-9 || height > limits.height + 1e-9) continue
      const facing = Math.cos(door.frame[3] - target.frame[3])
      const rank = (part === preferred ? 0 : 3) + facing + width + height
      result.push({ from: part, exit: door.id, entry: target.id, rank })
    }
  return result.sort((a, b) => a.rank - b.rank)
}

export function addSpace(project, part, connection) {
  const links = connection
    ? [
        ...project.links,
        { from: connection.from, exit: connection.exit, to: part.id, entry: connection.entry }
      ]
    : project.links
  const joined = { ...project, parts: [...project.parts, part], links }
  projectStats(joined)
  return joined
}
export function removeSpace(project, id) {
  const next = {
    ...project,
    parts: project.parts.filter((p) => p.id !== id),
    links: project.links.filter((e) => e.from !== id && e.to !== id)
  }
  projectStats(next)
  return next
}

export function summary(scene) {
  const { stats, seams, issues, ok, parts } = scene
  return {
    ok,
    stats,
    issues,
    seams,
    spaces: parts.map(({ id, name, pose, markers, area }) => ({ id, name, pose, markers, area })),
    walk: { length: scene.walk.length, area: scene.walk.area, waypoints: scene.walk.route }
  }
}
