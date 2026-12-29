import {
  layout,
  summary,
  withMarkers,
  addSpace,
  removeSpace,
  createProject,
  available,
  candidates,
  templates,
  localPoint,
  checkOpenings
} from '../src/index.mjs'
import { hydrateScene } from '../src/walk.mjs'
import { createView, previewScene } from './view.mjs'
import { formats, mediaKind, prepareMedia } from './media.mjs'
import { say, t, zh, explain, changeLanguage } from './words.mjs'

const $ = (id) => document.getElementById(id)
const esc = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const icon = (k) => '<svg aria-hidden="true"><use href="#i-' + k + '"/></svg>'
const num = (n) => n.toLocaleString(zh ? 'zh-CN' : 'en-US', { maximumFractionDigits: 1 })
const metres = (n) => num(n) + ' m'
const btn = (action, label, cls = '', arg = '', glyph = '', disabled = false) =>
  '<button type="button" data-do="' +
  action +
  '" data-arg="' +
  esc(arg) +
  '" class="' +
  cls +
  '"' +
  (disabled ? ' disabled' : '') +
  '>' +
  (glyph ? icon(glyph) : '') +
  esc(label) +
  '</button>'
const line = (key, value, cls = '') =>
  '<div class="line"><span>' + esc(key) + '</span><b class="' + cls + '">' + esc(value) + '</b></div>'
const rule = '<hr class="divider">'
const input = (label, key, value, extra = '') =>
  '<label>' + esc(label) + '<input name="' + key + '" value="' + esc(value) + '" ' + extra + '></label>'
const option = (id, name, sel = false) =>
  '<option value="' + esc(id) + '"' + (sel ? ' selected' : '') + '>' + esc(name) + '</option>'
const select = (label, key, options) =>
  '<label>' + esc(label) + '<select required name="' + key + '">' + options + '</select></label>'
let view,
  project,
  scene,
  selected,
  tab = 'spaces',
  pending = false,
  timer,
  dialogAction,
  pickMode,
  readFile,
  activeReview
let reviewKey = null,
  session = { review: false, receiver: 'Local' },
  isSample = false
const undo = [],
  redo = []
