// Read-only entry point. It has no editor, receipt, download or review controls.
import { createView } from './view.mjs'
import { hydrateScene } from '../src/walk.mjs'
import { zh, t, say, changeLanguage, explain } from './words.mjs'
const $ = (id) => document.getElementById(id)
const icon = (key) => '<svg aria-hidden="true"><use href="#i-' + key + '"/></svg>'
const meters = (value) => value.toFixed(1) + ' m'
const url = new URL(location.href)
let view,
  scene,
  active = [],
  loading = false,
  busy = false,
  hostOrigin
const embedded = window.parent !== window
function backToHost() {
  if (embedded && hostOrigin) parent.postMessage('world-kit-return', hostOrigin)
}
if (embedded) {
  const back = document.createElement('button')
  back.id = 'backToHost'
  back.textContent = say('‹ 返回校园', '‹ Campus')
  back.onclick = backToHost
  document.body.append(back)
  $('home').onclick = (e) => {
    e.preventDefault()
    backToHost()
  }
}
document.documentElement.lang = zh ? 'zh-CN' : 'en'
$('language').textContent = t('lang')
$('areaLabel').textContent = say('共创区', 'Community spaces')
$('areas').setAttribute('aria-label', say('切换作品', 'Select a work'))
$('home').setAttribute('aria-label', say('返回 World', 'Back to World'))
for (const e of document.querySelectorAll('[data-tip]')) {
  e.title = t(e.dataset.tip)
  e.setAttribute('aria-label', e.title)
}
for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t)
function status(title, hint = '') {
  scene = null
  active = []
  view?.clear()
  $('viewport').hidden = true
  $('viewport').dataset.ready = 'false'
  $('welcome').hidden = false
  $('welcome').querySelector('h1').textContent = title
  $('welcome').querySelector('p').textContent = hint
  $('welcome').querySelector('button').textContent = say('重新载入', 'Reload')
}
async function get(path) {
  const r = await fetch('/api/' + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error'
  })
  if (!r.ok) throw { code: (await r.json()).error }
  return r
}
async function list() {
  return (await get('world')).json()
}
function current(rows) {
  return active.every((tag) => rows.some((q) => q.slot + '@' + q.revision === tag))
}
function refreshOptions(rows, slot) {
  $('areas').replaceChildren(
    ...rows.map((q) => {
      const o = document.createElement('option')
      o.textContent = (zh ? q.cn : q.label) + ' · ' + q.title
      o.value = q.slot
      o.selected = slot === q.slot
      return o
    })
  )
  $('areas').hidden = rows.length === 0
}
async function recheck() {
  if (loading || busy || document.hidden || !active.length) return
  busy = true
  const checked = active
  try {
    const items = await list()
    if (active !== checked || loading) return
    refreshOptions(items, url.searchParams.get('slot'))
    if (!current(items))
      status(
        say('这个入口已更新', 'This entrance changed'),
        say('原作品已撤下或更换。', 'The previous work was removed or replaced.')
      )
  } catch {
    if (checked === active && !loading) status(t('offline').split(/[，.]/)[0])
  } finally {
    busy = false
  }
}
function read(data) {
  return new Promise((resolve, reject) => {
    const w = new Worker('/worker.mjs', { type: 'module' })
    const timer = setTimeout(() => {
      stop()
      reject({ code: 'processing' })
    }, 35000)
    function stop() {
      clearTimeout(timer)
      w.terminate()
    }
    w.onmessage = ({ data }) => {
      stop()
      if (data.error) reject({ code: data.error })
      else resolve(hydrateScene(data.result.scene))
    }
    w.onerror = () => {
      stop()
      reject({ code: 'processing' })
    }
    w.postMessage({ action: 'load', data }, [data.buffer])
  })
}
async function open(slot) {
  if (loading) return
  loading = true
  $('areas').disabled = true
  $('welcome').hidden = true
  $('viewport').hidden = false
  $('viewport').dataset.ready = 'false'
  $('busy').hidden = false
  $('busy').textContent = t('working')
  try {
    $('home').href = (await (await get('return')).json()).href
    hostOrigin = new URL($('home').href).origin
    if (embedded) $('home').title = say('返回校园', 'Return to campus')
    const rows = await list()
    const item = slot ? rows.find((r) => r.slot === slot) : rows[0]
    refreshOptions(rows, item?.slot)
    if (!item)
      return status(
        rows.length
          ? say('该入口已关闭', 'Entrance closed')
          : say('还没有开放的作品', 'No works are open yet'),
        rows.length
          ? say('请选择另一份作品。', 'Choose another work.')
          : say('审核员接入作品后，即可从这里进入。', 'Visit once a work is connected.')
      )
    const response = await get(
      'world/' + item.slot + '/' + item.revision + '?lang=' + (zh ? 'zh' : 'en')
    )
    const linked = response.headers.get('X-Kit-Areas').split(',')
    const next = await read(new Uint8Array(await response.arrayBuffer()))
    if (!next.ok) throw { code: 'geometry' }
    active = linked
    if (!current(await list())) throw { code: 'conflict' }
    await view.set(next)
    scene = next
    url.searchParams.set('slot', item.slot)
    history.replaceState(null, '', url)
    document.title = item.title + ' · World'
    $('summary').textContent =
      say('已连接 ', 'Connected ') +
      linked.length +
      say(' 件作品 · ', ' works · ') +
      meters(next.walk.length)
    $('viewport').dataset.active = linked.join(',')
    $('viewport').dataset.ready = 'true'
    view.begin(true)
  } catch (e) {
    status(say('暂时无法进入', 'Cannot enter yet'), explain(e))
  } finally {
    loading = false
    if (embedded && hostOrigin) parent.postMessage('world-kit-ready', hostOrigin)
    $('areas').disabled = false
    $('busy').hidden = true
  }
}

