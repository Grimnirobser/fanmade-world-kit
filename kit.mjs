#!/usr/bin/env node
import { readFileSync, realpathSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import {
  templates,
  templateGLB,
  saveProject,
  openProject,
  sampleProject,
  space,
  createProject,
  assemble,
  summary,
  exportGLB,
  budgets
} from './src/index.mjs'

const help = [
  'node kit.mjs starter <new-folder>',
  'node kit.mjs create <walk|building|hall|passage|class> <new.glb>',
  'node kit.mjs check <space.glb|project.worldkit> [--json]',
  'node kit.mjs join <layout.json> <new.worldkit>',
  'node kit.mjs export <project.worldkit> <new.glb>'
].join('\n')
function read(file, limit) {
  const stat = statSync(file)
  if (!stat.isFile() || stat.size > limit) throw Error('Invalid file or size exceeds the budget')
  return readFileSync(file)
}
const write = (path, data) => writeFileSync(path, data, { flag: 'wx', mode: 0o600 })
function starter(dir) {
  const p = sampleProject()
  mkdirSync(dir, { mode: 0o700 })
  const parts = p.parts.map(({ id, name }) => {
    const file = id + '.glb'
    write(resolve(dir, file), templateGLB(id))
    return { id, name, file }
  })
  write(resolve(dir, 'building.glb'), templateGLB('building'))
  const layout = { format: 'world-layout/1', title: p.title, parts, links: p.links }
  write(resolve(dir, 'layout.json'), JSON.stringify(layout, null, 2) + '\n')
  write(resolve(dir, 'campus.worldkit'), saveProject(p))
}
function loadPlan(path) {
  const dir = dirname(realpathSync(path))
  const plan = JSON.parse(read(path, 512 * 1024).toString())
  if (
    plan?.format !== 'world-layout/1' ||
    !Array.isArray(plan.parts) ||
    plan.parts.length > budgets.parts
  )
    throw Error('Invalid layout')
  const parts = plan.parts.map(({ id, name, file }) => {
    if (typeof file !== 'string' || !/^[-a-z0-9_ .]+\.glb$/i.test(file))
      throw Error('Use a GLB filename from the layout folder')
    const source = realpathSync(resolve(dir, file))
    if (dirname(source) !== dir) throw Error('GLB outside the layout folder')
    return space(id, name, read(source, budgets.file))
  })
  return { format: 'world-kit/1', title: plan.title, parts, links: plan.links }
}
function checkInput(file) {
  if (/\.glb$/i.test(file))
    return createProject('Model', space('room', 'Model', read(file, budgets.file)))
  if (/\.worldkit$/i.test(file)) return openProject(read(file, budgets.project))
  if (/\.json$/i.test(file)) return loadPlan(file)
  throw Error('Expected a GLB, layout JSON or .worldkit file')
}
function report(scene, json = false) {
  if (json) console.log(JSON.stringify(summary(scene), null, 2))
  else {
    console.log(
      [
        scene.ok ? 'PASS' : 'FAIL',
        scene.parts.length + ' spaces',
        scene.seams.length + ' links',
        scene.walk.length.toFixed(2) + ' m walk',
        scene.stats.triangles + ' triangles'
      ].join('  ')
    )
    for (const i of scene.issues)
      console.log([i.level, i.code, i.part, i.portal, i.value].filter((x) => x !== undefined).join('  '))
  }
  if (!scene.ok) process.exitCode = 1
}
const [task, a, b, ...rest] = process.argv.slice(2)
try {
  if (!task || task === '--help') console.log(help)
  else if (rest.length || !a) throw Error(help)
  else if (task === 'starter' && !b) starter(a)
  else if (task === 'create' && Object.hasOwn(templates, a) && b) write(b, templateGLB(a))
  else if (task === 'check' && (!b || b === '--json')) report(assemble(checkInput(a)), !!b)
  else if (task === 'join' && b) {
    const p = loadPlan(a),
      scene = assemble(p)
    report(scene)
    if (scene.ok) write(b, saveProject(p))
  } else if (task === 'export' && b) {
    const scene = assemble(openProject(read(a, budgets.project)))
    report(scene)
    if (scene.ok) write(b, exportGLB(scene))
  } else throw Error(help)
} catch (e) {
  console.error('ERROR  ' + (e.code ?? e.message))
  process.exitCode = 2
}