function find(id) {
  return project.parts.find((q) => q.id === id)
}
function name(id) {
  return find(id)?.name ?? id
}
function show(text = '', error = false) {
  clearTimeout(timer)
  $('notice').textContent = text
  $('notice').hidden = !text
  $('notice').classList.toggle('error', error)
  if (text)
    timer = setTimeout(
      () => {
        $('notice').hidden = true
      },
      error ? 6500 : 3200
    )
}
function fail(e) {
  const msg = typeof e === 'string' ? e : explain(e)
  if ($('modal').open && $('error')) $('error').textContent = msg
  else show(msg, true)
}
function work(data) {
  return new Promise((done, reject) => {
    const w = new Worker('/worker.mjs', { type: 'module' })
    const timer = setTimeout(() => {
      w.terminate()
      reject({ code: 'processing' })
    }, 35000)
    function stop() {
      clearTimeout(timer)
      w.terminate()
    }
    w.onmessage = ({ data }) => {
      stop()
      if (data.error && Number.isInteger(data.fileIndex)) {
        const n = data.fileIndex + 1
        reject(new Error(say('第 ' + n + ' 份文件 · ', 'File ' + n + ' · ') + t(data.error)))
      } else if (data.error) reject({ code: data.error, message: data.message })
      else done(data.result)
    }
    w.onerror = () => {
      stop()
      reject({ code: 'processing' })
    }
    w.postMessage(data)
  })
}
async function busy(fn) {
  if (pending) return
  pending = true
  show()
  document.body.classList.add('running')
  $('busy').textContent = t('working')
  $('busy').hidden = false
  if ($('error')) $('error').textContent = ''
  try {
    return await fn()
  } catch (e) {
    fail(e)
  } finally {
    pending = false
    document.body.classList.remove('running')
    $('busy').hidden = true
  }
}
async function api(path, payload, raw = false) {
  const headers = reviewKey ? { 'X-Kit-Review': reviewKey } : {}
  if (payload) Object.assign(headers, { 'Content-Type': 'application/json', 'X-World-Kit': '1' })
  const res = await fetch('/api/' + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers,
    ...(payload
      ? { method: 'POST', body: payload instanceof Blob ? payload : JSON.stringify(payload) }
      : {})
  })
  if (!res.ok) {
    let code
    try {
      code = (await res.json()).error
    } catch {}
    throw { code: code || 'server' }
  }
  return raw ? new Uint8Array(await res.arrayBuffer()) : res.json()
}
function download(file, data, mime = 'application/octet-stream') {
  const a = document.createElement('a'),
    url = URL.createObjectURL(new Blob([data], { type: mime }))
  a.href = url
  a.download = file.replace(/[\\/:*?"<>|]/g, '-')
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
function close() {
  if ($('modal').open) $('modal').close()
  dialogAction = null
}
function modal(title, content, actionLabel = '', handler = null) {
  dialogAction = handler
  $('form').innerHTML =
    '<div class="dialogHead"><h2 id="dialogTitle">' +
    esc(title) +
    '</h2><button type="button" data-do="close" aria-label="' +
    t('close') +
    '">' +
    icon('close') +
    '</button></div>' +
    content +
    '<p class="error" role="alert" id="error"></p>' +
    (handler
      ? '<div class="dialogButtons">' +
        btn('close', t('cancel'), 'border') +
        '<button type="submit" id="confirm" class="mint">' +
        esc(actionLabel) +
        '</button></div>'
      : '')
  if (!$('modal').open) $('modal').showModal()
  $('modal').scrollTop = 0
}
$('form').onsubmit = (e) => {
  e.preventDefault()
  if (!dialogAction || pending) return
  const data = Object.fromEntries(new FormData(e.target))
  busy(() => dialogAction(data))
}
$('modal').addEventListener('cancel', (e) => {
  if (pending) e.preventDefault()
})
function menu(on) {
  document.body.classList.toggle('menu', on)
  $('veil').hidden = !on
}
function labels() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t)
  for (const e of document.querySelectorAll('[data-tip]')) {
    e.title = t(e.dataset.tip)
    e.setAttribute('aria-label', e.title)
  }
  $('language').textContent = t('lang')
  $('history').lastElementChild.textContent = t(session.review ? 'review' : 'inbox')
  $('submit').lastElementChild.textContent =
    session.review && activeReview
      ? say('复核投稿', 'Inspect')
      : t(session.review ? 'review' : 'submit')
  $('scene').setAttribute(
    'aria-label',
    say('三维模型，拖动旋转，滚轮缩放', '3D model. Drag to orbit and scroll to zoom.')
  )
}
function issueLabel(i) {
  const part = i.part ? i.part.split(',').map(name).join(' / ') : ''
  let details = i.portal ? t(i.portal) : ''
  if (i.value)
    details +=
      ' ' + (i.code === 'yaw' ? num((i.value * 180) / Math.PI) + '°' : num(i.value * 1000) + ' mm')
  return [part, details, t(i.code === 'links' ? 'linksError' : i.code)].filter(Boolean).join(' · ')
}
function row(id, title, detail, glyph = 'cube', action = 'inspect', badge = '') {
  return (
    '<button type="button" class="row' +
    (selected === id ? ' active' : '') +
    '" data-do="' +
    action +
    '" data-arg="' +
    esc(id) +
    '"><span class="badge">' +
    (badge || icon(glyph)) +
    '</span><div><b>' +
    esc(title) +
    '</b><small>' +
    esc(detail) +
    '</small></div>' +
    icon('chev') +
    '</button>'
  )
}
function drawRail() {
  const errors = scene.issues.filter((q) => q.level === 'error')
  $('title').textContent = project.title
  document.title = project.title + ' · FanMade World Kit'
  $('spaceCount').textContent = project.parts.length
  $('errorCount').innerHTML = errors.length
    ? '<span class="bad">' + errors.length + '</span>'
    : '<span class="good">✓</span>'
  for (const k of ['spaces', 'checks'])
    document.querySelector('[data-do=' + k + ']').setAttribute('aria-selected', String(tab === k))
  document.querySelector('[data-do=undo]').disabled = !undo.length
  document.querySelector('[data-do=redo]').disabled = !redo.length
  for (const k of ['auto', 'free', 'reverse'])
    document.querySelector('[data-do=' + k + ']').disabled = !scene.ok || scene.walk.route.length < 2
  $('summary').innerHTML = scene.ok
    ? '<b>' +
      icon('ok') +
      esc(
        scene.seams.length
          ? say(scene.seams.length + ' 处连接可通行', scene.seams.length + ' traversable links')
          : say(scene.stats.markers + ' 个入口已检查', scene.stats.markers + ' openings checked')
      ) +
      '</b><span>' +
      esc(say('路线 ', 'Route ') + metres(scene.walk.length) + ' · ' + num(scene.walk.area) + ' m²') +
      '</span>'
    : '<b class="bad">' +
      icon('alert') +
      esc(say(errors.length + ' 项需处理', errors.length + ' issues to fix')) +
      '</b>'
  let output = ''
  if (tab === 'spaces') {
    output +=
      '<div class="actions">' +
      btn('templates', t('add'), 'border', '', 'plus') +
      btn('import', t('import'), 'border', '', 'addfile') +
      '</div>'
    for (const [i, p] of scene.parts.entries()) {
      const count = p.markers.length,
        problem = errors.some((q) => q.part?.split(',').includes(p.id))
      const label = problem
        ? say('待检查', 'Check required')
        : say(count + ' 个入口', count + (count === 1 ? ' opening' : ' openings')) +
          ' · ' +
          num(p.area) +
          ' m²'
      output += row(
        p.id,
        p.name,
        label,
        'cube',
        'inspect',
        problem ? icon('alert') : String(i + 1).padStart(2, '0')
      )
    }
    output +=
      rule +
      '<div class="actionTitle"><h3>' +
      t('links') +
      '</h3>' +
      btn('connect', say('连接', 'Connect'), '', '', 'link') +
      '</div>'
    if (!scene.seams.length)
      output +=
        '<p>' + say('选择两个空闲入口连接空间。', 'Choose two free openings to join spaces.') + '</p>'
    project.links.forEach((link, i) => {
      const ok = scene.seams.find((s) => s.from === link.from && s.exit === link.exit)?.ok
      output +=
        '<button class="line" data-do="seam" data-arg="' +
        i +
        '"><span>' +
        esc(name(link.from)) +
        '</span><b class="' +
        (ok ? 'good' : 'bad') +
        '">' +
        icon(ok ? 'link' : 'alert') +
        '</b><span>' +
        esc(name(link.to)) +
        '</span></button>'
    })
    output +=
      rule +
      '<div class="line"><span>' +
      say('三角面', 'Triangles') +
      '</span><b>' +
      num(scene.stats.triangles) +
      '</b></div>' +
      line(say('绘制批次', 'Draw batches'), scene.stats.draws)
    output +=
      '<div class="onPhone"><div class="actions">' +
      btn('undo', t('undo'), 'border', '', 'undo', !undo.length) +
      btn('redo', t('redo'), 'border', '', 'redo', !redo.length) +
      '</div>' +
      btn('rename', project.title, 'full border', '', 'edit') +
      '</div>'
  } else {
    output +=
      '<h3 class="large ' +
      (scene.ok ? 'good' : 'bad') +
      '">' +
      (scene.ok ? say('几何检查通过', 'Geometry passed') : say('需要调整', 'Action required')) +
      '</h3>'
    for (const issue of errors)
      output +=
        '<button class="fault bad" data-do="inspect" data-arg="' +
        esc(issue.part?.split(',')[0] ?? project.parts[0].id) +
        '">' +
        icon('alert') +
        esc(issueLabel(issue)) +
        '</button>'
    output +=
      line(say('接缝', 'Seams'), scene.seams.filter((q) => q.ok).length + ' / ' + scene.seams.length) +
      line(say('可达面积', 'Reachable area'), num(scene.walk.area) + ' m²') +
      line(say('路线长度', 'Test route'), metres(scene.walk.length)) +
      line(say('碰撞半径', 'Body radius'), scene.walk.radius + ' m') +
      line(
        scene.walk.grid.axisX
          ? say('入口与障碍物网格', 'Grid near entrances and obstacles')
          : say('网格精度', 'Grid size'),
        scene.walk.step * 100 + ' cm'
      ) +
      rule
    output +=
      '<h3>' +
      say('模型预算', 'Model budgets') +
      '</h3>' +
      line(say('三角面', 'Triangles'), num(scene.stats.triangles) + ' / 300k') +
      line(say('顶点', 'Vertices'), num(scene.stats.vertices) + ' / 550k') +
      line(say('绘制批次', 'Draw batches'), scene.stats.draws + ' / 384') +
      line(say('贴图', 'Textures'), scene.stats.textures + ' / 24') +
      line(say('贴图像素', 'Texture pixels'), num(scene.stats.pixels / 1048576) + ' / 16 Mi') +
      line(say('上次试走', 'Last walk'), lastFPS ? lastFPS + ' FPS' : '—')
    const notes = [...new Set(scene.issues.filter((q) => q.level !== 'error').map((q) => t(q.code)))]
    output +=
      notes.map((n) => '<p class="caution">' + esc(n) + '</p>').join('') +
      rule +
      '<h3>' +
      say('实景复核', 'Visual review') +
      '</h3><p>' +
      say(
        '请在第一人称下核对入口、尺度、材质和依据。自动检查只覆盖当前平层网格。',
        'Inspect entrances, scale, materials and source references at eye level. Automatic checks cover the level grid only.'
      ) +
      '</p>' +
      btn('report', say('导出检查报告', 'Export report'), 'full border', '', 'save')
  }
  $('rail').innerHTML = output
}
function remember(stack, q) {
  stack.push(q)
  const bytes = (p) =>
    p.parts.reduce(
      (n, part) =>
        n +
        part.model.stats.vertices * 48 +
        part.model.stats.triangles * 12 +
        part.model.images.reduce((total, i) => total + i.bytes.length, 0),
      0
    )
  let total = stack.reduce((n, p) => n + bytes(p), 0)
  while (stack.length > 1 && (stack.length > 10 || total > 64 * 1024 ** 2))
    total -= bytes(stack.shift())
}
let lastFPS = null
async function load(data, opts = {}) {
  const result = await work(data)
  const next = hydrateScene(result.scene)
  await view.set(next, opts.reset !== false)
  if (opts.history !== 'skip') {
    if (project && opts.history !== 'clear') remember(undo, project)
    if (opts.history === 'clear') undo.length = 0
    redo.length = 0
  }
  project = result.project
  scene = next
  isSample = data.action === 'sample'
  selected = null
  lastFPS = null
  tab = scene.ok ? 'spaces' : 'checks'
  if (!opts.keepReview) activeReview = null
  labels()
  dirtyProject = !opts.clean
  stopPick()
  drawRail()
  close()
  menu(!scene.ok)
  $('rail').scrollTop = 0
  $('viewport').dataset.ready = 'true'
  $('viewport').dataset.valid = String(scene.ok)
}
const hooks = {
  select: (id, point) => inspect(id, point),
  start(state) {
    $('travel').lastElementChild.innerHTML = icon(
      state.auto ? (state.paused ? 'play' : 'pause') : 'close'
    )
    $('travel').lastElementChild.hidden = !state.auto
    $('walkHint').textContent = state.auto
      ? say('自动试走中 · 拖动可接管', 'Test walk · Drag to take control')
      : navigator.maxTouchPoints
        ? say('左侧摇杆移动 · 拖动环视', 'Move with the stick · Drag to look')
        : say('WASD 移动 · 拖动环视 · Esc 退出', 'WASD to move · Drag to look · Esc to exit')
    if (state.paused) $('walkHint').textContent = say('已暂停', 'Paused')
  },
  update(state, id, pos) {
    $('where').textContent = name(id)
    $('progress').textContent =
      metres(state.distance) + (state.auto ? ' / ' + metres(scene.walk.length) : '')
    $('travel').dataset.visits = state.visits.join(',')
    $('travel').dataset.position = [pos.x, pos.y, pos.z].map((x) => x.toFixed(4)).join(',')
  },
  arrive(state) {
    lastFPS = Math.round(state.frames / Math.max(0.01, state.wallTime))
    if (activeReview && scene.parts.every((p) => state.visits.includes(p.id)))
      activeReview.walked = true
    $('walkHint').textContent = say('路线已走通 · 可反向试走', 'Route complete · Reverse to return')
    $('travel').lastElementChild.innerHTML = icon('swap')
  },
  blocked() {
    fail(say('通道受阻，请检查模型。', 'Walk blocked. Check the room.'))
  },
  stop() {
    if (scene) drawRail()
  }
}
async function start() {
  labels()
  const ticket = new URLSearchParams(location.hash.slice(1)).get('review')
  if (location.hash) history.replaceState(null, '', location.pathname + location.search)
  try {
    if (ticket) reviewKey = (await api('access', { ticket })).key
    session = await api('session')
  } catch (error) {
    session.failed = explain(error)
  }
  try {
    view = createView(hooks)
  } catch (e) {
    console.error(e)
    $('busy').textContent = t('noWebGL')
    return
  }
  labels()
  await busy(() => load({ action: 'sample', zh }, { history: 'clear', clean: true }))
  if (session.failed) fail(session.failed)
  else if (session.review) await busy(inbox)
  else if (session.demo)
    show(say('演示模式 · 请在关闭前保存自己的工程', 'Demo mode · Save a copy before closing'))
}
document.body.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-do]')
  if (!b || pending) return
  const action = b.dataset.do,
    arg = b.dataset.arg
  try {
    if (action === 'close') close()
    else if (action === 'menu') menu(!document.body.classList.contains('menu'))
    else if (action === 'lang') {
      changeLanguage()
      labels()
      drawRail()
      if (isSample)
        busy(() => load({ action: 'sample', zh }, { history: 'skip', clean: true, reset: false }))
    } else if (action === 'spaces' || action === 'checks') {
      tab = action
      drawRail()
      $('rail').scrollTop = 0
    } else if (['orbit', 'plan', 'access'].includes(action)) view.view(action)
    else if (action === 'fit') view.fit()
    else if (action === 'zoomIn' || action === 'zoomOut') view.zoom(action === 'zoomIn' ? 1.23 : 0.81)
    else if (action === 'cut' || action === 'labels')
      b.setAttribute('aria-pressed', String(action === 'cut' ? view.toggle() : view.labelsToggle()))
    else if (action === 'free' || action === 'auto' || action === 'reverse') {
      close()
      view.begin(action !== 'free', action === 'reverse')
    } else if (action === 'exit') view.exit()
    else if (action === 'pause') view.pause()
    else if (action === 'undo' || action === 'redo')
      busy(async () => {
        const stack = action === 'undo' ? undo : redo,
          old = project
        if (!stack.length) return
        await load({ action: 'assemble', project: stack.at(-1) }, { history: 'skip' })
        stack.pop()
        remember(stack === undo ? redo : undo, old)
        drawRail()
      })
    else commands(action, arg)
  } catch (e) {
    fail(e)
  }
})

