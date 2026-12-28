import * as T from 'three'
import { OrbitControls } from '/vendor/OrbitControls.js'
import { RoomEnvironment } from '/vendor/RoomEnvironment.js'

const $ = (id) => document.getElementById(id)
const pi = Math.PI
const clamp = (x, min, max) => Math.min(max, Math.max(min, x))
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const vec = (x, y, z) => new T.Vector3(x, y, z)
const translate = (m, x, y, z) => m.position.set(x, y, z)
function release(group) {
  const resources = new Set()
  group.traverse((o) => {
    if (o.geometry) resources.add(o.geometry)
    if (o.material) {
      resources.add(o.material)
      for (const tex of Object.values(o.material)) if (tex?.isTexture) resources.add(tex)
    }
  })
  for (const item of resources) {
    item.image?.close?.()
    item.dispose()
  }
  group.clear()
}
function mask(grid, debug) {
  const { w, h, open, owner, solids } = grid
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d'),
    data = ctx.createImageData(w, h)
  for (let k = 0; k < open.length; k++) {
    const c = 4 * k
    if (debug) {
      if (!owner[k]) continue
      const shade = open[k] ? [38, 177, 143, 146] : solids[k] ? [222, 102, 70, 210] : [232, 168, 88, 132]
      data.data.set(shade, c)
    } else {
      data.data[c + 3] = solids[k] ? 220 : 0
    }
  }
  ctx.putImageData(data, 0, 0)
  let target = canvas
  if (!debug) {
    target = document.createElement('canvas')
    target.width = w
    target.height = h
    const out = target.getContext('2d')
    for (const [blur, gain] of [
      [1.3, 0.49],
      [4, 0.39]
    ]) {
      out.filter = 'blur(' + blur + 'px)'
      out.globalAlpha = gain
      out.drawImage(canvas, 0, 0)
    }
    const image = out.getImageData(0, 0, w, h)
    for (let i = 0; i < owner.length; i++) {
      if (!owner[i]) image.data[4 * i + 3] = 0
    }
    out.putImageData(image, 0, 0)
  }
  const texture = new T.CanvasTexture(target)
  texture.colorSpace = T.SRGBColorSpace
  if (debug) {
    texture.magFilter = T.NearestFilter
    texture.minFilter = T.NearestFilter
  }
  return texture
}
function floorOverlay(walk, debug) {
  const { grid, step } = walk,
    { w, h, left, top } = grid
  const layer = new T.Mesh(
    new T.PlaneGeometry(w * step, h * step),
    new T.MeshBasicMaterial({
      map: mask(grid, debug),
      transparent: true,
      depthWrite: false,
      opacity: debug ? 1 : 0.68
    })
  )
  layer.rotation.x = -pi / 2
  layer.renderOrder = debug ? 2 : 1
  translate(layer, left + (w * step) / 2, debug ? 0.035 : 0.017, top + (h * step) / 2)
  return layer
}
function beam(a, b, r, color, y = 0.055) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    length = Math.hypot(dx, dz)
  const line = new T.Mesh(new T.BoxGeometry(r, 0.014, length + r * 0.62), color)
  translate(line, (a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2)
  line.rotation.y = Math.atan2(dx, dz)
  line.renderOrder = 3
  return line
}
function pathLayer(scene) {
  const group = new T.Group()
  const color = new T.MeshBasicMaterial({ color: 0x087962 }),
    base = new T.MeshBasicMaterial({ color: 0xeefff6 })
  const path = scene.walk.route
  if (scene.ok && path.length > 1) {
    for (let i = 1; i < path.length; i++) {
      group.add(
        beam(path[i - 1], path[i], 0.143, base, 0.052),
        beam(path[i - 1], path[i], 0.083, color, 0.071)
      )
    }
    for (const p of [path[0], path.at(-1)]) {
      const disc = new T.Mesh(new T.CircleGeometry(0.258, 32), base),
        spot = new T.Mesh(new T.CircleGeometry(0.18, 32), color)
      disc.rotation.x = spot.rotation.x = -pi / 2
      translate(disc, p[0], 0.09, p[1])
      translate(spot, p[0], 0.104, p[1])
      group.add(spot, disc)
    }
  }
  const error = new T.MeshBasicMaterial({
    color: 0xee5638,
    transparent: true,
    opacity: 0.91,
    depthTest: false
  })
  const ok = new T.MeshBasicMaterial({ color: 0x13ae86 })
  for (const part of scene.parts)
    for (const marker of part.markers) {
      const [x, , z, yaw] = marker.frame
      const match = scene.seams.find(
        (q) => (q.from === part.id && q.exit === marker.id) || (q.to === part.id && q.entry === marker.id)
      )
      const bad =
        (match && !match.ok) ||
        scene.issues.some((i) => i.level === 'error' && i.part === part.id && i.portal === marker.id)
      if (!bad && (!match || match.to === part.id)) continue
      const ring = new T.Mesh(new T.RingGeometry(0.126, 0.207, 24), bad ? error : ok)
      ring.rotation.x = -pi / 2
      translate(ring, x, 0.122, z)
      group.add(ring)
      if (bad) {
        const half = marker.width / 2,
          h = marker.height
        for (const a of [-1, 1]) {
          const post = new T.Mesh(new T.BoxGeometry(0.068, h, 0.068), error)
          translate(post, x + a * half * Math.cos(yaw), h / 2, z - a * half * Math.sin(yaw))
          post.renderOrder = 4
          group.add(post)
        }
        const top = new T.Mesh(new T.BoxGeometry(marker.width + 0.07, 0.065, 0.065), error)
        top.rotation.y = yaw
        translate(top, x, h, z)
        top.renderOrder = 4
        group.add(top)
      }
    }
  return group
}

