// The host supplies a trusted base project and a short list of real exits.
// Guest files describe geometry only. They cannot choose a host, URL or code.
import {
  openProject,
  saveProject,
  compactModel,
  available,
  suggestJoin,
  assemble
} from '../src/index.mjs'
import { displayTexture } from './display-textures.mjs'
import { expect } from './inbox.mjs'

export function buildDistrict({ host, items }) {
  let project = openProject(host)
  expect(assemble(project).ok, 'geometry')
  const active = []
  for (const [index, item] of items.entries()) {
    try {
      const guest = openProject(item.bytes)
      expect(
        available(guest).some((p) => p.part + '/' + p.door.id === item.entry),
        'missing'
      )
      expect(assemble(guest).ok, 'geometry')
      // Only the approved title and rendered contents are exposed. Omit
      // internal room names, unused materials, author notes and identities.
      const ids = new Map(guest.parts.map((p, i) => [p.id, 'guest-' + (index + 1) + '-' + (i + 1)]))
      const [source, door] = item.entry.split('/')
      guest.parts = guest.parts.map((p, i) => ({
        ...p,
        id: ids.get(p.id),
        model: compactModel(p.model),
        name: item.title.slice(0, 56).toWellFormed() + (guest.parts.length > 1 ? ' · ' + (i + 1) : '')
      }))
      for (const part of guest.parts) part.model.images = part.model.images.map(displayTexture)
      guest.links = guest.links.map((l) => ({ ...l, from: ids.get(l.from), to: ids.get(l.to) }))
      const match = suggestJoin(project, guest, {
        source: item.exit,
        target: ids.get(source) + '/' + door,
        zh: item.zh
      })
      expect(match.project, match.reason ?? 'geometry')
      const checked = openProject(saveProject(match.project))
      expect(assemble(checked).ok, 'geometry')
      project = checked
      active.push({ slot: item.slot, revision: item.revision })
    } catch (e) {
      // Only additional neighbours may be omitted. The selected work must
      // always be present and physically connected to the chosen host exit.
      if (index === 0) throw e
    }
  }
  expect(active.length, 'missing')
  const bytes = saveProject(project)
  return { bytes, active }
}
