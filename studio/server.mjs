import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { randomBytes, createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join, resolve, dirname } from 'node:path'
import { homedir } from 'node:os'
import { once } from 'node:events'
import { Worker } from 'node:worker_threads'
import { execFile } from 'node:child_process'
import { budgets } from '../src/geometry.mjs'
import { localInbox, digest, field, expect } from './inbox.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const secret = () => randomBytes(32).toString('hex')
const files = new Map()
const mime = {
  html: 'text/html; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  json: 'application/json; charset=utf-8',
  bin: 'application/octet-stream'
}
for (const f of ['app.mjs', 'view.mjs', 'words.mjs', 'style.css', 'worker.mjs']) files.set('/' + f, f)
for (const f of [
  'index',
  'export',
  'glb',
  'geometry',
  'layout',
  'project',
  'walk',
  'openings',
  'templates/campus',
  'templates/shapes'
])
  files.set('/src/' + f + '.mjs', '../src/' + f + '.mjs')
files.set('/mark.svg', '../assets/mark.svg')
const three = '../node_modules/three/'
files.set('/vendor/three.module.js', three + 'build/three.module.js')
files.set('/vendor/three.core.js', three + 'build/three.core.js')
files.set('/vendor/OrbitControls.js', three + 'examples/jsm/controls/OrbitControls.js')
files.set('/vendor/RoomEnvironment.js', three + 'examples/jsm/environments/RoomEnvironment.js')

async function body(req, max) {
  const length = Number(req.headers['content-length'])
  expect(Number.isSafeInteger(length) && length > 0 && length <= max, 'size', 413)
  const data = Buffer.allocUnsafeSlow(length)
  let n = 0
  for await (const chunk of req) {
    expect(n + chunk.length <= length, 'size', 413)
    chunk.copy(data, n)
    n += chunk.length
  }
  expect(n === length, 'invalid')
  return data
}
function recheck(data) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./validate.mjs', import.meta.url), {
      workerData: data,
      transferList: [data.buffer],
      execArgv: [],
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: 320 }
    })
    const fail = () => reject(Object.assign(Error(), { status: 422, code: 'processing' }))
    const timer = setTimeout(() => {
      fail()
      void w.terminate()
    }, 30000)
    w.once('error', fail)
    w.once('exit', () => {
      clearTimeout(timer)
      fail()
    })
    w.once('message', (m) => {
      clearTimeout(timer)
      if (m?.error) reject(Object.assign(Error(), { status: 422, code: m.error, issues: m.issues }))
      else resolve({ ...m, bytes: Buffer.from(m.bytes.buffer, m.bytes.byteOffset, m.bytes.length) })
    })
  })
}

