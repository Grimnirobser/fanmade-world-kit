// The display is an explicit local adaptation. Only the rendered frames
// enter the project, never the source video, sound track or media metadata.
export const formats =
  '.zip,.splat,.fbx,.glb,.gltf,.bin,.obj,.mtl,.stl,.ply,.off,.worldkit,.png,.jpg,.jpeg,.webp,.mp4,.webm,.mov'
export function mediaKind(file) {
  if (/\.(mp4|webm|mov)$/i.test(file.name)) return 'film'
  if (/\.(png|jpe?g|webp)$/i.test(file.name)) return 'image'
}
const invalid = () => Object.assign(Error(), { code: 'media' })
function until(video, event, act) {
  return new Promise((resolve, reject) => {
    function stop() {
      clearTimeout(timer)
      video.removeEventListener(event, ok)
      video.removeEventListener('error', bad)
    }
    function ok() {
      stop()
      resolve()
    }
    function bad() {
      stop()
      reject(invalid())
    }
    const timer = setTimeout(bad, 10000)
    video.addEventListener(event, ok)
    video.addEventListener('error', bad)
    act()
  })
}
export async function prepareMedia(file, start = 0, progress = () => {}) {
  const film = mediaKind(file) === 'film'
  if (!file.size || file.size > (film ? 128 : 24) * 1024 ** 2) throw { code: 'size' }
  const canvas = document.createElement('canvas')
  let frames, duration, url, video, bitmap
  try {
    if (film) {
      video = document.createElement('video')
      video.playsInline = true
      video.preload = 'auto'
      video.muted = true
      url = URL.createObjectURL(file)
      await until(video, 'loadeddata', () => {
        video.src = url
      })
      duration = video.duration
      if (
        !Number.isFinite(duration) ||
        duration <= 0 ||
        start < 0 ||
        start >= duration ||
        !video.videoWidth ||
        !video.videoHeight
      )
        throw invalid()
      const span = Math.min(8, duration - start)
      const count = Math.max(1, Math.ceil(span * 6))
      const columns = Math.min(6, count),
        rows = Math.ceil(count / columns)
      const ratio = Math.min(1, 512 / Math.max(video.videoWidth, video.videoHeight))
      const w = Math.max(4, Math.round(video.videoWidth * ratio)),
        h = Math.max(4, Math.round(video.videoHeight * ratio))
      canvas.width = w * columns
      canvas.height = h * rows
      const ctx = canvas.getContext('2d')
      frames = { count, columns, rows, fps: Math.min(30, count / span) }
      for (let i = 0; i < count; i++) {
        const t = start + (span * i) / count
        if (t !== video.currentTime)
          await until(video, 'seeked', () => {
            video.currentTime = t
          })
        ctx.drawImage(video, (i % columns) * w, Math.floor(i / columns) * h, w, h)
        progress(i + 1, count)
      }
    } else {
      bitmap = await createImageBitmap(file)
      const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    }
    const mimeType = film ? 'image/jpeg' : 'image/png'
    const blob = await new Promise((done) => canvas.toBlob(done, mimeType, 0.92))
    if (!blob) throw invalid()
    return {
      name: file.name,
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mimeType,
      frames,
      duration,
      start
    }
  } catch {
    throw invalid()
  } finally {
    if (video) {
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
    if (url) URL.revokeObjectURL(url)
    bitmap?.close()
    canvas.width = canvas.height = 1
  }
}
