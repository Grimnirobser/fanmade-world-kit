import {
  sampleProject,
  openProject,
  saveProject,
  assemble,
  space,
  templateGLB,
  encodeModel,
  exportGLB,
  ingestFiles,
  suggestJoin,
  available
} from '../src/index.mjs'

async function run({ action, project, data, id, name, kind, size, opening, zh }) {
  if (action === 'doors') {
    const incoming = openProject(data)
    return available(incoming).map(({ part, door }) => ({
      name: incoming.parts.find((p) => p.id === part).name,
      label: door.id,
      width: door.width,
      entry: part + '/' + door.id
    }))
  }
  if (action === 'intake') {
    const result = await ingestFiles(data.files, { ...data.options, zh })
    if (project && result.info.ready) {
      const { choice, reason } = suggestJoin(project, result.project, { preferred: id, zh })
      result.info.choice = choice
      result.info.reason = reason
    }
    return result
  }
  if (action === 'fit') {
    const next = suggestJoin(project, data.guest, { ...data.options, zh })
    if (!next.project) throw { code: next.reason || 'missing' }
    project = next.project
  }
  if (action === 'import') return space(id, name, data)
  if (action === 'build') return space(id, name, templateGLB(kind, { size, opening }))
  if (action === 'room') return encodeModel(data)
  if (action === 'save') return saveProject(project)
  if (action === 'load') project = openProject(data)
  if (action === 'sample') project = sampleProject(zh)
  const scene = assemble(project)
  if (action === 'merge') return exportGLB(scene)
  delete scene.walk.grid.cell
  delete scene.walk.grid.coord
  delete scene.walk.groundAt
  delete scene.walk.canTravel
  delete scene.walk.roomAt
  return { scene, project }
}

self.onmessage = async ({ data }) => {
  try {
    const result = await run(data)
    const transfer = new Set()
    function collect(value) {
      if (ArrayBuffer.isView(value)) transfer.add(value.buffer)
      else if (value && typeof value === 'object') for (const v of Object.values(value)) collect(v)
    }
    collect(result)
    self.postMessage({ result }, [...transfer])
  } catch (e) {
    self.postMessage({ error: e.code || 'invalid', message: e.message, fileIndex: e.fileIndex })
  }
}
