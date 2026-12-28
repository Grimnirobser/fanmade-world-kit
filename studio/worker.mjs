import {
  sampleProject,
  openProject,
  saveProject,
  assemble,
  space,
  templateGLB,
  encodeModel,
  exportGLB
} from '../src/index.mjs'

function run({ action, project, data, id, name, kind, size, opening, zh }) {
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
  delete scene.walk.canTravel
  delete scene.walk.roomAt
  return { scene, project }
}

self.onmessage = ({ data }) => {
  try {
    const result = run(data)
    const transfer = new Set()
    function collect(value) {
      if (ArrayBuffer.isView(value)) transfer.add(value.buffer)
      else if (value && typeof value === 'object') for (const v of Object.values(value)) collect(v)
    }
    collect(result)
    self.postMessage({ result }, [...transfer])
  } catch (e) {
    self.postMessage({ error: e.code || 'invalid', message: e.message })
  }
}