let dirtyProject = false,
  staged = null
function newId(stem = 'room') {
  if (!find(stem)) return stem
  for (let i = 2; ; i++) if (!find(stem + '-' + i)) return stem + '-' + i
}
const dim = (label, key, initial, min = 0.1, max = 100) =>
  input(label, key, initial, 'type="number" required step="any" min="' + min + '" max="' + max + '"')
const para = (text) => '<p>' + esc(text) + '</p>'
const titleInput = (label, value, max = 64) =>
  input(label, 'name', value, 'required maxlength="' + max + '"')
const rows = (items) => '<div class="list">' + items.join('') + '</div>'
const runProject = (q, opts = {}) => load({ action: 'assemble', project: q }, opts)
const updateSpace = (next, reset = false) =>
  runProject({ ...project, parts: project.parts.map((p) => (p.id === next.id ? next : p)) }, { reset })
const saveTable = (p) => ({
  format: 'world-openings/1',
  place: p.id,
  revision: '1',
  openings: p.model.markers
})
function warnReplace(title, callback) {
  if (!dirtyProject) return callback()
  modal(
    title,
    para(
      say(
        '当前工程有未导出的改动，继续会替换当前内容。',
        'Opening this project will replace your unsaved changes.'
      )
    ),
    say('继续打开', 'Continue'),
    callback
  )
}
function askFile(accept, fn) {
  readFile = fn
  $('file').multiple = accept === formats
  $('file').accept = accept
  $('file').value = ''
  $('file').click()
}
function chooseTemplate() {
  modal(
    say('添加空间', 'Add a space'),
    rows(
      Object.entries(templates).map(([key, def]) =>
        row(
          key,
          t(key),
          def.size.join(' × ') + ' m',
          'cube',
          'template',
          icon(key === 'walk' ? 'route' : key === 'hall' ? 'roof' : key === 'passage' ? 'link' : 'grid')
        )
      )
    ) +
      rule +
      btn('import', t('import'), 'border full', '', 'addfile')
  )
}
function configureTemplate(kind) {
  const def = templates[kind]
  const open = available(project)
  const current = (open.find((it) => it.part === selected) ?? open[0])?.door
  const width = current && current.width >= 0.72 && current.width <= 1.6 ? current.width : 1.4
  const height = current && current.height >= 2.04 && current.height <= 2.78 ? current.height : 2.35
  const detail =
    titleInput(say('空间名称', 'Space name'), t(kind)) +
    '<div class="fieldgrid">' +
    dim(say('宽度 / 米', 'Width / m'), 'width', def.size[0], def.min[0], 18) +
    dim(say('进深 / 米', 'Depth / m'), 'depth', def.size[1], def.min[1], 18) +
    dim(say('门宽 / 米', 'Door width / m'), 'doorWidth', width, 0.72, 1.6) +
    dim(say('门高 / 米', 'Door height / m'), 'doorHeight', height, 2.04, 2.78) +
    '</div>' +
    para(
      say(
        '门宽和门高会同时调整模板的门洞与入口标记。',
        'Door dimensions update both the mesh and its markers.'
      )
    )
  modal(t(kind), detail, say('创建模板', 'Build template'), async (data) => {
    const incoming = await work({
      action: 'build',
      kind,
      id: newId(kind),
      name: data.name.trim(),
      size: [+data.width, +data.depth],
      opening: [+data.doorWidth, +data.doorHeight]
    })
    choosePlacement(incoming)
  })
}
function choosePlacement(incoming) {
  staged = incoming
  const fits = candidates(project, incoming, selected)
  const entryOptions = fits.map((q, i) =>
    option('join-' + i, name(q.from) + ' · ' + t(q.exit) + '  →  ' + t(q.entry))
  )
  entryOptions.push(option('separate', say('暂时单独摆放', 'Stage unconnected')))
  entryOptions.push(option('only', say('以此新建工程', 'Start a new project')))
  const n = incoming.model.markers.length
  const note = !n
    ? say(
        '没有入口标记。可以先独立放置，再点选地面补门。',
        'No portal markers. Stage the space, then mark a threshold.'
      )
    : fits.length
      ? say(
          '选择现有空间的空闲入口和新空间的对接门。',
          'Choose an existing free door and the incoming door to attach.'
        )
      : say(
          '暂无尺寸匹配的空闲入口。可以单独摆放后设置门位。',
          'No free doorway matches. Stage it and edit the openings.'
        )
  const spec =
    line(say('入口', 'Openings'), n) +
    line(say('三角面', 'Triangles'), num(incoming.model.stats.triangles))
  modal(
    say('放置空间', 'Place space'),
    titleInput(say('名称', 'Name'), incoming.name) +
      spec +
      select(say('入口连接', 'Connection'), 'placement', entryOptions.join('')) +
      para(note) +
      btn('saveIncoming', say('仅下载这个 GLB', 'Download this GLB'), 'smallbtn', '', 'save'),
    say('放置', 'Place'),
    async (data) => {
      const item = { ...incoming, name: data.name.trim() }
      if (data.placement === 'only')
        return warnReplace(t('open'), () =>
          runProject(createProject(item.name, item), { history: 'clear' })
        )
      const mode = data.placement.startsWith('join-') ? fits[+data.placement.slice(5)] : null
      await runProject(addSpace(project, item, mode))
      if (!scene.ok) show(say('空间已放置，请查看检查结果。', 'Space staged. Review the checks.'), true)
    }
  )
}

