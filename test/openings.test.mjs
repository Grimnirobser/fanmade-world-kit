import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { checkOpenings } from '../src/openings.mjs'
import { readMarkers } from '../src/glb.mjs'
import { buildStudio } from '../examples/build-studio.mjs'

const root = new URL('../', import.meta.url)
const fixture = name => readFileSync(new URL('examples/' + name, root))
const table = name => JSON.parse(fixture(name + '.json'))
const reference = table('studio')
const check = other => checkOpenings(reference, other)
const withMarkers = data => ({ ...reference, openings: readMarkers(data) })

test('a common translation, yaw and different node order preserve both doors', () => {
  const rotated = table('rotated')
  rotated.openings.reverse()
  assert(check(rotated).ok)
  assert.equal(check(rotated).issues.length, 0)
})

test('the east opening is 200 mm off, even when the west opening matches', () => {
  const result = check(table('drift'))
  assert(!result.ok)
  assert.deepEqual(result.issues[0].ids, ['west', 'east'])
  assert.equal(result.issues[0].measure, 'horizontal')
  assert(Math.abs(result.horizontal - 0.2) < 1e-8)
})

test('distances are inclusive at the limit and checked independently', () => {
  for (const [key, limit] of [['x', 0.02], ['y', 0.01], ['width', 0.01], ['height', 0.01]]) {
    for (const extra of [0, 0.00001]) {
      const d = table('studio'), entry = d.openings[0]
      if (key === 'x' || key === 'y') entry.frame[key === 'x' ? 0 : 1] += limit + extra
      else entry[key] += limit + extra
      assert.equal(check(d).ok, extra === 0)
    }
  }
})

test('relative yaw wraps at a full turn and is checked from both ends', () => {
  const d = table('studio')
  d.openings[0].frame[3] -= 2 * Math.PI
  assert(check(d).ok)
  d.openings[0].frame[3] += 0.04
  assert.deepEqual(check(d).issues.map(e => e.measure), ['horizontal', 'yaw'])
})

test('one doorway constrains dimensions, not orientation or place of origin', () => {
  const a = table('studio'), b = table('rotated')
  a.openings.pop()
  b.openings.pop()
  assert(checkOpenings(a, b).ok)
  b.openings[0].height -= 0.03
  assert(!checkOpenings(a, b).ok)
})

test('ambiguous or incompatible tables are rejected', () => {
  for (const change of [
    d => d.revision = 'other', d => d.place = 'unrelated', d => d.openings.pop(),
    d => d.openings[0].id = 'east', d => d.openings[0].id = 'other',
    d => d.openings[1].width = null, d => d.openings[1].frame[0] = Infinity,
    d => d.openings[0].frame = [1, 1, 1], d => d.openings[0].height = -1
  ]) {
    const doc = table('studio')
    change(doc)
    assert.throws(() => check(doc))
  }
})

test('the committed GLB is reproducible and matches the published measurements', () => {
  const bytes = fixture('studio.glb')
  assert.deepEqual(bytes, buildStudio())
  assert(check(withMarkers(bytes)).ok)
})

// Construct a JSON-only GLB to exercise the marker reader without geometry.
function glb(edit) {
  const bytes = fixture('studio.glb')
  const doc = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)))
  edit(doc)
  const body = Buffer.from(JSON.stringify(doc)), n = Math.ceil(body.length / 4) * 4
  const out = Buffer.alloc(20 + n, 32)
  bytes.copy(out, 0, 0, 20)
  out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(n, 12)
  body.copy(out, 20)
  return out
}

test('a rotated and translated parent matrix is applied to every marker', () => {
  const bytes = glb(doc => {
    const parent = { children: doc.scenes[0].nodes, matrix: [0,0,-1,0, 0,1,0,0, 1,0,0,0, 5,1,3,1] }
    doc.scenes[0].nodes = [doc.nodes.push(parent) - 1]
  })
  const input = withMarkers(bytes)
  assert.deepEqual(input.openings[0].frame.slice(0, 3), [8,1,5])
  assert(check(input).ok)
})

test('truncated files, missing dimensions, scaled portals and cycles fail', () => {
  assert.throws(() => readMarkers(fixture('studio.glb').subarray(0, 48)))
  for (const change of [
    doc => doc.nodes[0].children = [0],
    doc => doc.nodes.find(n => n.name === 'PORTAL_west').scale = [1, 2, 1],
    doc => delete doc.nodes.find(n => n.name === 'PORTAL_east').extras
  ]) assert.throws(() => check(withMarkers(glb(change))))
})

test('the CLI and both READMEs agree on the examples and return codes', () => {
  const docs = ['README.md', 'README.zh-CN.md'].map(file => readFileSync(new URL(file, root), 'utf8'))
  for (const [file, status] of [['rotated.json', 0], ['drift.json', 1], ['studio.glb', 0], ['absent.json', 2]]) {
    const result = spawnSync(process.execPath, ['check.mjs', 'examples/studio.json', 'examples/' + file],
      { cwd: root, encoding: 'utf8' })
    assert.equal(result.status, status, result.stderr)
    if (status !== 2) for (const doc of docs) {
      assert(result.stdout.trim())
      assert(doc.includes(result.stdout.trim()))
    }
  }
  for (const doc of docs) {
    const match = doc.match(/\x60{3}json\n([\s\S]+?)\n\x60{3}/)
    assert.deepEqual(JSON.parse(match[1]), reference)
    assert(doc.includes('href="./README.md"') && doc.includes('href="./README.zh-CN.md"'))
  }
})

const guides = ['README.md', 'README.zh-CN.md'].map(file => readFileSync(new URL(file, root), 'utf8'))

test('both language controls are text links even if image hosting fails', () => {
  for (const [i, guide] of guides.entries()) {
    const nav = guide.split('</p>')[0]
    const controls = [...nav.matchAll(/<a href="([^"]+)"[^>]*><kbd>([^<]*)<\/kbd><\/a>/g)]
    assert.deepEqual(controls.map(m => m[1]), ['./README.md', './README.zh-CN.md'])
    const labels = controls.map(m => m[2].replaceAll('&emsp;', '').trim())
    assert.deepEqual(labels, i === 0 ? ['✓ English', '简体中文'] : ['English', '✓ 简体中文'])
  }
})

test('the two measurements remain visible offline and illustrations stay available as links', () => {
  for (const [i, guide] of guides.entries()) {
    const lang = i === 0 ? 'en' : 'zh'
    assert.doesNotMatch(guide, /<(?:img|picture|source)\b|!\[/i)
    const comparison = guide.split('## ')[0]
    assert.match(comparison, /4\.00 m[\s\S]*4\.20 m[\s\S]*20 cm/)
    for (const prefix of ['doorways-', 'doorways-compact-']) {
      assert(comparison.includes('href="./assets/' + prefix + lang + '.svg"'))
    }
    for (const [, file] of guide.matchAll(/href="(\.\/[^"]+)"/g)) {
      assert(readFileSync(new URL(file, root)).length, file)
    }
  }
})
