// Exercise multi-selection, the actual conversion worker, undo and preview
// cancellation without using private uploads or changing any existing inbox.
import { chromium } from 'playwright-core'
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { assemble, openProject } from '../src/index.mjs'
import { exampleWorks } from '../examples/streets.mjs'
import { serveStudio } from '../studio/server.mjs'

const touch = process.argv.includes('--touch')
const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6)
if (out) mkdirSync(resolve(out))
const dir = mkdtempSync(join(tmpdir(), 'kit-import-'))
const service = await serveStudio({ dir, world: true })
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--disable-background-networking',
    '--enable-gpu',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])
  ]
})
const page = await browser.newPage({
  locale: touch ? 'en-US' : 'zh-CN',
  hasTouch: touch,
  isMobile: touch,
  viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 }
})
const errors = []
page.on('pageerror', (e) => errors.push(e.message.slice(0, 128)))
page.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text().slice(0, 128))
})
page.setDefaultTimeout(25000)
const ready = () =>
  page.waitForFunction(
    () =>
      document.querySelector('#viewport').dataset.ready && !document.body.classList.contains('running')
  )
async function action(key) {
  const el = page.locator('[data-do="' + key + '"]:visible').first()
  if (touch) await el.tap()
  else await el.click()
  await ready()
}
async function select(files) {
  if (touch && !(await page.locator('aside').isVisible())) await action('menu')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), action('import')])
  assert(chooser.isMultiple())
  await chooser.setFiles(files)
  await ready()
}
async function snap(name) {
  await page.waitForTimeout(140)
  if (out) await page.screenshot({ path: join(out, name + '.jpg'), quality: 92 })
}
try {
  await page.goto(service.origin)
  await ready()
  const files = exampleWorks(!touch).map((r) => ({
    name: r.name + '.glb',
    mimeType: 'model/gltf-binary',
    buffer: Buffer.from(r.source)
  }))
  const count = async () => Number(await page.locator('#spaceCount').textContent())
  assert.equal(await count(), 4)
  await select([files[0], { ...files[1], buffer: Buffer.from('broken') }])
  assert.equal(await count(), 4)
  assert.match(await page.locator('#notice').innerText(), /2/)
  await select(files)
  await page.waitForSelector('#incomingView')
  assert.match(await page.locator('#form').innerText(), /22\.4/)
  await snap('01-selection')
  await action('close')
  assert.equal(await count(), 4)
  await select(files)
  assert.equal(await page.locator('[name=placement]').inputValue(), 'suggested')
  await page.click('#confirm')
  await ready()
  assert.equal(await page.getAttribute('#viewport', 'data-valid'), 'true')
  assert((await count()) >= 7)
  await snap('02-joined')
  if (touch) await action('menu')
  await action('undo')
  assert.equal(await count(), 4)
  if (touch) await action('menu')
  await action('redo')
  assert((await count()) >= 7)
  await action('export')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-do=download][data-arg=project]').click()
  ])
  const result = assemble(openProject(readFileSync(await download.path())))
  assert(result.ok && result.parts.length === (await count()))
  assert.equal(result.parts.at(-1).model.look, 'night')
  assert.deepEqual(errors, [])
  console.log(
    'PASS rollback, batch preview, placement, undo, redo, reopen',
    result.parts.length,
    result.walk.length
  )
} finally {
  await browser.close()
  await service.close()
  rmSync(dir, { recursive: true, force: true })
}