async function intake(list) {
  if (!list.length) return
  if (list.length === 1 && /\.(?:blend|js|mjs|html?|tsx?|jsx|unity|uasset)$/i.test(list[0].name))
    return sourceGuide()
  const media = list.length === 1 && mediaKind(list[0])
  let files = []
  if (!media) {
    if (list.length > 65 || list.reduce((s, f) => s + f.size, 0) > 48 * 1024 ** 2)
      throw { code: 'size' }
    for (const f of list)
      files.push({ name: f.webkitRelativePath || f.name, data: new Uint8Array(await f.arrayBuffer()) })
  }
  const guestID = newId('guest')
  const opts = { id: guestID, mode: 'auto', scale: 1, up: 'Y' }
  if (media)
    opts.media = await prepareMedia(list[0], 0, (n, total) => {
      $('busy').textContent = say('提取画面 ', 'Sampling frames ') + n + ' / ' + total
    })
  async function inspectSource() {
    const { project: guest, info } = await work({
      action: 'intake',
      project,
      id: selected,
      zh,
      data: { files, options: opts }
    })
    const { choice, mode, stats, format, notices } = info
    const screen = mode === 'screen',
      solo = mode !== 'project'
    const warning = []
    const notes = {
      terrain: say(
        '按实际高程检查单层地面。楼层重叠时请分层导入。',
        'Checking a single surface at its actual elevation. Import stacked levels separately.'
      ),
      higherBands: say(
        '仅保留基础色，随视角变化的高阶颜色未带入。',
        'Uses the base colour only. Higher-order view dependence is omitted.'
      ),
      gaussian: say('高斯扫描没有碰撞面。', 'Gaussian scans have no collision surfaces.'),
      cloud: say('点云没有地板和墙面。', 'A point cloud has no floor or walls.'),
      cut: say(
        '仅在副本开门，切口内的墙面和其他物体会一起移除。请检查门框和室内。',
        'Only this copy is trimmed. Inspect the frame and all objects intersecting the opening.'
      ),
      batched: say('同材质合批', 'Batched by material'),
      missingMaterial: say(
        '有表面缺少材质，已用默认材质预览。请核对源工程。',
        'Some surfaces have no material. Check the fallback colours.'
      ),
      units: say('源文件的单位待核对。', 'Verify the source units.'),
      defaultScene: say('只保留默认场景。', 'Only the default scene is included.'),
      restPose: say(
        '使用默认姿势，动画不会播放。',
        'Uses the default pose. Animation tracks are omitted.'
      ),
      lights: say(
        '源灯光将由漫游光线代替。需要原效果时请先烘焙。',
        'Host lighting replaces scene lights. Bake them to preserve the look.'
      ),
      camera: say('使用世界相机。', 'Uses the world camera.'),
      materialApprox: say(
        '部分材质需要烘焙，请核对画面。',
        'Some materials need baking. Check the preview.'
      ),
      lines: say('只读入有面的物体，线和点未保留。', 'Only polygon faces are included.'),
      film: say(
        '在展厅循环播放选段，最多 8 秒、每秒约 6 帧，无声。可走动的区域是展厅。',
        'The gallery loops up to 8 silent seconds at about 6 fps. You can walk around the gallery.'
      ),
      image: say('照片将装入可漫游的展厅。', 'The photo hangs in a walkable gallery.'),
      exhibit:
        say('以原尺寸的 ', 'Displayed at ') +
        num(info.factor * 100) +
        '%' +
        say(' 做成展品，可以绕行。', ' of the original size on a plinth.'),
      district: say(
        '仅导入选定区域，边缘几何会被截断。',
        'Only the selected region is imported. Edges are cut.'
      ),
      oversize: say(
        '范围超限。请核对单位，也可以框选街区或作为展品。',
        'Check the units, select a smaller district or display a scale model.'
      ),
      newMarkers: say('原入口将由重新检测的通道替换。', 'New openings replace the original markers.'),
      noDoors: say(
        '未找到可用入口。可先单独打开补门，或用展台展示。',
        'No usable entrance. Open alone to mark a door, or use a plinth.'
      )
    }
    for (const n of notices) if (n !== 'batched' && notes[n]) warning.push(notes[n])
    if (guest && !info.ok) {
      const issue =
        info.errors.find((i) => i.code === 'partial') ?? info.errors.find((i) => i.code !== 'markers')
      if (issue) warning.unshift(t(issue.code))
    }
    if (info.ready && !choice)
      warning.push(
        say(
          '当前工程还没有通过验证的接法。可单独打开，或换一个入口。',
          'No verified fit in this project. Open separately or try another entrance.'
        )
      )
    const source = info.original
    let summaryText = stats
      ? num(stats.triangles) +
        say(' 面', ' triangles') +
        ' · ' +
        num(stats.textures) +
        say(' 张贴图', ' textures')
      : ''
    if (stats && !stats.textures) summaryText = num(stats.triangles) + say(' 面', ' triangles')
    if (stats?.points) summaryText = num(stats.points) + say(' 个扫描点', ' scan points')
    if (info.files)
      summaryText =
        num(info.files) +
        say(' 份作品 · ', ' works · ') +
        guest.links.length +
        say(' 处连接 · ', ' links · ') +
        metres(info.length)
    if (info.detected)
      summaryText += ' · ' + say('识别到 ', 'Found ') + info.detected + say(' 个入口', ' entrances')
    const placements = []
    if (choice)
      placements.push(
        option(
          'suggested',
          say('接入 ', 'Connect to ') +
            name(choice.from) +
            ' · ' +
            t(choice.exit) +
            (choice.bridge ? say('，经长廊', ' via arcade') : '')
        )
      )
    if (info.ready && available(project).length)
      placements.push(option('custom', say('自选入口与连接方式…', 'Choose entrances and connection…')))
    if (guest) {
      placements.push(option('only', say('以此单独打开', 'Open as a separate project'), !choice))
      if (solo) placements.push(option('separate', say('放入当前工程，稍后补门', 'Stage unconnected')))
    }
    const controls = []
    if (!media && solo) {
      if (mode !== 'cloud' && opts.mode !== 'exhibit')
        controls.push(btn('exhibitMode', say('做成展品', 'Use plinth'), 'smallbtn'))
      if (
        mode !== 'cloud' &&
        (info.errors?.length || opts.mode === 'district' || source?.max[0] - source?.min[0] > 20)
      )
        controls.push(btn('regionMode', say('框选街区', 'Select district'), 'smallbtn'))
      if (opts.mode !== 'auto' || opts.scale !== 1 || opts.up !== 'Y')
        controls.push(btn('resetImport', say('重新读取原件', 'Reset source'), 'smallbtn'))
      else if (info.detected)
        controls.push(btn('rawImport', say('保留原门位', 'Use original markers'), 'smallbtn'))
      if (guest && (!info.ready || mode === 'doorway') && mode !== 'district')
        controls.push(btn('cutMode', say('在副本开门', 'Cut an opening in a copy'), 'smallbtn'))
      if (guest && !info.ok && opts.mode !== 'repair' && mode !== 'district')
        controls.push(btn('findDoors', say('重新找入口', 'Scan openings'), 'smallbtn'))
      if (mode !== 'cloud' && mode !== 'exhibit' && mode !== 'doorway')
        controls.push(
          btn(
            'groundMode',
            opts.terrain ? say('平面检查', 'Level check') : say('坡道与台阶', 'Ramps and steps'),
            'smallbtn'
          )
        )
      controls.push(btn('axes', say('单位与朝向', 'Units and axes'), 'smallbtn'))
    }
    if (media === 'film' && opts.media.duration > 8)
      controls.push(btn('chooseTime', say('更改起点', 'Change start'), 'smallbtn'))
    if (guest && solo) {
      staged = guest.parts[0]
      controls.push(btn('saveIncoming', say('保存 GLB', 'Save GLB'), 'smallbtn', '', 'save'))
    }
    if (guest && solo && (!media || !screen)) {
      const { min, max } = guest.parts[0].model.stats
      const d = max.map((p, i) => p - min[i])
      if (Math.max(...d) < 0.1 || d[1] > 80)
        warning.push(say('请检查模型尺寸与朝上方向。', 'Check the dimensions and up axis.'))
    }
    const pass = info.ready
    const headline = info.files
      ? say('组合预览', 'Joined preview')
      : mode === 'cloud'
        ? say('扫描展品', 'Scan exhibit')
        : mode === 'screen'
          ? say('展厅', 'Gallery')
          : mode === 'exhibit'
            ? say('展品', 'Exhibit')
            : mode === 'district'
              ? say('局部街区', 'District')
              : format.toUpperCase()
    modal(
      guest?.title ?? say('选择导入范围', 'Choose import range'),
      (guest
        ? '<canvas id="incomingView" aria-label="' +
          esc(say('模型预览', 'Model preview')) +
          '"></canvas>'
        : '') +
        line(
          headline,
          pass ? say('可通行', 'Walkable') : say('需要处理', 'Needs attention'),
          pass ? 'good' : 'warn'
        ) +
        (summaryText ? '<p class="intakeMeta">' + esc(summaryText) + '</p>' : '') +
        (warning.length ? '<p class="intakeNotes">' + esc(warning.join(' ')) + '</p>' : '') +
        (guest ? select(say('放置方式', 'Placement'), 'placement', placements.join('')) : '') +
        '<div class="intakeLinks">' +
        controls.join('') +
        '</div>',
      choice ? say('接入工程', 'Connect') : say('继续', 'Continue'),
      guest
        ? async (data) => {
            if (data.placement === 'only')
              return warnReplace(t('open'), () => runProject(guest, { history: 'clear' }))
            if (data.placement === 'separate') return runProject(addSpace(project, guest.parts[0]))
            if (data.placement === 'custom') return positionGuest()
            await applyJoin({
              source: choice.from + '/' + choice.exit,
              target: choice.to + '/' + choice.entry,
              mode: choice.bridge ? 'bridge' : 'direct'
            })
          }
        : null
    )
    const destination = $('form').elements.namedItem('placement')
    if (destination)
      destination.onchange = () => {
        $('confirm').textContent =
          destination.value === 'suggested'
            ? say('接入工程', 'Connect')
            : destination.value === 'only'
              ? say('单独打开', 'Open alone')
              : say('继续', 'Continue')
      }
    function change(action, callback) {
      const el = $('form').querySelector('[data-do="' + action + '"]')
      if (el)
        el.onclick = (e) => {
          e.stopPropagation()
          if (!pending) busy(callback)
        }
    }
    change('groundMode', async () => {
      opts.terrain = !opts.terrain
      await inspectSource()
    })
    change('axes', () => {
      modal(
        say('单位与朝向', 'Units and axes'),
        select(
          say('原始单位', 'Source units'),
          'scale',
          [
            [1, say('米', 'Metres')],
            [0.01, say('厘米', 'Centimetres')],
            [0.001, say('毫米', 'Millimetres')],
            [0.3048, say('英尺', 'Feet')],
            [0.0254, say('英寸', 'Inches')]
          ]
            .map(([n, k]) => option(n, k, opts.scale === n))
            .join('')
        ) +
          select(
            say('朝上方向', 'Up axis'),
            'up',
            ['Y', 'Z', 'X'].map((a) => option(a, '+' + a, opts.up === a)).join('')
          ) +
          (source
            ? para(
                say('原始跨度 ', 'Source spans ') +
                  source.min.map((n, i) => num(source.max[i] - n)).join(' × ')
              )
            : ''),
        say('更新预览', 'Update preview'),
        async (data) => {
          Object.assign(opts, { scale: +data.scale, up: data.up, center: undefined, mode: 'auto' })
          await inspectSource()
        }
      )
    })
    change('cutMode', () => {
      modal(
        say('在副本开门', 'Cut an opening in a copy'),
        para(
          say(
            '以主地面边缘为准，移除门框内的网格并替换原入口标记。原文件不变。',
            'Trim intersecting faces at the edge of the main floor and replace markers on a copy. The original file is untouched.'
          )
        ) +
          '<div class="fieldgrid">' +
          select(
            say('朝向', 'Side'),
            'side',
            ['north', 'south', 'east', 'west'].map((k) => option(k, t(k), opts.side === k)).join('')
          ) +
          dim(say('横移（米）', 'Offset (m)'), 'offset', opts.offset ?? 0, -50, 50) +
          dim(say('门宽（米）', 'Width (m)'), 'width', opts.width ?? 1.4, 0.75, 4) +
          dim(say('门高（米）', 'Height (m)'), 'height', opts.height ?? 2.35, 2.05, 4.5) +
          '</div>' +
          dim(say('切入深度（米）', 'Cut depth (m)'), 'depth', opts.depth ?? 0.45, 0.1, 1.2),
        say('预览开口', 'Preview opening'),
        async (d) => {
          Object.assign(opts, {
            mode: 'doorway',
            side: d.side,
            offset: +d.offset,
            depth: +d.depth,
            width: +d.width,
            height: +d.height
          })
          await inspectSource()
        }
      )
    })
    change('regionMode', () => {
      const orig = info.original
      const middle = (i) => ((orig.min[i] + orig.max[i]) / 2) * opts.scale
      modal(
        say('框选街区', 'Select district'),
        para(
          say(
            '按地面主方向选取正方形，坐标和边长均以米计。',
            'Select a square along the floor axes, in metres.'
          )
        ) +
          '<div class="fieldgrid">' +
          dim(
            'X',
            'x',
            +(opts.center?.[0] ?? info.frame?.[0] ?? middle(0)).toFixed(3),
            -100000,
            100000
          ) +
          dim(
            'Z',
            'z',
            +(opts.center?.[1] ?? info.frame?.[2] ?? middle(2)).toFixed(3),
            -100000,
            100000
          ) +
          '</div>' +
          dim(say('边长', 'Side length'), 'size', opts.size ?? 24, 4, 36),
        say('预览区域', 'Preview area'),
        async (data) => {
          Object.assign(opts, { center: [+data.x, +data.z], size: +data.size, mode: 'district' })
          await inspectSource()
        }
      )
    })
    change('chooseTime', () => {
      modal(
        say('选取片段', 'Pick a clip'),
        dim(
          say('起点（秒）', 'Start time in seconds'),
          'start',
          opts.media.start,
          0,
          Math.max(0, opts.media.duration - 0.01)
        ),
        say('更新预览', 'Update preview'),
        async (data) => {
          opts.media = await prepareMedia(list[0], +data.start)
          await inspectSource()
        }
      )
    })
    change('exhibitMode', async () => {
      opts.mode = 'exhibit'
      await inspectSource()
    })
    change('findDoors', async () => {
      opts.mode = 'repair'
      await inspectSource()
    })
    change('rawImport', async () => {
      opts.mode = 'original'
      await inspectSource()
    })
    change('resetImport', async () => {
      for (const key of ['width', 'height', 'offset', 'depth', 'side']) delete opts[key]
      Object.assign(opts, { mode: 'auto', up: 'Y', scale: 1, center: undefined, terrain: undefined })
      await inspectSource()
    })
    function positionGuest() {
      const choices = (p, selected) =>
        available(p)
          .map(({ part, door }) => {
            const id = part + '/' + door.id
            return option(
              id,
              p.parts.find((q) => q.id === part).name +
                ' · ' +
                t(door.id) +
                ' · ' +
                num(door.width) +
                ' m',
              id === selected
            )
          })
          .join('')
      modal(
        say('选择连接', 'Choose a link'),
        select(
          say('现有出口', 'Current exit'),
          'source',
          choices(project, choice && choice.from + '/' + choice.exit)
        ) +
          select(
            say('作品入口', 'New entrance'),
            'target',
            choices(guest, choice && choice.to + '/' + choice.entry)
          ) +
          select(
            say('接法', 'Connection'),
            'mode',
            option('auto', say('自动匹配', 'Automatic')) +
              option('direct', say('直接相接', 'Direct')) +
              option('bridge', say('加入连接长廊', 'Add an arcade'))
          ),
        say('验证并接入', 'Check and connect'),
        applyJoin
      )
    }
    async function applyJoin(options) {
      await load({ action: 'fit', project, data: { guest, options }, zh })
      show(say('已接通，可以试走。', 'Connected. Try the walk.'))
    }
    if (guest)
      await previewScene(
        $('incomingView'),
        layout(guest),
        screen ? 'screen' : mode === 'doorway' ? 'doorway' : null
      )
  }
  await inspectSource()
}