async function makeGroup(scene) {
  const group = new T.Group(),
    meshes = [],
    textures = new Set()
  try {
    for (const part of scene.parts) {
      const cache = new Map()
      async function tex(i, srgb) {
        const k = i + '-' + srgb
        if (!cache.has(k)) {
          const { bytes, mimeType, width, height } = part.model.images[i]
          const image = await createImageBitmap(new Blob([bytes], { type: mimeType }), {
            imageOrientation: 'none',
            premultiplyAlpha: 'none',
            colorSpaceConversion: 'none'
          })
          if (image.width !== width || image.height !== height) {
            image.close()
            throw Error('Texture size mismatch')
          }
          const t = new T.Texture(image)
          t.flipY = false
          t.needsUpdate = true
          t.anisotropy = 4
          t.wrapS = t.wrapT = T.RepeatWrapping
          if (srgb) t.colorSpace = T.SRGBColorSpace
          cache.set(k, t)
          textures.add(t)
        }
        return cache.get(k)
      }
      const manual = part.model.meshes.some((g) => g.cut)
      const { min, max } = part.bounds
      const ground = (max[0] - min[0]) * (max[2] - min[2])
      let ceiling = 0
      if (!manual)
        for (const { pos, index } of part.meshes)
          for (let i = 0; i < index.length; i += 3) {
            const a = index[i] * 3,
              b = index[i + 1] * 3,
              c = index[i + 2] * 3
            if (
              pos[a + 1] > 2.28 &&
              Math.abs(pos[a + 1] - pos[b + 1]) + Math.abs(pos[c + 1] - pos[a + 1]) < 0.04
            )
              ceiling +=
                Math.abs(
                  (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]) -
                    (pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a])
                ) / 2
          }
      for (const { pos, index, nor, uv, color, material, cut } of part.meshes) {
        const geometry = new T.BufferGeometry()
        geometry.setAttribute('position', new T.BufferAttribute(pos, 3))
        geometry.setIndex(new T.BufferAttribute(index, 1))
        if (nor) geometry.setAttribute('normal', new T.BufferAttribute(nor, 3))
        else geometry.computeVertexNormals()
        if (uv) geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
        if (color)
          geometry.setAttribute('color', new T.BufferAttribute(color, color.length / (pos.length / 3)))
        const m = part.model.materials[material],
          plane = new T.Plane(vec(0, -1, 0), 100000)
        const mat = new T.MeshStandardMaterial({
          color: new T.Color(...m.color.slice(0, 3)),
          emissive: new T.Color(...m.glow),
          metalness: m.metal,
          roughness: m.rough,
          side: m.double ? T.DoubleSide : T.FrontSide,
          transparent: m.alphaMode === 'BLEND',
          alphaTest: m.alphaMode === 'MASK' ? m.cutoff : 0,
          opacity: m.alphaMode === 'OPAQUE' ? 1 : m.color[3],
          vertexColors: !!color,
          clippingPlanes: [plane],
          clipShadows: true
        })
        const mesh = new T.Mesh(geometry, mat)
        mesh.castShadow = mesh.receiveShadow = true
        mesh.userData.space = part.id
        group.add(mesh)
        meshes.push({ mesh, part, plane, cut, clipTall: !manual && ceiling > ground * 0.21 })
        for (const [key, slot] of [
          ['map', 'map'],
          ['normal', 'normalMap'],
          ['orm', 'roughnessMap'],
          ['emissive', 'emissiveMap'],
          ['ao', 'aoMap']
        ])
          if (m[key] !== undefined) mat[slot] = await tex(m[key], key === 'map' || key === 'emissive')
        if (mat.roughnessMap) mat.metalnessMap = mat.roughnessMap
      }
    }
    return { group, meshes }
  } catch (error) {
    release(group)
    for (const t of textures) {
      t.image.close()
      t.dispose()
    }
    throw error
  }
}

