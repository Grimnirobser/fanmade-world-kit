// Exercise authoring through actual UI controls, with a fresh directory.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { serveStudio } from '../studio/server.mjs'
import { decodeModel, encodeModel, openProject, assemble, templateGLB } from '../src/index.mjs'
import { shapes } from '../src/templates/shapes.mjs'

const mobile = process.argv.includes('--touch'),
  dir = mkdtempSync(join(tmpdir(), 'kit-editor-'))
const arg = (k) => process.argv.find((s) => s.startsWith('--' + k + '='))?.slice(k.length + 3)
const output = arg('out') && resolve(arg('out'))
if (output) mkdirSync(output)
const service = await serveStudio({ dir })
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--enable-gpu',
    '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])
  ]
})
const errors = [],
  log = []
const page = await browser.newPage({
  locale: mobile ? 'zh-CN' : 'en-US',
  isMobile: mobile,
  hasTouch: mobile,
  viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 920 },
  acceptDownloads: true
})
page.setDefaultTimeout(10000)
page.on('pageerror', (e) => errors.push(e.message.slice(0, 170)))
page.on('response', (r) => {
  if (r.status() >= 400) errors.push([r.status(), new URL(r.url()).pathname])
})
const pick = (id, extra = '') => page.locator('[data-do="' + id + '"]' + extra + ':visible').first()
const click = async (id, extra = '') => (mobile ? pick(id, extra).tap() : pick(id, extra).click())
const button = (id, value) => click(id, '[data-arg="' + value + '"]')
const snap = async (name) => {
  if (output) {
    await page.waitForTimeout(180)
    await page.screenshot({ path: join(output, name + '.jpg'), quality: 92 })
  }
}
const report = (label, value) => {
  console.log(label, JSON.stringify(value))
  log.push({ label, value })
}
const ready = async () => {
  await page.waitForFunction(
    () =>
      document.getElementById('viewport').dataset.ready === 'true' &&
      !document.body.classList.contains('running')
  )
  const error = page.locator('#error:visible')
  if (await error.count()) assert.equal(await error.innerText(), '')
}
async function rail() {
  if (mobile && !(await page.locator('aside').isVisible())) await click('menu')
  await click('spaces')
}
async function confirm() {
  await page.click('#confirm')
  await ready()
}
const count = async (n) => assert.equal(+(await page.locator('#spaceCount').textContent()), n)
const valid = async (value) =>
  assert.equal(await page.getAttribute('#viewport', 'data-valid'), String(value))
