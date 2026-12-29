// Generate source models, editable guests and the checked shared layout.
// This example only operates on the two built-in fictional streets.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { exampleWorks } from './streets.mjs'
import { assemble, sampleProject, saveProject, openProject, suggestJoin } from '../src/index.mjs'

export function buildStreets(zh = false) {
  const works = exampleWorks(zh)
  let project = sampleProject(zh)
  project.parts = project.parts.slice(0, 2)
  project.links = project.links.slice(0, 1)
  project.title = zh ? '相遇街区' : 'Two streets'
  for (const work of works) {
    const fit = suggestJoin(project, work.project, {
      source: 'hall/' + work.slot,
      target: work.entry,
      zh
    })
    if (!fit.project) throw Error(fit.reason)
    project = fit.project
  }
  const joined = saveProject(project)
  const scene = assemble(openProject(joined))
  if (!scene.ok) throw Error('The shared layout did not pass')
  return { works, joined, scene }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw Error('Pass a new directory path')
  const folder = resolve(process.argv[2])
  const { works, joined, scene } = buildStreets(process.argv.includes('--zh'))
  mkdirSync(folder, { mode: 0o700 })
  const save = (name, data) => writeFileSync(join(folder, name), data, { flag: 'wx', mode: 0o600 })
  for (const { name, source, project } of works) {
    save(name + '.glb', source)
    save(name + '.worldkit', saveProject(project))
  }
  save('together.worldkit', joined)
  console.log(scene.parts.length + ' spaces, ' + scene.walk.length.toFixed(2) + ' m')
}