export function createView(hooks) {
  const canvas = $('scene'),
    container = $('viewport')
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance'
  })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.localClippingEnabled = true
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  const world = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 660)
  // A reflection probe keeps metallic PBR imports readable without
  // contacting a remote environment service or shipping an HDR photo.
  const probe = new T.PMREMGenerator(renderer),
    interior = new RoomEnvironment()
  const target = probe.fromScene(interior, 0.04)
  interior.dispose()
  probe.dispose()
  world.environment = target.texture
  world.environmentIntensity = 0.24
  const player = new T.PerspectiveCamera(68, 1, 0.03, 320)
  player.rotation.order = 'YXZ'
  const controls = new OrbitControls(camera, canvas)
  controls.maxPolarAngle = pi * 0.465
  controls.minPolarAngle = 0.0005
  controls.enableDamping = false
  controls.minZoom = 0.22
  controls.maxZoom = 14
  const sun = new T.DirectionalLight(0xfff2d9, 2.03)
  sun.castShadow = true
  const limit = renderer.capabilities.maxTextureSize
  sun.shadow.mapSize.setScalar(Math.min(limit, 2048))
  sun.shadow.bias = -0.00026
  sun.shadow.normalBias = 0.028
  sun.shadow.radius = 2.8
  world.add(sun, sun.target, new T.HemisphereLight(0xfffcf4, 0xbdced4, 1.68))
  const fill = new T.DirectionalLight(0xd5ebff, 0.53)
  fill.position.set(1, 2, -4)
  world.add(fill)
  const decor = new T.Group(),
    stage = new T.Group()
  world.add(decor, stage)
  const plane = new T.Mesh(new T.PlaneGeometry(500, 500), new T.ShadowMaterial({ opacity: 0.2 }))
  plane.rotation.x = -pi / 2
  plane.position.y = -0.235
  plane.receiveShadow = true
  decor.add(plane)
  const graph = new T.GridHelper(270, 270, 0xbfcfc8, 0xbfcfc8)
  graph.position.y = -0.23
  graph.material.transparent = true
  graph.material.opacity = 0.43
  graph.material.depthWrite = false
  decor.add(graph)
  let scene,
    meshes = [],
    labels = [],
    path,
    access,
    mode = 'orbit',
    cutaway = true,
    markers = true
  let focus = null,
    width = 0,
    height = 0,
    dirty = true,
    travel = null,
    freelook = null,
    pressed = null
  const keys = new Set(),
    joy = [0, 0]
  const ray = new T.Raycaster()
  const request = () => {
    dirty = true
  }
  controls.addEventListener('change', request)
  function clip() {
    const dir = camera.position.clone().sub(controls.target).normalize()
    let changed = false
    for (const { mesh, part, plane, cut, clipTall } of meshes) {
      const old = plane.constant
      plane.constant = 100000
      if (!travel && (cutaway || mode !== 'orbit')) {
        if (cut === 'roof') plane.constant = -100
        else if (mode === 'access') plane.constant = 0.17
        else if (mode === 'plan') plane.constant = 1.64
        else if (cut) {
          const yaw = part.pose[3] + { north: 0, south: pi, east: -pi / 2, west: pi / 2 }[cut]
          if (dir.x * Math.sin(yaw) + dir.z * Math.cos(yaw) < -0.03) plane.constant = 0.36
        } else if (clipTall) plane.constant = 2.23
      }
      if (old !== plane.constant) changed = true
      mesh.visible = plane.constant !== -100
    }
    if (changed) renderer.shadowMap.needsUpdate = true
    if (path) path.visible = !travel
    if (access) access.visible = !travel && mode === 'access'
    decor.visible = !travel
  }
  function pinLayout() {
    $('pins').hidden = !markers || !!travel
    if (!markers || travel) return
    const used = []
    for (const { point, element } of labels) {
      const q = point.clone().project(camera)
      const x = Math.round(((q.x + 1) * width) / 2),
        y = Math.round(((1 - q.y) * height) / 2 - 22)
      const tiny = width < 580
      element.querySelector('span').hidden = tiny
      const w = tiny ? 34 : element.offsetWidth || 122
      element.hidden =
        x < w / 2 + 6 ||
        x > width - w / 2 - 6 ||
        y < 90 ||
        y > height - 70 ||
        used.some((v) => Math.abs(v.y - y) < 36 && Math.abs(v.x - x) < (v.w + w) / 2 + 6)
      if (element.hidden) continue
      used.push({ x, y, w })
      element.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-100%)'
    }
    const pixels = (width * camera.zoom) / (camera.right - camera.left)
    const metres = [0.25, 0.5, 1, 2, 5, 10, 20].find((n) => n * pixels > 40) ?? 50
    $('scale').firstElementChild.textContent = metres + ' m'
    $('scale').lastElementChild.style.width = pixels * metres + 'px'
  }
  function fit(id = null) {
    if (!scene || !width || !height) return
    focus = id
    const piece = scene.parts.find((p) => p.id === id)
    const { min, max } = piece?.bounds ?? scene
    const centre = vec((min[0] + max[0]) / 2, 0.92, (min[2] + max[2]) / 2)
    const portrait =
      width / height < 0.83 && !piece && scene.max[0] - scene.min[0] > scene.max[2] - scene.min[2]
    const dir =
      mode === 'orbit'
        ? portrait
          ? vec(1.6, 2.32, -0.225)
          : vec(0.58, 0.93, 1)
        : portrait
          ? vec(0.0008, 1, 0)
          : vec(0, 1, 0.0008)
    controls.target.copy(centre)
    camera.position.copy(dir.normalize().multiplyScalar(240)).add(centre)
    camera.zoom = 1
    camera.lookAt(centre)
    camera.updateMatrixWorld()
    const pts = []
    for (const x of [min[0], max[0]])
      for (const z of [min[2], max[2]])
        for (const y of [0, Math.min(4.1, max[1])]) {
          pts.push(vec(x, y, z).applyMatrix4(camera.matrixWorldInverse))
        }
    const dx = Math.max(...pts.map((p) => Math.abs(p.x))) * 2
    const dy = Math.max(...pts.map((p) => Math.abs(p.y))) * 2
    const aspect = width / height
    const extent = Math.max(
      dx / (width < 570 ? 0.9 : 0.87),
      (dy * aspect) / Math.max(0.42, 1 - 178 / height),
      3
    )
    camera.left = -extent / 2
    camera.right = extent / 2
    camera.top = extent / aspect / 2
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    controls.enableRotate = mode === 'orbit'
    controls.update()
    request()
  }
  function resize() {
    const w = container.clientWidth,
      h = container.clientHeight
    if (!w || !h || (w === width && h === height)) return
    width = w
    height = h
    renderer.setSize(w, h, false)
    player.aspect = w / h
    player.updateProjectionMatrix()
    fit(focus)
    request()
  }
  new ResizeObserver(resize).observe(container)
  resize()
  async function set(next, reset = true) {
    const data = await makeGroup(next)
    if (travel) exit()
    const draw = floorOverlay(next.walk, false),
      layer = floorOverlay(next.walk, true)
    release(stage)
    scene = next
    meshes = data.meshes
    access = layer
    path = pathLayer(scene)
    stage.add(data.group, draw, layer, path)
    $('pins').replaceChildren()
    labels = scene.parts.map((p, i) => {
      const { min, max } = p.bounds
      const element = document.createElement('button'),
        b = document.createElement('b'),
        name = document.createElement('span')
      b.textContent = String(i + 1).padStart(2, '0')
      name.textContent = p.name
      element.className = 'pin'
      element.title = p.name
      element.setAttribute('aria-label', p.name)
      element.onclick = () => hooks.select(p.id)
      element.append(b, name)
      $('pins').append(element)
      return { element, point: vec((min[0] + max[0]) / 2, 1.65, (min[2] + max[2]) / 2) }
    })
    const { min, max } = scene
    const span = Math.max(max[0] - min[0], max[2] - min[2], 6)
    sun.target.position.set((min[0] + max[0]) / 2, 0, (min[2] + max[2]) / 2)
    sun.position.copy(sun.target.position).add(vec(-0.46, 1, 0.56).multiplyScalar(span))
    Object.assign(sun.shadow.camera, {
      left: -span * 0.85,
      right: span * 0.85,
      top: span * 0.85,
      bottom: -span * 0.85,
      near: 0.05,
      far: span * 3
    })
    sun.shadow.camera.updateProjectionMatrix()
    renderer.shadowMap.needsUpdate = true
    if (reset) fit()
    request()
  }
  function view(k) {
    if (travel) exit()
    mode = k
    fit()
    for (const button of document.querySelectorAll('.views button'))
      button.setAttribute('aria-pressed', String(button.dataset.do === mode))
  }
  function zoom(value) {
    camera.zoom = clamp(camera.zoom * value, 0.22, 14)
    camera.updateProjectionMatrix()
    request()
  }
  function labelsToggle() {
    markers = !markers
    request()
    return markers
  }
  function toggle() {
    if (mode !== 'orbit') view('orbit')
    cutaway = !cutaway
    request()
    return cutaway
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (travel) {
      freelook = { id: e.pointerId, x: e.clientX, y: e.clientY }
      canvas.setPointerCapture(e.pointerId)
    } else pressed = [e.clientX, e.clientY]
  })
  canvas.addEventListener('pointermove', (e) => {
    if (travel && freelook?.id === e.pointerId) {
      const dx = e.clientX - freelook.x,
        dy = e.clientY - freelook.y
      if (Math.abs(dx) + Math.abs(dy) > 1) manual()
      player.rotation.y -= dx * 0.004
      player.rotation.x = clamp(player.rotation.x - dy * 0.004, -1.34, 1.34)
      freelook.x = e.clientX
      freelook.y = e.clientY
      request()
    }
  })
  canvas.addEventListener('pointerup', (e) => {
    if (travel) {
      freelook = null
      return
    }
    if (!pressed || Math.hypot(pressed[0] - e.clientX, pressed[1] - e.clientY) > 4 || e.button !== 0)
      return
    const box = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new T.Vector2(((e.clientX - box.left) * 2) / width - 1, 1 - ((e.clientY - box.top) * 2) / height),
      camera
    )
    const hit = ray
      .intersectObjects(
        meshes.map((m) => m.mesh),
        false
      )
      .find((q) => q.object.visible && q.object.material.clippingPlanes[0].distanceToPoint(q.point) >= 0)
    if (hit) hooks.select(hit.object.userData.space, hit.point.toArray())
  })
  canvas.addEventListener('pointercancel', () => {
    pressed = null
    freelook = null
  })
  function exit() {
    if (!travel) return
    const was = travel
    travel = null
    keys.clear()
    joy.fill(0)
    freelook = null
    controls.enabled = true
    document.body.classList.remove('immersive')
    $('travel').hidden = $('stick').hidden = $('walkHint').hidden = true
    $('travel').dataset.state = 'closed'
    world.background = null
    world.fog = null
    hooks.stop(was)
    resize()
    request()
  }
  function begin(auto = true, reverse = false) {
    if (!scene?.ok || scene.walk.route.length < 2) return
    const points = scene.walk.route.slice()
    if (reverse) points.reverse()
    const [[x, z], [a, b]] = points
    controls.enabled = false
    player.position.set(x, 1.62, z)
    player.rotation.set(-0.085, Math.atan2(x - a, z - b), 0, 'YXZ')
    document.body.classList.remove('menu')
    $('veil').hidden = true
    document.body.classList.add('immersive')
    $('travel').hidden = false
    $('stick').hidden = !matchMedia('(pointer:coarse)').matches && !navigator.maxTouchPoints
    $('walkHint').hidden = false
    world.background = new T.Color(0xd7e8ee)
    world.fog = new T.FogExp2(0xd7e8ee, 0.012)
    travel = {
      auto,
      reverse,
      paused: false,
      points,
      index: 1,
      distance: 0,
      elapsed: 0,
      wallTime: 0,
      frames: 0,
      visits: [],
      done: false
    }
    $('travel').dataset.state = auto ? 'walking' : 'free'
    hooks.start(travel)
    resize()
    request()
  }
  function manual() {
    if (!travel?.auto) return
    travel.auto = false
    travel.paused = false
    $('travel').dataset.state = 'free'
    hooks.start(travel)
  }
  function pause() {
    if (!travel) return
    if (travel.done) return begin(true, !travel.reverse)
    if (!travel.auto) return exit()
    travel.paused = !travel.paused
    $('travel').dataset.state = travel.paused ? 'paused' : 'walking'
    hooks.start(travel)
  }
  const moveKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft']
  window.addEventListener('keydown', (e) => {
    if (!travel) return
    if (e.code === 'Escape') {
      exit()
      return
    }
    if (e.code === 'Space' && travel.auto) {
      e.preventDefault()
      if (!e.repeat) pause()
      return
    }
    if (!moveKeys.includes(e.code)) return
    manual()
    keys.add(e.code)
    e.preventDefault()
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  const stick = $('stick')
  let stickID = null
  function resetStick() {
    stickID = null
    joy.fill(0)
    stick.firstElementChild.style.transform = 'none'
  }
  function updateStick(e) {
    if (stickID !== e.pointerId) return
    const rect = stick.getBoundingClientRect()
    const x = e.clientX - rect.left - rect.width / 2,
      y = e.clientY - rect.top - rect.height / 2
    const mag = Math.max(30, Math.hypot(x, y))
    joy[0] = x / mag
    joy[1] = -y / mag
    stick.firstElementChild.style.transform = 'translate(' + joy[0] * 30 + 'px,' + -joy[1] * 30 + 'px)'
  }
  stick.addEventListener('pointerdown', (e) => {
    manual()
    stickID = e.pointerId
    stick.setPointerCapture(stickID)
    updateStick(e)
  })
  stick.addEventListener('pointermove', updateStick)
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    stick.addEventListener(event, resetStick)
  window.addEventListener('blur', () => {
    keys.clear()
    resetStick()
    freelook = null
  })
  function walk(dt, wallTime) {
    if (travel.paused || !dt || (travel.done && travel.auto)) return
    travel.wallTime += wallTime
    const { position: p, rotation: r } = player
    const { points, index } = travel
    const old = [p.x, p.z]
    function move(x, z) {
      if (!scene.walk.canTravel([p.x, p.z], [x, z])) return false
      p.x = x
      p.z = z
      return true
    }
    if (travel.auto && !travel.done) {
      const next = points[index]
      const dx = next[0] - p.x,
        dz = next[1] - p.z,
        dist = Math.hypot(dx, dz)
      if (dist < 1e-9) {
        if (++travel.index >= points.length) {
          travel.done = true
          $('travel').dataset.state = 'passed'
          hooks.arrive(travel)
        }
      } else {
        const angle = turn(Math.atan2(-dx, -dz) - r.y)
        r.y += clamp(angle * (1 - Math.exp(-dt * 11)), -dt * 3.4, dt * 3.4)
        const ratio = Math.min(1, (2.05 * dt) / dist)
        if (
          Math.abs(angle) < 0.38 &&
          !move(ratio === 1 ? next[0] : p.x + dx * ratio, ratio === 1 ? next[1] : p.z + dz * ratio)
        ) {
          travel.paused = true
          $('travel').dataset.state = 'blocked'
          hooks.blocked()
        }
      }
    } else if (!travel.auto) {
      const forward =
        +(keys.has('KeyW') || keys.has('ArrowUp')) - +(keys.has('KeyS') || keys.has('ArrowDown')) + joy[1]
      const right = +keys.has('KeyD') - +keys.has('KeyA') + joy[0]
      r.y += dt * 2 * (+keys.has('ArrowLeft') - +keys.has('ArrowRight'))
      const speed = (dt * 2.45) / Math.max(1, Math.hypot(forward, right))
      const u = speed * (Math.cos(r.y) * right - Math.sin(r.y) * forward),
        v = speed * (-Math.sin(r.y) * right - Math.cos(r.y) * forward)
      if (!move(p.x + u, p.z + v)) {
        move(p.x + u, p.z)
        move(p.x, p.z + v)
      }
    }
    const id = scene.walk.roomAt(p.x, p.z)
    if (travel.visits.at(-1) !== id) travel.visits.push(id)
    travel.distance += Math.hypot(p.x - old[0], p.z - old[1])
    travel.frames++
    travel.elapsed += dt
    hooks.update(travel, id, p)
    if (!travel.done || !travel.auto) request()
  }
  let previous = 0
  document.addEventListener('visibilitychange', () => {
    previous = 0
  })
  function frame(now) {
    const elapsed = previous ? (now - previous) / 1000 : 0,
      dt = clamp(elapsed, 0, 0.05)
    previous = now
    if (!document.hidden && scene) {
      if (travel) walk(dt, elapsed)
      if (dirty) {
        dirty = false
        clip()
        camera.updateMatrixWorld()
        pinLayout()
        renderer.render(world, travel ? player : camera)
      }
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  return {
    set,
    view,
    fit,
    zoom,
    toggle,
    labelsToggle,
    begin,
    exit,
    pause,
    get walking() {
      return !!travel
    }
  }
}