const hooks = {
  surround: true,
  select(id) {
    view.fit(id)
  },
  start(state) {
    $('travel').lastElementChild.innerHTML = icon(state.paused ? 'play' : 'pause')
    $('travel').lastElementChild.setAttribute('aria-label', t('pause'))
    $('travel').lastElementChild.hidden = !state.auto
    $('walkHint').textContent = state.paused
      ? say('已暂停', 'Paused')
      : state.auto
        ? say('沿路前往作品 · 拖动自由探索', 'Guided walk · Drag to explore')
        : navigator.maxTouchPoints
          ? say('左侧移动 · 拖动环视', 'Move with the stick · Drag to look')
          : say('WASD 移动 · 拖动环视 · Esc 返回', 'WASD to move · Drag to look · Esc to return')
  },
  update(state, id) {
    $('where').textContent = scene?.parts.find((p) => p.id === id)?.name ?? ''
    $('progress').textContent =
      meters(state.distance) + (state.auto ? ' / ' + meters(scene.walk.length) : '')
    $('travel').dataset.visits = state.visits.join(',')
  },
  arrive() {
    $('walkHint').textContent = say(
      '已抵达 · 点右上角箭头原路返回',
      'Arrived · Use the arrows to walk back'
    )
    $('travel').lastElementChild.innerHTML = icon('swap')
    $('travel').lastElementChild.setAttribute('aria-label', t('reverse'))
  },
  blocked() {
    $('walkHint').textContent = t('blocked')
  },
  stop() {}
}
$('areas').onchange = () => open($('areas').value)
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]')
  if (!b || loading) return
  const action = b.dataset.do
  if (action === 'lang') {
    changeLanguage()
    location.reload()
    return
  }
  if (action === 'refresh') {
    void open($('areas').value || null)
    return
  }
  if (!scene) return
  if (action === 'exit') view.exit()
  if (action === 'pause') view.pause()
  if (action === 'auto' || action === 'reverse' || action === 'free')
    view.begin(action !== 'free', action === 'reverse')
  if (action === 'fit') view.fit()
  if (action === 'cut' || action === 'labels')
    b.setAttribute('aria-pressed', String(action === 'cut' ? view.toggle() : view.labelsToggle()))
  if (['plan', 'orbit', 'access'].includes(action)) view.view(action)
  if (action === 'zoomIn' || action === 'zoomOut') view.zoom(action === 'zoomIn' ? 1.23 : 0.81)
})
try {
  view = createView(hooks)
  await open(url.searchParams.get('slot'))
  setInterval(recheck, 2500)
  document.addEventListener('visibilitychange', recheck)
  window.addEventListener('pageshow', recheck)
} catch {
  status(t('noWebGL'))
}