async function importFile(file, id = null) {
  if (!file) return
  if (file.size > 48 * 1024 ** 2 || !file.size) throw { code: 'size' }
  if (!id && /\.worldkit$/i.test(file.name)) {
    return warnReplace(t('open'), async () =>
      load(
        { action: 'load', data: new Uint8Array(await file.arrayBuffer()) },
        { history: 'clear', clean: true }
      )
    )
  }
  if (!/\.glb$/i.test(file.name) || file.size > 24 * 1024 ** 2) throw { code: 'invalid' }
  const part = await work({
    action: 'import',
    id: id || newId(),
    name: id ? name(id) : file.name.slice(0, -4).trim().slice(0, 64) || 'GLB',
    data: new Uint8Array(await file.arrayBuffer())
  })
  if (!id) {
    choosePlacement(part)
    return
  }
  const old = find(id)
  if (old.model.markers.length) {
    const fit = checkOpenings(saveTable(old), saveTable(part))
    if (!fit.ok)
      throw Error(
        say(
          '替换模型的入口与原空间不符，请另行导入。',
          'Doorways differ. Import this model as a new space.'
        )
      )
  }
  await updateSpace(part, true)
}
function sourceGuide() {
  modal(
    say('从源工程导出', 'Export from your project'),
    line(say('已有三维代码', 'Existing 3D code'), 'Three.js') +
      para(
        say(
          '将适配器解压到自己的项目中，在场景加载完成后调用。请只在你信任的工程里运行。',
          'Extract the adapter into a project you trust. Call it when your scene is ready.'
        )
      ) +
      '<pre class="codeExample"><code>const { downloadScene } = await import(\n  "./world-kit-three/capture.mjs"\n)\nawait downloadScene(scene)</code></pre>' +
      '<a class="visitLink" href="/adapters/world-kit-three.zip" download>' +
      say('下载代码适配器', 'Download the adapter') +
      ' ↓</a>' +
      rule +
      line(say('建模工程', 'Modelling project'), 'Blender 4.5') +
      para(
        say(
          '安装本地插件后，在文件的导出菜单选择 World Kit Scene。其他工具请导出静态 GLB 或二进制 FBX。',
          'Install the local add-on, then choose File → Export → World Kit Scene. Other editors can export static GLB or binary FBX.'
        )
      ) +
      '<a class="visitLink" href="/adapters/world_kit_export.py" download>' +
      say('下载导出插件', 'Download the add-on') +
      ' ↓</a>' +
      rule +
      btn('import', say('导入导出的文件', 'Import the exported file'), 'mint full', '', 'addfile')
  )
}

function openMenu() {
  modal(
    t('open'),
    rows([
      row('file', say('打开工程', 'Open project'), '.worldkit', 'folder', 'projectFile'),
      row(
        'glb',
        t('import'),
        say(
          '模型、工程、照片或视频，可同时选配套文件',
          'Models, projects, photos or videos. Include local dependencies.'
        ),
        'addfile',
        'import'
      ),
      row(
        'adapters',
        say('从源工程导出', 'Export from your project'),
        say('代码适配器和建模插件', 'Code adapter and modelling add-on'),
        'save',
        'sourceGuide'
      ),
      row('sample', say('载入示例', 'Load example'), t('demo'), 'route', 'sample')
    ])
  )
}
function exportMenu() {
  const items = [
    row(
      'project',
      say('保存可编辑工程', 'Save editable project'),
      say('保留全部空间和连接 · .worldkit', 'Spaces and connections · .worldkit'),
      'save',
      'download'
    ),
    row(
      'glb',
      say('导出合并模型', 'Export merged model'),
      scene.ok
        ? say('合并网格，保留空闲门位 · .glb', 'Flattened geometry with free markers · .glb')
        : say('请先处理检查中的错误', 'Resolve errors before merging'),
      'cube',
      'download'
    ),
    row(
      'report',
      say('检查报告', 'Inspection report'),
      say('含接缝误差和通行路线 · .json', 'Seam errors and walk path · .json'),
      'grid',
      'download'
    )
  ]
  modal(
    t('export'),
    rows(items) +
      para(
        say(
          '导出只写入下载文件，不会发送到审核端。',
          'Export saves a local file without submitting it.'
        )
      )
  )
}
async function save(kind) {
  if (kind === 'report') {
    download(
      'inspection.json',
      JSON.stringify(
        { ...summary(scene), lastWalkFPS: lastFPS, visualReview: 'manual-required' },
        null,
        2
      ) + '\n',
      'application/json'
    )
  } else if (kind === 'project') {
    download(project.title + '.worldkit', await work({ action: 'save', project }))
    dirtyProject = false
  } else {
    if (!scene.ok) throw { code: 'geometry' }
    download(project.title + '.glb', await work({ action: 'merge', project }), 'model/gltf-binary')
  }
  close()
}