// A receiver is installed by the local operator, never by a project file.
// This development server binds to loopback. It never listens on the LAN.
export async function serveStudio({
  port = 0,
  dir = join(homedir(), '.fanmade-world-kit', 'inbox'),
  inbox,
  receiverName = 'Local'
} = {}) {
  const html = readFileSync(join(here, 'index.html'), 'utf8')
  const imports = html.match(/<script type="importmap">([^<]+)<\/script>/)?.[1]
  if (!imports) throw Error('Missing import map')
  const hash = createHash('sha256').update(imports).digest('base64')
  const staticFiles = new Map()
  for (const [path, source] of files) {
    try {
      staticFiles.set(path, readFileSync(join(here, source)))
    } catch (err) {
      if (path.startsWith('/vendor/')) throw Error('Run npm ci in the kit directory first')
      throw err
    }
  }
  const box = inbox ?? localInbox(dir)
  const tickets = new Map(),
    roles = new Map()
  let origin,
    cookie,
    working = false
  const server = createServer({ requestTimeout: 65000, headersTimeout: 12000 }, async (req, res) => {
    const reply = (type, value, status = 200) => {
      const content = type === 'json' ? Buffer.from(JSON.stringify(value)) : value
      res.writeHead(status, { 'Content-Type': mime[type], 'Content-Length': Buffer.byteLength(content) })
      res.end(content)
    }
    const setCookie = (value) =>
      res.setHeader(
        'Set-Cookie',
        cookie + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000'
      )
    try {
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; connect-src 'self'; script-src 'self' 'sha256-" +
          hash +
          "'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
      )
      expect(
        req.headers.host === origin.slice(7) &&
          req.url.startsWith('/') &&
          !req.url.startsWith('//') &&
          req.headers['sec-fetch-site'] !== 'cross-site',
        'forbidden',
        403
      )
      const url = new URL(req.url, origin)
      expect(url.origin === origin, 'forbidden', 403)
      const path = url.pathname
      const token = req.headers.cookie
        ?.split(';')
        .map((v) => v.trim())
        .find((v) => v.startsWith(cookie + '='))
        ?.slice(cookie.length + 1)
      const valid = typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)
      const key = req.headers['x-kit-review']
      if (key)
        expect(
          valid && roles.get(key)?.owner === token && roles.get(key)?.expires > Date.now(),
          'ticket',
          403
        )
      const actor = valid ? { id: digest(key || token), review: !!key } : null
      if (req.method === 'GET') {
        if (path === '/') {
          if (!actor) setCookie(secret())
          return reply('html', html)
        }
        if (staticFiles.has(path)) return reply(path.split('.').pop(), staticFiles.get(path))
        if (path === '/favicon.ico') return res.writeHead(204).end()
        expect(actor, 'actor', 401)
        if (path === '/api/session')
          return reply('json', { review: actor.review, receiver: receiverName })
        if (path === '/api/submissions') return reply('json', await box.list(actor))
        const match = path.match(/^\/api\/submissions\/([1-9][0-9]{0,15})$/)
        if (match) {
          const bytes = await box.read(actor, Number(match[1]))
          res.setHeader(
            'Content-Disposition',
            'attachment; filename="submission-' + match[1] + '.worldkit"'
          )
          return reply('bin', bytes)
        }
      } else if (req.method === 'POST') {
        expect(
          valid &&
            req.headers.origin === origin &&
            req.headers['x-world-kit'] === '1' &&
            req.headers['content-type']?.split(';')[0] === 'application/json',
          'forbidden',
          403
        )
        if (path === '/api/submissions') {
          expect(!actor.review, 'forbidden', 403)
          expect(!working, 'busy', 429)
          working = true
          try {
            const data = await recheck(await body(req, budgets.project + 16384))
            return reply('json', await box.put(actor, data), 201)
          } finally {
            working = false
          }
        }
        let input
        try {
          input = JSON.parse((await body(req, 8192)).toString())
        } catch (err) {
          if (err.status) throw err
          expect(false, 'invalid')
        }
        if (path === '/api/access') {
          expect(tickets.get(input?.ticket) > Date.now(), 'ticket', 403)
          tickets.delete(input.ticket)
          const key = secret()
          for (const [k, v] of roles) if (v.expires < Date.now()) roles.delete(k)
          roles.set(key, { owner: token, expires: Date.now() + 4 * 3600 * 1000 })
          return reply('json', { ok: true, key })
        }
        if (path === '/api/decision') {
          const { action, id } = input ?? {}
          expect(
            Number.isSafeInteger(id) && id > 0 && ['withdraw', 'accept', 'return'].includes(action),
            'invalid'
          )
          expect(actor.review === (action !== 'withdraw'), 'forbidden', 403)
          expect(input.confirm === true, 'confirm')
          const reason = action === 'return' ? field(input.reason, 600) : ''
          return reply('json', await box.decide(actor, { action, id, reason }))
        }
      }
      reply('json', { error: 'missing' }, 404)
    } catch (e) {
      if (res.destroyed || res.headersSent) return
      const status = Number.isInteger(e.status) && e.status >= 400 && e.status < 600 ? e.status : 500
      reply(
        'json',
        { error: e.status ? e.code : 'server', ...(Array.isArray(e.issues) ? { issues: e.issues } : {}) },
        status
      )
    }
  })
  server.listen(port, '127.0.0.1')
  try {
    await once(server, 'listening')
  } catch (e) {
    box.close()
    throw e
  }
  origin = 'http://127.0.0.1:' + server.address().port
  cookie = 'world_kit_' + server.address().port
  return {
    origin,
    invite() {
      for (const [id, until] of tickets) if (until < Date.now()) tickets.delete(id)
      const token = secret()
      tickets.set(token, Date.now() + 300000)
      return origin + '/#review=' + token
    },
    async close() {
      server.closeAllConnections()
      await new Promise((done) => server.close(done))
      box.close()
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const option = (name) => args.find((s) => s.startsWith('--' + name + '='))?.slice(name.length + 3)
  const port = Number(option('port') ?? 4173)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid local port')
  const service = await serveStudio({ port, dir: option('data') && resolve(option('data')) })
  const review = args.includes('--review')
  const url = service.origin + '/'
  console.log('FanMade World Kit   ' + service.origin + '/')
  if (review)
    console.log(
      'Open the following single-use review link in another tab. Keep it private.\n' + service.invite()
    )
  if (args.includes('--open')) {
    const fallback = (err) => {
      if (err) console.error('Open ' + url + ' in a browser.')
    }
    if (process.platform === 'darwin') execFile('/usr/bin/open', [url], fallback)
    else if (process.platform === 'win32') execFile('explorer.exe', [url], fallback)
    else execFile('xdg-open', [url], fallback)
  }
  let closing = false
  for (const signal of ['SIGHUP', 'SIGTERM', 'SIGINT'])
    process.on(signal, async () => {
      if (!closing) {
        closing = true
        await service.close()
      }
    })
}