const download = async (action) => {
  const [f] = await Promise.all([page.waitForEvent('download'), action()])
  await ready()
  return readFileSync(await f.path())
}
async function choose(action, name, contents) {
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), click(action)])
  await picker.setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(contents) })
  await ready()
}
try {
  await page.goto(service.origin)
  await ready()
  for (const width of mobile
    ? [320, 360, 390]
    : [1440, 1024, 901, 871, 870, 680, 480, 390, 320, 1440]) {
    await page.setViewportSize({ width, height: mobile ? 844 : 920 })
    const extents = await page.evaluate(() => [
      document.querySelector('header').scrollWidth - innerWidth,
      document.querySelector('#viewport').scrollWidth - document.querySelector('#viewport').clientWidth,
      document.querySelector('.transport').getBoundingClientRect().right - innerWidth
    ])
    assert(extents[0] <= 1 && extents[2] <= 1, JSON.stringify({ width, extents }))
  }
  await snap('01-overview')
  await click('export')
  const before = await download(() => button('download', 'project'))
  await rail()
  await click('templates')
  await snap('02-templates')
  await button('template', 'passage')
  await page.fill('[name=width]', '7')
  await confirm()
  await snap('03-pair')
  await confirm()
  await count(5)
  await valid(true)
  await snap('04-extended')
  await rail()
  await click('undo')
  await ready()
  await count(4)
  await rail()
  await click('redo')
  await ready()
  await count(5)
  await rail()
  await click('undo')
  await ready()
  await count(4)
  report('template, pairing, undo, redo', true)
  await rail()
  await button('seam', '0')
  await click('unlink')
  await ready()
  await valid(false)
  assert(await page.isDisabled('#auto'))
  await snap('05-island')
  await rail()
  await click('connect')
  await page.selectOption('[name=from]', { index: 1 })
  await page.selectOption('[name=to]', { index: 2 })
  await confirm()
  await valid(true)
  report('disconnect and rejoin', true)
  await rail()
  await button('inspect', 'class')
  const model = await download(() => click('roomGLB'))
  assert.equal(decodeModel(model).markers[0].id, 'north')
  await button('editMarker', 'north')
  await page.fill('[name=width]', '0.8')
  await confirm()
  await valid(false)
  await snap('06-mismatch')
  await rail()
  await click('undo')
  await ready()
  await valid(true)
  await rail()
  await button('inspect', 'class')
  const replacement = arg('replacement')
    ? readFileSync(resolve(arg('replacement')))
    : templateGLB('class')
  await choose('replace', 'room.glb', replacement)
  await valid(true)
  await rail()
  await button('inspect', 'hall')
  const json = JSON.parse(await download(() => click('writeMarkers')))
  assert.equal(json.openings.length, 3)
  await click('close')
  report('GLB export, marker mismatch, replacement and table export', true)
  const q = decodeModel(readFileSync(new URL('../examples/studio.glb', import.meta.url)))
  const unmarked = encodeModel({ ...q, markers: [] })
  await rail()
  await choose('import', 'Workshop.glb', unmarked)
  // Keep the manual repair path covered even when an opening was detected.
  if (await page.locator('[data-do=rawImport]').count()) {
    await click('rawImport')
    await ready()
  }
  await page.selectOption('[name=placement]', 'only')
  await confirm()
  if (await page.locator('#confirm').isVisible()) await confirm()
  await count(1)
  await valid(false)
  await rail()
  await click('inspect')
  await choose(
    'readMarkers',
    'example.json',
    readFileSync(new URL('../examples/studio.json', import.meta.url))
  )
  await confirm()
  await valid(true)
  report('unmarked model repaired with a table', true)
  await rail()
  await click('inspect')
  await click('pick')
  const canvas = await page.locator('#scene').boundingBox()
  const x = canvas.x + canvas.width * 0.5,
    y = canvas.y + canvas.height * 0.5
  if (mobile) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  await page.waitForSelector('[name=yaw]')
  await snap('07-edit')
  await page.fill('[name=id]', 'extra')
  await page.fill('[name=x]', '1')
  await page.fill('[name=z]', '0')
  await confirm()
  await valid(false)
  await rail()
  await click('undo')
  await ready()
  await valid(true)
  report('manual marker picking, validation and undo', true)
  const shape = shapes()
  shape.box(0x888888, -2, 1, 2.99, 1.2, 2, 0.04)
  q.meshes.push(...shape.finish([]).meshes)
  await rail()
  await click('inspect')
  await choose('replace', 'blocked.glb', encodeModel(q))
  await valid(false)
  assert(await page.isDisabled('#auto'))
  assert((await page.locator('#rail').innerText()).match(/网格挡住|blocks this doorway/))
  await snap('08-blocked')
  await rail()
  await click('undo')
  await ready()
  await valid(true)
  await click('open')
  await choose('projectFile', 'campus.worldkit', before)
  if (await page.isVisible('#confirm')) await confirm()
  await count(4)
  await valid(true)
  await click('export')
  const after = await download(() => button('download', 'project'))
  assert.equal(Buffer.compare(before, after), 0)
  assert(assemble(openProject(after)).ok)
  report('blocked doorway refused, editable project restored', true)
  await click('free')
  const pos = () => page.locator('#travel').getAttribute('data-position')
  await page.waitForFunction(() => !!document.getElementById('travel').dataset.position)
  const at = await pos()
  if (mobile) {
    const box = await page.locator('#stick').boundingBox()
    const client = await page.context().newCDPSession(page)
    const point = { x: box.x + box.width / 2, y: box.y + 8 }
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await page.waitForTimeout(650)
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } else {
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(650)
    await page.keyboard.up('KeyW')
  }
  const end = await pos()
  assert.notEqual(at, end)
  report('manual motion', { at, end })
  await click('exit')
  assert.deepEqual(errors, [])
} catch (error) {
  console.error(
    'Current interface',
    await page
      .locator('#form')
      .innerText()
      .catch(() => ''),
    errors
  )
  await snap('failure')
  throw error
} finally {
  if (output)
    writeFileSync(join(output, 'results.json'), JSON.stringify({ log, errors, mobile }, null, 2))
  await browser.close()
  await service.close()
  rmSync(dir, { recursive: true, force: true })
}