function stopPick() {
  pickMode = null
  $('viewport').classList.remove('picking')
  show()
}
function pick(id) {
  close()
  menu(false)
  pickMode = id
  view.view('plan')
  view.fit(id)
  $('viewport').classList.add('picking')
  show(say('点选门槛中央 · 点此取消', 'Pick the threshold centre · Tap here to cancel'))
  clearTimeout(timer)
}
$('notice').onclick = () => {
  if (pickMode) stopPick()
}
function inspect(id, point) {
  if (pending) return
  if (pickMode) {
    if (id !== pickMode || !point) {
      show(say('请点选目标空间的地面', 'Pick the floor of the selected space'), true)
      return
    }
    const pose = scene.parts.find((q) => q.id === id).pose
    const pos = localPoint(pose, [point[0], 0, point[2]])
    stopPick()
    markerForm(id, null, pos)
    return
  }
  selected = id
  const part = find(id),
    piece = scene.parts.find((q) => q.id === id)
  if (!part || !piece) return
  menu(false)
  drawRail()
  const info = part.model.stats,
    dims = info.max.map((n, i) => metres(n - info.min[i]))
  const issues = scene.issues.filter((q) => q.level === 'error' && q.part?.split(',').includes(id))
  const doors = piece.markers
    .map((m) =>
      row(
        m.id,
        t(m.id) + ' · ' + m.id,
        m.width.toFixed(2) +
          ' × ' +
          m.height.toFixed(2) +
          ' m · ' +
          (m.linked ? say('已连接', 'Connected') : say('空闲', 'Free')),
        'flag',
        'editMarker'
      )
    )
    .join('')
  modal(
    part.name,
    '<div class="actions">' +
      btn('focus', say('定位', 'Focus'), 'border', id, 'fit') +
      btn('replace', say('换模型', 'Replace'), 'border', id, 'folder') +
      '</div>' +
      line(say('模型尺寸', 'Dimensions'), [dims[0], dims[2], dims[1]].join(' × ')) +
      line(say('三角面', 'Triangles'), num(info.triangles)) +
      line(say('可站立面积', 'Clear area'), num(piece.area) + ' m²') +
      '<div class="line"><span>' +
      say('漫游光线', 'Walk lighting') +
      '</span>' +
      btn('lighting', t(part.model.look ?? 'day'), 'smallbtn', id) +
      '</div>' +
      issues.map((q) => '<p class="bad">' + esc(issueLabel(q)) + '</p>').join('') +
      rule +
      '<div class="line"><b>' +
      say('门位标记', 'Doorway markers') +
      '</b>' +
      btn('pick', say('点选门槛', 'Pick threshold'), 'smallbtn', id, 'flag') +
      '</div>' +
      '<div class="list">' +
      doors +
      '</div>' +
      btn('marker', say('添加入口', 'Add marker'), 'full border', id, 'plus') +
      '<div class="line">' +
      btn('readMarkers', say('读入入口表', 'Import table'), 'smallbtn', id) +
      btn('writeMarkers', say('下载入口表', 'Save table'), 'smallbtn', id, '', !piece.markers.length) +
      '</div>' +
      rule +
      btn('roomGLB', say('导出该空间 GLB', 'Save space as GLB'), 'full border', id, 'save') +
      '<div class="line">' +
      btn('renameRoom', say('重命名', 'Rename'), 'smallbtn', id, 'edit') +
      btn('remove', say('移除空间', 'Remove space'), 'bad', id, 'trash', project.parts.length <= 1) +
      '</div>'
  )
}
function markerForm(id, key, point = null) {
  const part = find(id),
    markers = part.model.markers,
    marker = markers.find((m) => m.id === key)
  const { min, max } = part.model.stats
  let def = 'door'
  for (let i = 2; markers.some((q) => q.id === def); i++) def = 'door-' + i
  const floor = -scene.parts.find((p) => p.id === id).pose[1]
  const [x, y, z] = marker?.frame ?? point ?? [(min[0] + max[0]) / 2, floor, max[2]]
  const edges = [
    [Math.abs(x - min[0]), 90],
    [Math.abs(x - max[0]), -90],
    [Math.abs(z - min[2]), 0],
    [Math.abs(z - max[2]), 180]
  ]
  const yaw = marker ? (marker.frame[3] * 180) / Math.PI : edges.sort((a, b) => a[0] - b[0])[0][1]
  const decimals = (n) => Math.round(n * 100000) / 100000
  const attr = 'required maxlength="32" pattern="[a-z][a-z0-9\\-]{0,31}"' + (marker ? ' readonly' : '')
  modal(
    marker ? say('编辑入口', 'Edit marker') : say('添加入口', 'Add marker'),
    input(say('入口编号', 'Opening ID'), 'id', marker?.id ?? def, attr) +
      '<div class="fieldgrid">' +
      dim('X / m', 'x', decimals(x), -100000, 100000) +
      dim('Z / m', 'z', decimals(z), -100000, 100000) +
      dim(say('地面 Y / 米', 'Floor Y / m'), 'y', decimals(y), -100000, 100000) +
      dim(say('朝向 / 度', 'Heading / °'), 'yaw', decimals(yaw), -360, 360) +
      dim(say('净宽 / 米', 'Width / m'), 'width', marker?.width ?? 1.4) +
      dim(say('净高 / 米', 'Height / m'), 'height', marker?.height ?? 2.35) +
      '</div>' +
      para(
        say(
          '以原模型坐标填写。0° 朝 +Z，90° 朝 +X，入口应指向室内。标记不会自动开凿门洞。',
          'Use local coordinates. 0° faces +Z, 90° faces +X. Aim into the room. A marker cannot cut a hole in a wall.'
        )
      ) +
      (marker
        ? btn(
            'removeMarker',
            say('删除标记和该处连接', 'Remove marker and its link'),
            'bad',
            marker.id,
            'trash'
          )
        : ''),
    t('save'),
    async (d) => {
      const next = {
        id: d.id,
        frame: [+d.x, +d.y, +d.z, (+d.yaw * Math.PI) / 180],
        width: +d.width,
        height: +d.height
      }
      const list = marker ? markers.map((q) => (q.id === key ? next : q)) : [...markers, next]
      await updateSpace(withMarkers(part, list))
    }
  )
}
function dropMarker(id, door) {
  const part = find(id)
  const changed = withMarkers(
    part,
    part.model.markers.filter((q) => q.id !== door)
  )
  const links = project.links.filter(
    (q) => !((q.from === id && q.exit === door) || (q.to === id && q.entry === door))
  )
  modal(say('删除标记', 'Remove marker'), para(name(id) + ' · ' + door), say('删除', 'Remove'), () =>
    runProject({ ...project, links, parts: project.parts.map((p) => (p.id === id ? changed : p)) })
  )
}
async function readTable(file, id) {
  if (!file || file.size > 1024 ** 2) throw { code: 'size' }
  let doc
  try {
    doc = JSON.parse(await file.text())
    checkOpenings(doc, doc)
  } catch {
    throw { code: 'invalid' }
  }
  const part = find(id)
  if (part.model.markers.length) {
    const r = checkOpenings({ ...doc, openings: part.model.markers }, doc)
    if (!r.ok)
      throw Error(
        say('入口表和原模型的相对门位不同。', 'The table does not match the existing markers.')
      )
  }
  modal(
    say('应用入口表', 'Apply doorway table'),
    para(
      say(
        '请确认表中的坐标属于当前模型，应用会替换所有入口标记。',
        'Confirm these coordinates belong to this model. They will replace its markers.'
      )
    ) +
      line(say('地点', 'Place'), doc.place) +
      line(say('版本', 'Revision'), doc.revision) +
      line(say('入口数', 'Doorways'), doc.openings.length),
    say('应用', 'Apply'),
    () => updateSpace(withMarkers(part, doc.openings))
  )
}
function connectForm(index = null) {
  const previous = project.links[index]
  const free = available({ ...project, links: project.links.filter((_, i) => i !== index) })
  const optionList = (selected) =>
    free.map(({ part, door }, i) => option(i, name(part) + ' · ' + t(door.id), i === selected)).join('')
  const from = previous
    ? free.findIndex((q) => q.part === previous.from && q.door.id === previous.exit)
    : 0
  const to = previous
    ? free.findIndex((q) => q.part === previous.to && q.door.id === previous.entry)
    : free.findIndex((q) => q.part !== free[from]?.part)
  const seam = previous && scene.seams.find((s) => s.from === previous.from && s.exit === previous.exit)
  if (!previous && to < 0) {
    fail(say('需要两个空间各有一个空闲入口。', 'Two spaces must each have a free opening.'))
    return
  }
  const detail = seam
    ? line(say('水平误差', 'Horizontal'), num(seam.diff.horizontal * 1000) + ' mm') +
      line(say('高度误差', 'Vertical'), num(seam.diff.vertical * 1000) + ' mm') +
      line(say('朝向偏差', 'Relative yaw'), num((seam.diff.yaw * 180) / Math.PI) + '°')
    : ''
  modal(
    say('连接两个入口', 'Connect openings'),
    select(say('起点', 'From'), 'from', optionList(from)) +
      select(say('终点', 'To'), 'to', optionList(to)) +
      detail +
      (previous ? btn('unlink', say('断开连接', 'Disconnect'), 'bad', index, 'link') : '') +
      para(
        say('接入时自动旋转、平移，保留原始尺度。', 'Rooms rotate and translate without rescaling.')
      ),
    say('连接并复检', 'Join and check'),
    (d) => {
      const a = free[+d.from],
        b = free[+d.to]
      if (!a || !b || a.part === b.part)
        throw Error(say('请选择不同的空间。', 'Select different spaces.'))
      const links = project.links.slice()
      links[index ?? links.length] = { from: a.part, exit: a.door.id, to: b.part, entry: b.door.id }
      return runProject({ ...project, links })
    }
  )
}

