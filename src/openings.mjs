// Door frames are [x, y, z, yaw]. Local +Z points into the room.
// Check the view from each opening to every other opening. Expressing both
// layouts in that opening's frame cancels translation and the author's yaw.
export const limits = Object.freeze({
  horizontal: 0.020, vertical: 0.010, width: 0.010, height: 0.010, yaw: Math.PI / 180
})

function validate(table) {
  const validText = s => typeof s === 'string' && s.length > 0 && s.length <= 120 && !/[\x00-\x1f\x7f]/u.test(s)
  if (table?.format !== 'world-openings/1' || !validText(table.place) || !validText(table.revision)) {
    throw Error('Expected a world-openings/1 table with a place and revision')
  }
  if (!Array.isArray(table.openings) || table.openings.length < 1 || table.openings.length > 64) {
    throw Error('Expected 1 to 64 openings')
  }
  const doors = new Map()
  for (const door of table.openings) {
    if (typeof door?.id !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(door.id)) throw Error('Invalid opening ID')
    if (doors.has(door.id)) throw Error('Duplicate opening ' + door.id)
    if (!Array.isArray(door.frame) || door.frame.length !== 4 ||
        !Array.from(door.frame).every(n => Number.isFinite(n) && Math.abs(n) <= 100000)) {
      throw Error('Expected [x, y, z, yaw] in ' + door.id)
    }
    if (![door.width, door.height].every(n => Number.isFinite(n) && n > 0 && n <= 100)) {
      throw Error('Expected positive dimensions in metres for ' + door.id)
    }
    doors.set(door.id, door)
  }
  return doors
}

function relative(from, to) {
  const [x, y, z, yaw] = from.frame
  const [u, v, w, heading] = to.frame
  const c = Math.cos(yaw), s = Math.sin(yaw)
  return [(u - x) * c - (w - z) * s, v - y, (u - x) * s + (w - z) * c, heading - yaw]
}

export function checkOpenings(reference, candidate) {
  const a = validate(reference), b = validate(candidate)
  if (reference.place !== candidate.place || reference.revision !== candidate.revision) {
    throw Error('Place or revision mismatch')
  }
  if (a.size !== b.size || [...a.keys()].some(id => !b.has(id))) throw Error('Opening IDs do not match')
  const issues = []
  let horizontal = 0
  function check(ids, measure, value) {
    if (measure === 'horizontal') horizontal = Math.max(horizontal, value)
    if (value > limits[measure] + 1e-9) issues.push({ ids, measure, value, limit: limits[measure] })
  }
  const ids = [...a.keys()]
  for (const [i, id] of ids.entries()) {
    for (const k of ['width', 'height']) check([id], k, Math.abs(a.get(id)[k] - b.get(id)[k]))
    for (const other of ids.slice(i + 1)) {
      const span = (set, p, q) => relative(set.get(p), set.get(q))
      const delta = (p, q) => {
        const r = span(a, p, q), t = span(b, p, q)
        return r.map((n, k) => n - t[k])
      }
      const d = delta(id, other), back = delta(other, id)
      const pair = [id, other]
      check(pair, 'horizontal', Math.max(Math.hypot(d[0], d[2]), Math.hypot(back[0], back[2])))
      check(pair, 'vertical', Math.abs(d[1]))
      check(pair, 'yaw', Math.abs(Math.atan2(Math.sin(d[3]), Math.cos(d[3]))))
    }
  }
  return { ok: issues.length === 0, count: ids.length, horizontal, issues }
}
