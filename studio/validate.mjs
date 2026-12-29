// Recompute from supplied GLB bytes, never a client's "passed" flag.
import { parentPort, workerData } from 'node:worker_threads'
import { openProject, saveProject, assemble } from '../src/index.mjs'
import { field, expect } from './inbox.mjs'
import { buildDistrict } from './district.mjs'

function validate() {
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(workerData))
  expect(doc?.consent === true, 'consent')
  const credit = field(doc.credit, 48),
    note = field(doc.note, 600)
  const project = openProject(new TextEncoder().encode(JSON.stringify(doc.project)))
  const title = field(project.title, 80)
  const scene = assemble(project)
  const errors = scene.issues.filter((x) => x.level === 'error')
  if (!scene.ok) parentPort.postMessage({ error: 'geometry', issues: errors.slice(0, 16) })
  else {
    const bytes = saveProject(project)
    parentPort.postMessage(
      { title, credit, note, consent: true, ...(doc.share === true ? { share: true } : {}), bytes },
      [bytes.buffer]
    )
  }
}
try {
  if (workerData?.host) {
    const result = buildDistrict(workerData)
    parentPort.postMessage(result, [result.bytes.buffer])
  } else validate()
} catch (error) {
  if (workerData?.host)
    parentPort.postMessage({
      error: [
        'missing',
        'budget',
        'project',
        'extent',
        'scale',
        'geometry',
        'overlap',
        'seam',
        'blocked'
      ].includes(error.code)
        ? error.code
        : 'geometry'
    })
  else parentPort.postMessage({ error: error.code === 'consent' ? 'consent' : 'invalid' })
}