function requestSubmit() {
  if (session.review) return inbox()
  if (!scene.ok) {
    tab = 'checks'
    drawRail()
    menu(true)
    fail(say('请先处理几何检查中的错误。', 'Resolve geometry errors first.'))
    return
  }
  const local = session.receiver === 'Local'
  const description = session.demo
    ? say(
        '演示收件箱会在关闭服务后清空。请自行保存工程。',
        'This demo inbox is cleared on shutdown. Save a copy of your project.'
      )
    : local
      ? say(
          '项目会保存在这台电脑的本机审核箱。不会上传到公网。',
          'This saves to the review inbox on this computer. Nothing is uploaded to a public site.'
        )
      : say(
          '工程将发送到已连接的本机审核端，审核通过不会自动发布。',
          'The connected local reviewer will receive this project. Approval does not publish it.'
        )
  modal(
    t('submit'),
    line(say('工程', 'Project'), project.title) +
      line(say('接收方', 'Receiver'), local ? say('本机审核箱', 'Local inbox') : session.receiver) +
      para(description) +
      input(
        say('署名', 'Credit'),
        'credit',
        localStorage.getItem('kit-credit') || '',
        'required maxlength="48" autocomplete="off"'
      ) +
      '<label>' +
      say('依据与改动', 'Sources and changes') +
      '<textarea name="note" maxlength="600" rows="3" required placeholder="' +
      say('注明素材来源、年代和推测部分', 'Describe sources, dates and estimated details') +
      '"></textarea></label>' +
      '<label class="agree"><input required type="checkbox" name="rights">' +
      say(
        '我有权提交这些文件和内嵌贴图，已移除敏感信息。',
        'I have permission to submit these models and embedded images and have removed sensitive information.'
      ) +
      '</label>' +
      (session.world
        ? '<label class="agree"><input type="checkbox" name="share">' +
          say(
            '允许审核通过后接入本机 World，访客可看到标题并载入模型和贴图。可随时撤回。',
            'Allow the reviewed work to appear in local World. Visitors can load its title, models and images. Withdraw at any time.'
          ) +
          '</label>'
        : ''),
    say('确认投稿', 'Submit for review'),
    async (data) => {
      const bytes = await work({ action: 'save', project })
      const note = data.note.replace(/[\r\n]+/g, ' ').trim(),
        credit = data.credit.trim()
      const payload = JSON.stringify({
        note,
        credit,
        consent: data.rights === 'on',
        share: session.world === true && data.share === 'on'
      })
      const body = new Blob([payload.slice(0, -1), ',"project":', bytes, '}'], {
        type: 'application/json'
      })
      const receipt = await api('submissions', body)
      localStorage.setItem('kit-credit', credit)
      receiptDetails(receipt)
    }
  )
}

const gateName = (g) => (zh ? g.cn : g.label)
const worldLink = (slot = '') =>
  '<a class="visitLink" target="_blank" rel="noopener" href="/world?lang=' +
  (zh ? 'zh' : 'en') +
  (slot ? '&amp;slot=' + encodeURIComponent(slot) : '') +
  '">' +
  esc(say('进入共创区', 'Visit community spaces')) +
  ' ↗</a>'

async function gates() {
  const rows = await api('mounts')
  const info = rows
    .map(
      (g) =>
        line(gateName(g), g.title || say('空闲', 'Available')) +
        (g.id ? worldLink(g.slot) + btn('unmount', say('移除', 'Disconnect'), 'bad', g.slot) : '') +
        btn('gateHistory', say('历史版本', 'History'), 'smallbtn', g.slot)
    )
    .join(rule)
  modal(
    say('本机 World 入口', 'Local World entrances'),
    info + rule + btn('inbox', t('review'), 'border full')
  )
}

async function mountOptions(id, defaults = {}) {
  const [entries, row] = await Promise.all([api('mounts'), getReceipt(id)])
  if (!row.share || row.state !== 'accepted') throw { code: 'unshared' }
  const data = await api('submissions/' + id, null, true)
  const free = await work({ action: 'doors', data })
  if (!free.length) throw { code: 'missing' }
  const first = defaults.slot ?? entries.find((g) => !g.id)?.slot ?? entries[0].slot
  modal(
    say('接入本机 World', 'Connect to local World'),
    line(say('作品', 'Work'), row.title) +
      select(
        say('共创区位置', 'Community gate'),
        'slot',
        entries
          .map((g) =>
            option(
              g.slot,
              gateName(g) + ' · ' + (g.title || say('空闲', 'Available')),
              g.slot === first
            )
          )
          .join('')
      ) +
      select(
        say('作品入口', 'Guest entrance'),
        'entry',
        free
          .map((d) =>
            option(
              d.entry,
              d.name + ' · ' + t(d.label) + ' · ' + num(d.width) + ' m',
              defaults.entry === d.entry
            )
          )
          .join('')
      ) +
      para(
        say(
          '会用审核通过的版本重新检查接缝和通行。已占用的入口需再次确认替换。',
          'The approved version is checked for alignment and a clear path. Replacing a work requires confirmation.'
        )
      ),
    say('检查并接入', 'Check and connect'),
    ({ slot, entry }) => {
      const gate = entries.find((r) => r.slot === slot)
      if (gate.id === id && gate.entry === entry) throw { code: 'conflict' }
      return gate.id
        ? modal(
            say('替换当前作品', 'Replace the current work'),
            line(gateName(gate), gate.title) +
              line(say('换为', 'Replace with'), row.title) +
              para(
                say(
                  '原作品会从该入口移除，已授权且未撤回时可从历史重新接入。',
                  'The previous work can be restored from history while permission is active.'
                )
              ),
            say('确认替换', 'Replace'),
            () => applyGate(gate, id, entry)
          )
        : applyGate(gate, id, entry)
    }
  )
}

async function applyGate(g, id, entry) {
  const q = await api('mounts', { slot: g.slot, revision: g.revision, id, entry, confirm: true })
  modal(
    id ? say('已接通', 'Connected') : say('已移除', 'Disconnected'),
    line(gateName(g), q.title || say('空闲', 'Available')) +
      (q.title ? worldLink(q.slot) : '') +
      rule +
      btn('gates', say('管理入口', 'Manage entrances'), 'border full') +
      btn('inbox', t('review'), 'smallbtn full')
  )
}
async function removeGate(slot) {
  const g = (await api('mounts')).find((r) => r.slot === slot)
  if (!g?.id) throw { code: 'conflict' }
  modal(
    say('从共创区移除', 'Disconnect from World'),
    line(gateName(g), g.title) +
      para(
        say(
          '保留审核记录和投稿，只关闭此入口。',
          'Keep the submission and its review. Close this entrance only.'
        )
      ),
    say('确认移除', 'Disconnect'),
    () => applyGate(g, null, null)
  )
}
async function gateHistory(slot) {
  const [history, items, slots] = await Promise.all([
    api('mounts/' + slot + '/history'),
    api('submissions'),
    api('mounts')
  ])
  const gate = slots.find((g) => g.slot === slot)
  const records = history
    .slice()
    .reverse()
    .map((r) => {
      const old = items.find((q) => q.id === r.after.id)
      const can =
        old?.share && old.state === 'accepted' && (gate.id !== old.id || gate.entry !== r.after.entry)
      return (
        line(
          'v' + r.after.revision,
          old?.title ||
            (r.action === 'withdraw' ? say('作者已撤回', 'Withdrawn') : say('空闲', 'Available'))
        ) +
        para(
          new Date(r.at).toLocaleString(zh ? 'zh-CN' : 'en-US') + (old ? ' · ' + t(old.state) : '')
        ) +
        (can
          ? btn(
              'restore',
              say('重新接入', 'Restore'),
              'smallbtn',
              slot + ':' + old.id + ':' + r.after.entry
            )
          : '')
      )
    })
  modal(
    gateName(gate) + ' · ' + say('历史版本', 'History'),
    (records.length ? records.join(rule) : para(say('暂无记录', 'No history yet'))) +
      btn('gates', say('管理入口', 'Manage entrances'), 'border full')
  )
}

