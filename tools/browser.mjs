// Acceptance against either a standalone server or an installed receiver.
// Call only with a disposable, empty inbox. No traffic leaves the loopback.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { serveStudio } from '../studio/server.mjs'
import { openProject, decodeModel, assemble } from '../src/index.mjs'

export async function checkStudio(
  service,
  { output, mobile = false, receiver = 'Local', kitReviewer } = {}
) {
  if (output) mkdirSync(output)
  const browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--disable-background-networking',
      '--enable-gpu',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])
    ]
  })
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 920 },
    locale: mobile ? 'en-US' : 'zh-CN',
    isMobile: mobile,
    hasTouch: mobile,
    acceptDownloads: true
  })
  const errors = [],
    events = []
  const record = (label, payload) => {
    events.push({ label, ...payload })
    console.log(label, JSON.stringify(payload))
  }
  ctx.on('page', (p) => {
    p.on('pageerror', (e) => errors.push(e.message.slice(0, 110)))
    p.on('response', (r) => {
      if (r.status() >= 400) errors.push([r.status(), new URL(r.url()).pathname])
    })
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 140))
    })
    p.setDefaultTimeout(35000)
  })
  const button = (p, action) => p.locator('button[data-do="' + action + '"]:visible').first()
  const click = (p, action) => (mobile ? button(p, action).tap() : button(p, action).click())
  const snap = async (p, file) => {
    if (!output) return
    await p.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    )
    await p.screenshot({ path: join(output, file + '.jpg'), quality: 92 })
  }
  async function ready(p) {
    await p.waitForSelector('#viewport[data-ready=true]')
    await p.waitForFunction(() => !document.body.classList.contains('running'))
    const d = await p.evaluate(() => [
      document.documentElement.scrollWidth - innerWidth,
      document.querySelector('header').scrollWidth - innerWidth,
      document.querySelector('aside').scrollWidth - document.querySelector('aside').clientWidth
    ])
    assert(
      d.every((v) => v <= 1),
      JSON.stringify(d)
    )
  }
  async function getFile(p, key) {
    await click(p, 'export')
    const [file] = await Promise.all([
      p.waitForEvent('download'),
      p.locator('[data-do=download][data-arg=' + key + ']').click()
    ])
    return readFileSync(await file.path())
  }
  async function walk(p, reverse, tag) {
    await p.bringToFront()
    const expected = ['walk', 'hall', 'passage', 'class']
    if (reverse) expected.reverse()
    await click(p, reverse ? 'reverse' : 'auto')
    await p.waitForFunction(() => document.querySelector('#travel').dataset.state === 'walking')
    await p.waitForFunction(
      (key) => document.querySelector('#travel').dataset.visits?.split(',').at(-1) === key,
      expected[1],
      { timeout: 65000 }
    )
    await click(p, 'pause')
    const state = await p.locator('#travel').getAttribute('data-position')
    await snap(p, tag + '-door')
    assert.equal(await p.locator('#travel').getAttribute('data-position'), state)
    await click(p, 'pause')
    await p.waitForFunction(
      () => ['passed', 'blocked'].includes(document.querySelector('#travel').dataset.state),
      null,
      { timeout: 125000 }
    )
    const result = await p.locator('#travel').evaluate((el) => ({ ...el.dataset }))
    record(tag, result)
    assert.equal(result.state, 'passed')
    assert.deepEqual(result.visits.split(','), expected)
    assert.equal(+result.position.split(',')[1], 1.62)
    await snap(p, tag + '-end')
    await click(p, 'exit')
  }
  try {
    const p = await ctx.newPage()
    await p.goto(service.origin + '/?lang=' + (mobile ? 'en' : 'zh'))
    await ready(p)
    assert.equal(await p.locator('#spaceCount').innerText(), '4')
    await snap(p, '01-open')
    await click(p, 'plan')
    await snap(p, '02-plan')
    await click(p, 'access')
    await snap(p, '03-grid')
    await click(p, 'orbit')
    await click(p, 'lang')
    assert.equal(await p.locator('html').getAttribute('lang'), mobile ? 'zh-CN' : 'en')
    await click(p, 'lang')
    if (mobile) {
      await click(p, 'menu')
      await snap(p, '04-menu')
      await click(p, 'menu')
    }
    const first = await getFile(p, 'project')
    const merged = await getFile(p, 'glb')
    const report = JSON.parse(await getFile(p, 'report'))
    assert.equal(decodeModel(merged).stats.triangles, report.stats.triangles)
    assert(assemble(openProject(first)).ok)
    record('exports', {
      project: first.length,
      glb: merged.length,
      metres: report.walk.length,
      links: report.seams.length
    })
    await walk(p, false, '05-route')
    await click(p, 'submit')
    await p.waitForSelector('#form input[name=credit]')
    assert(
      (await p.locator('#form').innerText()).includes(
        receiver === 'Local' ? (mobile ? 'Local inbox' : '本机审核箱') : receiver
      )
    )
    await p.fill('[name=credit]', 'Test contributor')
    await p.fill('[name=note]', 'Fictional classroom example. No real location.')
    await p.click('#confirm')
    assert(await p.locator('#modal').isVisible())
    await p.check('[name=rights]')
    const [delivery] = await Promise.all([
      p.waitForResponse((r) => r.url().endsWith('/api/submissions') && r.request().method() === 'POST'),
      p.click('#confirm')
    ])
    const receipt = await delivery.json()
    assert.equal(receipt.state, 'pending', JSON.stringify(receipt))
    assert.equal(receipt.size, first.length)
    await p.waitForSelector('#form [data-do=withdraw]')
    await snap(p, '06-receipt')
    await click(p, 'close')
    const guest = await browser.newContext()
    await guest.request.get(service.origin)
    const list = await guest.request.get(service.origin + '/api/submissions')
    assert.deepEqual(await list.json(), [])
    assert.equal(
      (await guest.request.get(service.origin + '/api/submissions/' + receipt.id)).status(),
      404
    )
    await guest.close()
    const reviewer = await ctx.newPage()
    await reviewer.goto(kitReviewer ?? service.invite())
    await ready(reviewer)
    await reviewer.waitForSelector('[data-do=receipt]')
    await snap(reviewer, '07-inbox')
    await click(reviewer, 'receipt')
    assert.equal(await reviewer.locator('[data-do=accept]').count(), 0)
    await click(reviewer, 'loadReceipt')
    await reviewer.waitForSelector('dialog', { state: 'hidden' })
    await ready(reviewer)
    await walk(reviewer, true, '08-review')
    await click(reviewer, 'submit')
    await click(reviewer, 'accept')
    await reviewer.check('[name=verified]')
    await reviewer.click('#confirm')
    await reviewer.waitForFunction(() =>
      document.querySelector('#form .good')?.textContent.match(/Accepted|审核通过/)
    )
    await snap(reviewer, '09-accepted')
    assert.equal((await (await ctx.request.get(service.origin + '/api/session')).json()).review, false)
    await p.bringToFront()
    if (mobile) await click(p, 'menu')
    await click(p, 'inbox')
    await click(p, 'receipt')
    await p.waitForFunction(() =>
      document.querySelector('#form .good')?.textContent.match(/Accepted|审核通过/)
    )
    await click(p, 'withdraw')
    await p.check('[name=verified]')
    await p.click('#confirm')
    await p.waitForFunction(() =>
      document.querySelector('#form .good')?.textContent.match(/Withdrawn|已撤回/)
    )
    assert.equal((await ctx.request.get(service.origin + '/api/submissions/' + receipt.id)).status(), 410)
    await snap(p, '10-withdrawn')
    record('review', {
      receiver,
      pending: true,
      accepted: true,
      withdrawn: true,
      authorRetained: true,
      guestIsolated: true
    })
    assert.deepEqual(errors, [])
  } catch (error) {
    if (output) for (const [i, p] of ctx.pages().entries()) await snap(p, 'failure-' + i).catch(() => {})
    console.error('Browser errors', errors)
    throw error
  } finally {
    if (output)
      writeFileSync(join(output, 'results.json'), JSON.stringify({ events, errors, mobile }, null, 2))
    await browser.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-acceptance-')),
    app = await serveStudio({ dir })
  const out = process.argv.find((q) => q.startsWith('--out='))?.slice(6)
  try {
    await checkStudio(app, { mobile: process.argv.includes('--touch'), output: out && resolve(out) })
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}
