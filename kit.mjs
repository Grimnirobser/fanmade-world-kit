#!/usr/bin/env node
import { readFileSync, realpathSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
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
  budgets,
  ingestFiles,
  suggestJoin
} from './src/index.mjs'

const help = [
  'node kit.mjs starter <new-folder>',
  'node kit.mjs import <scene> <new.worldkit> [selected files...] [--scale=1] [--up=Y] [--terrain] [--mode=auto|original|repair|district|exhibit|doorway] [--size=24] [--center=x,z]',
  'node kit.mjs attach <host.worldkit> <guest.worldkit> <new.worldkit> [--bridge] [--source=part/door] [--target=part/door]',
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
      console.log(
        [i.level, i.code, i.part, i.portal, i.value].filter((x) => x !== undefined).join('  ')
      )
  }
  if (!scene.ok) process.exitCode = 1
}
const [task, a, b, ...rest] = process.argv.slice(2)
try {
  if (!task || task === '--help') console.log(help)
  else if (task === 'import' && a && b) {
    const options = {}
    const paths = [a]
    for (const arg of rest) {
      if (arg === '--terrain') options.terrain = true
      else if (!arg.startsWith('--')) paths.push(arg)
      else {
        const [k, v] = arg.slice(2).split('=')
        if (
          ![
            'up',
            'mode',
            'scale',
            'center',
            'size',
            'side',
            'offset',
            'width',
            'height',
            'depth'
          ].includes(k) ||
          !v
        )
          throw Error(help)
        options[k] =
          k === 'center'
            ? v.split(',').map(Number)
            : ['scale', 'size', 'offset', 'width', 'height', 'depth'].includes(k)
              ? Number(v)
              : v
      }
    }
    if (paths.length > 65) throw Error('Choose at most 65 files')
    let limit = budgets.project
    const files = paths.map((p) => {
      const data = read(p, limit)
      limit -= data.length
      return { name: basename(p), data }
    })
    const { project, info } = await ingestFiles(files, options)
    console.log(JSON.stringify(info))
    if (!project) throw Error('Select an explicit region or an exhibit to continue')
    const scene = assemble(project)
    report(scene)
    if (scene.ok) write(b, saveProject(project))
  } else if (task === 'attach' && a && b && rest.length) {
    const [out, ...flags] = rest
    const options = {}
    for (const flag of flags) {
      if (flag === '--bridge') options.mode = 'bridge'
      else if (/^--(source|target)=.+/.test(flag)) options[flag.slice(2, 8)] = flag.slice(9)
      else throw Error(help)
    }
    const { project, reason, choice } = suggestJoin(checkInput(a), checkInput(b), options)
    if (!project) throw Error('No verified connection: ' + reason)
    console.log(JSON.stringify(choice))
    const bytes = saveProject(project)
    const scene = assemble(openProject(bytes))
    report(scene)
    if (scene.ok) write(out, bytes)
  } else if (rest.length || !a) throw Error(help)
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
