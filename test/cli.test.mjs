import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeModel, encodeModel, openProject } from '../src/index.mjs'
import { shapes } from '../src/templates/shapes.mjs'

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'worldkit-cli-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  return dir
}
const script = (name) => fileURLToPath(new URL('../' + name, import.meta.url))
const command = (args, expected = 0) => {
  const run = spawnSync(process.execPath, args, { encoding: 'utf8' })
  assert.equal(run.status, expected, run.stderr + ' ' + run.stdout)
  return run.stdout
}

test('CLI starter, file-based assembly, report, export and no-overwrite', (t) => {
  const folder = temporary(t),
    kit = script('kit.mjs'),
    start = join(folder, 'starter')
  command([kit, 'starter', start])
  command([kit, 'starter', start], 2)
  const sceneFile = join(folder, 'my.worldkit'),
    flat = join(folder, 'my.glb')
  const plan = join(start, 'layout.json')
  command([kit, 'join', plan, sceneFile])
  assert.equal(Buffer.compare(readFileSync(join(start, 'campus.worldkit')), readFileSync(sceneFile)), 0)
  const scene = openProject(readFileSync(sceneFile))
  assert.equal(scene.parts.length, 4)
  const report = JSON.parse(command([kit, 'check', sceneFile, '--json']))
  assert(report.ok && report.walk.length > 25 && report.seams.length === 3)
  command([kit, 'export', sceneFile, flat])
  assert.equal(decodeModel(readFileSync(flat)).stats.triangles, report.stats.triangles)
  command([kit, 'export', sceneFile, flat], 2)
  const data = JSON.parse(readFileSync(plan))
  data.parts[0].file = '../my.glb'
  writeFileSync(plan, JSON.stringify(data))
  command([kit, 'check', plan], 2)
})

test('check.mjs rejects a real wall in a GLB even if both markers match the table', (t) => {
  const folder = temporary(t),
    file = join(folder, 'blocked.glb')
  const room = decodeModel(readFileSync(script('examples/studio.glb')))
  const geo = shapes()
  geo.box(0x707070, -2, 1, 2.99, 1.21, 2, 0.04)
  room.meshes.push(...geo.finish([]).meshes)
  writeFileSync(file, encodeModel(room))
  const args = [script('check.mjs'), script('examples/studio.json'), file]
  assert.match(command(args, 1), /blocked.*west/)
  writeFileSync(file, encodeModel({ ...room, meshes: [] }))
  command(args, 2)
})