async function inbox() {
  const entries = await api('submissions')
  const title = session.review ? t('review') : t('inbox')
  const list = entries.map((r) =>
    row(
      String(r.id),
      r.title,
      t(r.state) +
        ' · ' +
        r.credit +
        ' · ' +
        new Date(r.created).toLocaleString(zh ? 'zh-CN' : 'en-US'),
      r.state === 'accepted' ? 'ok' : 'cube',
      'receipt'
    )
  )
  const receiver = session.receiver === 'Local' ? say('本机审核箱', 'Local inbox') : session.receiver
  modal(
    title,
    '<p class="mini">' +
      esc(receiver) +
      '</p>' +
      (session.review && session.world
        ? btn('gates', say('管理 World 入口', 'Manage World entrances'), 'border full')
        : '') +
      (session.world ? worldLink() : '') +
      (list.length ? rows(list) : para(say('这里还没有投稿。', 'No submissions here yet.'))) +
      rule +
      btn('inbox', say('刷新', 'Refresh'), 'border full')
  )
}
function receiptDetails(rowData) {
  const q = rowData
  const reviewed = activeReview?.id === q.id && activeReview?.digest === q.digest
  const canReview = session.review && q.state === 'pending'
  const removed = q.state === 'withdrawn'
  modal(
    q.title,
    line(say('状态', 'Status'), t(q.state), 'good') +
      line(say('编号', 'Receipt'), '#' + q.id) +
      line(say('署名', 'Credit'), q.credit) +
      (session.world && !removed
        ? line(
            say('本机展示', 'Local display'),
            q.share ? say('已授权', 'Allowed') : say('未授权', 'Private')
          )
        : '') +
      para(q.note) +
      (q.reason
        ? '<p class="caution">' + esc(say('退回原因 · ', 'Returned · ') + q.reason) + '</p>'
        : '') +
      (removed
        ? para(
            say(
              '作者已撤回，无法再打开该工程。',
              'The author withdrew this project. Its file is unavailable.'
            )
          )
        : btn(
            'loadReceipt',
            reviewed
              ? say('重新打开工程', 'Reopen project')
              : say('打开工程试走', 'Open for inspection'),
            'mint full',
            q.id,
            'walk'
          )) +
      (canReview
        ? rule +
          (reviewed && activeReview.walked
            ? btn('accept', say('通过审核', 'Accept'), 'border full', q.id, 'ok')
            : para(
                say(
                  '请打开这份投稿，完成自动试走和画面复核后再通过。',
                  'Open this submission and complete a test walk and visual review before approval.'
                )
              )) +
          btn('return', say('退回修改', 'Return to author'), 'border full', q.id)
        : '') +
      (session.review && session.world && q.share && q.state === 'accepted'
        ? btn('mount', say('接入本机 World', 'Connect to local World'), 'border full', q.id)
        : '') +
      (!session.review && !removed
        ? btn('withdraw', say('撤回投稿', 'Withdraw'), 'bad full', q.id)
        : '') +
      btn('inbox', t(session.review ? 'review' : 'inbox'), 'smallbtn full')
  )
}
async function getReceipt(id) {
  const row = (await api('submissions')).find((q) => q.id === id)
  if (!row) throw { code: 'not_found' }
  return row
}
async function loadReceipt(id) {
  const entry = await getReceipt(id)
  await warnReplace(entry.title, async () => {
    const data = await api('submissions/' + id, null, true)
    const bytes = await crypto.subtle.digest('SHA-256', data)
    const digest = Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('')
    if (digest !== entry.digest || entry.size !== data.length) throw { code: 'corrupt' }
    await load({ action: 'load', data }, { history: 'clear', clean: true })
    activeReview = { id, digest, walked: false }
    labels()
    show(say('已打开投稿 · ', 'Submission opened · ') + '#' + id)
  })
}
function decision(action, id) {
  const title =
    action === 'accept'
      ? say('确认通过', 'Approve submission')
      : action === 'return'
        ? say('退回修改', 'Return to author')
        : say('撤回投稿', 'Withdraw submission')
  if (action === 'accept' && !(activeReview?.id === id && activeReview.walked))
    throw { code: 'confirm' }
  const description =
    action === 'withdraw'
      ? say(
          '撤回将关闭该稿所有入口，删除审核箱中的这份工程并保留收据。请先导出本机副本。',
          'Withdrawal closes all its entrances, deletes this copy from the inbox and keeps the receipt. Export your own copy first.'
        )
      : action === 'return'
        ? say('作者可以参考你的说明重新提交。', 'The author can revise and resubmit.')
        : say(
            '我已核对授权、玩家视角、门洞和通道。通过仅记录审核结果，不自动发布。',
            'I checked the rights, eye-level views, openings and passages. This records approval without publishing.'
          )
  modal(
    title,
    para(description) +
      (action === 'return'
        ? '<label>' +
          say('修改意见', 'Reason') +
          '<textarea name="reason" required maxlength="600" rows="3"></textarea></label>'
        : '') +
      '<label class="agree"><input name="verified" type="checkbox" required>' +
      say('确认操作', 'Confirm this action') +
      '</label>',
    title,
    async (data) => {
      const row = await api('decision', {
        id,
        action,
        confirm: data.verified === 'on',
        reason: data.reason?.replace(/[\r\n]+/g, ' ').trim()
      })
      if (activeReview?.id === id) activeReview = null
      labels()
      receiptDetails(row)
    }
  )
}
function help() {
  modal(
    say('操作说明', 'Studio controls'),
    para(
      say(
        '拖动旋转模型，滚轮缩放，右键平移。点击空间可改名、补门和导出。',
        'Drag to orbit, scroll to zoom and right-drag to pan. Select a room to rename it, mark doors or export.'
      )
    ) +
      para(
        say(
          '通行图中绿色可走，橙色为安全间隔，红色为实物障碍。支持平层，眼高 1.62 米。',
          'Access colours show walkable floor in green, clearance in amber and obstacles in red. Level floor, eye height 1.62 m.'
        )
      ) +
      para(
        say(
          '使用 WASD 或触屏摇杆移动，拖动环视。空格暂停，Esc 退出。偏差与画面需人工复核。',
          'Move with WASD or the touch stick, drag to look, Space to pause and Esc to exit. Review discrepancies and visuals manually.'
        )
      ) +
      para(
        say(
          '用“导出”保存。保留浏览器身份才能访问自己的投稿。',
          'Export changes before closing. Keep this browser profile to access your submissions.'
        )
      )
  )
}
function commands(action, arg) {
  const part = selected && find(selected)
  switch (action) {
    case 'sourceGuide':
      return sourceGuide()
    case 'open':
      return openMenu()
    case 'templates':
      return chooseTemplate()
    case 'template':
      return configureTemplate(arg)
    case 'projectFile':
      return askFile('.worldkit', (file) => importFile(file))
    case 'sample':
      return busy(() =>
        warnReplace(t('demo'), () => load({ action: 'sample', zh }, { history: 'clear', clean: true }))
      )
    case 'import':
      return askFile(formats, intake)
    case 'replace':
      return askFile('.glb', (file) => importFile(file, arg))
    case 'inspect':
      return inspect(arg)
    case 'focus':
      close()
      view.fit(arg)
      return
    case 'remove':
      return modal(
        say('移除空间', 'Remove space'),
        para(
          name(arg) + ' · ' + say('关联的连接也会移除。', 'Links to this space will also be removed.')
        ),
        say('移除', 'Remove'),
        () => runProject(removeSpace(project, arg))
      )
    case 'rename':
      return modal(
        say('工程名称', 'Project name'),
        titleInput(say('名称', 'Name'), project.title, 80),
        t('save'),
        (d) => runProject({ ...project, title: d.name.trim() }, { reset: false })
      )
    case 'lighting': {
      const current = part.model.look ?? 'day'
      return modal(
        say('漫游光线', 'Walk lighting'),
        select(
          say('进入此空间后', 'In this space'),
          'look',
          ['day', 'evening', 'night'].map((key) => option(key, t(key), current === key)).join('')
        ) +
          para(
            say(
              '光线会在门口过渡。导出多空间时，请用工程文件保留每处设置。',
              'Lighting blends across entrances. Save a project to retain individual settings.'
            )
          ),
        t('save'),
        (data) => updateSpace({ ...part, model: { ...part.model, look: data.look } })
      )
    }
    case 'renameRoom':
      return modal(
        say('重命名', 'Rename'),
        titleInput(say('空间名称', 'Name'), name(arg)),
        t('save'),
        (d) => updateSpace({ ...find(arg), name: d.name.trim() })
      )
    case 'marker':
      return markerForm(arg)
    case 'editMarker':
      return markerForm(selected, arg)
    case 'removeMarker':
      return dropMarker(selected, arg)
    case 'pick':
      return pick(arg)
    case 'connect':
      return connectForm()
    case 'seam':
      return connectForm(+arg)
    case 'unlink':
      return busy(() => runProject({ ...project, links: project.links.filter((_, i) => i !== +arg) }))
    case 'saveIncoming':
      return busy(async () =>
        download(staged.name + '.glb', await work({ action: 'room', data: staged.model }))
      )
    case 'roomGLB':
      return busy(async () =>
        download(part.name + '.glb', await work({ action: 'room', data: part.model }))
      )
    case 'writeMarkers':
      return download(
        part.id + '.json',
        JSON.stringify(saveTable(part), null, 2) + '\n',
        'application/json'
      )
    case 'readMarkers':
      return askFile('.json', (file) => readTable(file, arg))
    case 'export':
      return exportMenu()
    case 'download':
      return busy(() => save(arg))
    case 'report':
      return busy(() => save('report'))
    case 'help':
      return help()
    case 'submit':
      return busy(() =>
        session.review && activeReview
          ? getReceipt(activeReview.id).then(receiptDetails)
          : requestSubmit()
      )
    case 'inbox':
      return busy(inbox)
    case 'gates':
      return busy(gates)
    case 'mount':
      return busy(() => mountOptions(+arg))
    case 'unmount':
      return busy(() => removeGate(arg))
    case 'gateHistory':
      return busy(() => gateHistory(arg))
    case 'restore': {
      const [slot, id, entry] = arg.split(':')
      return busy(() => mountOptions(+id, { slot, entry }))
    }
    case 'receipt':
      return busy(async () => receiptDetails(await getReceipt(+arg)))
    case 'loadReceipt':
      return busy(() => loadReceipt(+arg))
    case 'withdraw':
    case 'return':
    case 'accept':
      return decision(action, +arg)
  }
}
$('file').onchange = (e) => {
  const file = e.target.files[0]
  if (file && readFile) busy(() => readFile(e.target.multiple ? [...e.target.files] : file))
}
for (const event of ['dragenter', 'dragover', 'dragleave', 'drop'])
  document.addEventListener(event, (e) => {
    e.preventDefault()
    if (pending || view?.walking || $('modal').open) return
    $('drop').hidden = event === 'dragleave' || event === 'drop'
    if (event === 'drop') {
      const files = [...e.dataTransfer.files]
      busy(() => intake(files))
    }
  })
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    stopPick()
    menu(false)
  }
  if ($('modal').open || view?.walking || pending || !project) return
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') {
    e.preventDefault()
    document.querySelector('[data-do=' + (e.shiftKey ? 'redo' : 'undo') + ']').click()
  }
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') {
    e.preventDefault()
    busy(() => save('project'))
  }
})
window.addEventListener('beforeunload', (e) => {
  if (dirtyProject) {
    e.preventDefault()
    e.returnValue = true
  }
})
void start()
