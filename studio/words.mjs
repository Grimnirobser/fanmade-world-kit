const words = {
  menu: ['展开或收起空间列表', 'Toggle spaces'],
  undo: ['撤销', 'Undo'],
  redo: ['重做', 'Redo'],
  open: ['打开', 'Open'],
  export: ['导出', 'Export'],
  submit: ['提交审核', 'Submit'],
  lang: ['English', '简体中文'],
  spaces: ['空间', 'Spaces'],
  checks: ['检查', 'Checks'],
  links: ['空间连接', 'Connections'],
  auto: ['自动试走', 'Test walk'],
  free: ['自由漫游', 'Explore'],
  reverse: ['反向试走', 'Walk back'],
  orbit: ['立体', '3D'],
  plan: ['俯视', 'Plan'],
  access: ['通行', 'Access'],
  zoomIn: ['放大', 'Zoom in'],
  zoomOut: ['缩小', 'Zoom out'],
  cut: ['切换剖视', 'Toggle cutaway'],
  fit: ['显示全部', 'Fit all'],
  labels: ['空间名称', 'Labels'],
  exit: ['退出漫游', 'Exit walk'],
  pause: ['暂停或继续', 'Pause or resume'],
  inbox: ['我的投稿', 'My submissions'],
  review: ['审核队列', 'Review queue'],
  drop: ['松开以导入文件', 'Drop a scene or media'],
  help: ['帮助', 'Help'],
  close: ['关闭', 'Close'],
  add: ['加空间', 'Add space'],
  import: ['导入场景', 'Import scene'],
  'auto-north': ['北侧通道', 'North opening'],
  'auto-south': ['南侧通道', 'South opening'],
  'auto-west': ['西侧通道', 'West opening'],
  'auto-east': ['东侧通道', 'East opening'],
  entry: ['入口', 'Entrance'],
  unshared: ['作者尚未授权展示。', 'The author has not granted display permission.'],
  external: [
    '只使用选中的本地文件，请将联网素材改为本地相对路径。',
    'Choose only local files. Replace remote links with relative paths.'
  ],
  fbx: [
    '请使用二进制 FBX 和本地贴图，也可以从建模工具导出 GLB。',
    'Use binary FBX with local images, or export a GLB from your modelling tool.'
  ],
  archive: [
    '请选择只含一个场景的普通未加密 ZIP。',
    'Choose a standard ZIP with one scene and no password.'
  ],
  compression: [
    '压缩的网格无效，请重新导出。',
    'Compressed geometry could not be decoded. Re-export the model.'
  ],
  batch: [
    '未能接通全部作品。请单独检查这份作品的入口、通行和资源余量。',
    'Could not connect all works. Check this scene’s openings, walking path and resource use.'
  ],
  bundle: [
    '选一个模型和配套文件，或单选一张图、一段视频。',
    'Select one model with its files, or one photo or video.'
  ],
  resources: [
    '缺少配套文件，请同时选择模型、材质、贴图和二进制数据。',
    'Include the model, materials, images and binary buffers together.'
  ],
  points: [
    '仅包含点。请导出有面的模型，或用图像做展示。',
    'Points only. Export mesh faces or use an image exhibit.'
  ],
  media: [
    '无法读取画面。请检查时段，或换成本机可播放的文件。',
    'Check the timestamp or choose a locally decodable file.'
  ],
  axis: ['已有门位，请先在源工程校正朝上方向。', 'Reorient the source before adding upright markers.'],
  day: ['日间', 'Day'],
  evening: ['黄昏', 'Dusk'],
  night: ['夜间', 'Night'],
  north: ['北门', 'North'],
  south: ['南门', 'South'],
  west: ['西门', 'West'],
  east: ['东门', 'East'],
  pending: ['待审核', 'Pending'],
  returned: ['已退回', 'Returned'],
  accepted: ['审核通过', 'Accepted'],
  withdrawn: ['已撤回', 'Withdrawn'],
  working: ['正在核对模型与通道…', 'Checking geometry and passages…'],
  save: ['保存', 'Save'],
  cancel: ['取消', 'Cancel'],
  walk: ['校园步道', 'Courtyard walk'],
  hall: ['教学楼门厅', 'Entrance hall'],
  passage: ['玻璃连廊', 'Gallery'],
  class: ['研讨教室', 'Classroom'],
  noWebGL: [
    '三维视窗无法启动，请开启浏览器图形加速。',
    'Unable to start 3D. Enable hardware acceleration.'
  ],
  offline: ['本机服务离线，可继续编辑和导出。', 'Local server offline. Editing and export still work.'],
  demo: ['校园开放日', 'Campus open day'],
  markers: ['缺少入口标记，请添加门位。', 'Add doorway markers to this space.'],
  blocked: [
    '入口被网格挡住，请检查墙体和门楣。',
    'Geometry blocks this doorway. Check the wall and lintel.'
  ],
  landing: ['门槛或入口内侧缺地板。', 'Missing floor at or behind the threshold.'],
  interior: [
    '门位落在地板内部，请移到空间边界。',
    'The marker is inside the floor. Move it to the boundary.'
  ],
  floor: [
    '没有测到水平地板，检查地面标高和面朝向。',
    'No level floor detected. Check elevation and face direction.'
  ],
  area: ['可站立区域不足。', 'Too little standing room.'],
  seam: ['门槛两侧无法连续通过。', 'Cannot walk across this threshold.'],
  scale: ['门宽或高度超出平层通行范围。', 'Door dimensions are outside the walking range.'],
  level: [
    '入口标高不一致，目前只支持平层。',
    'Floor heights differ. This editor supports level layouts.'
  ],
  overlap: ['两处地板占据同一位置，请换一对入口。', 'Floors overlap. Try different doorways.'],
  island: ['尚未连入起点所在的区域。', 'Not connected to the first space.'],
  disconnected: ['入口之间没有可走的路线。', 'No walkable route between doors.'],
  partial: [
    '当前只能到达部分地面。检查断差、台阶和隔墙。',
    'Only part of this surface is reachable. Check drops, steps and barriers.'
  ],
  partition: ['内部通道被分隔，中心区域不可达。', 'The central area is cut off from the entrance.'],
  route: ['无可用路线。', 'No usable route.'],
  missing: ['连接引用了不存在的门位。', 'A connection refers to a missing doorway.'],
  width: ['门洞净宽不一致', 'Clear widths differ'],
  height: ['门洞净高不一致', 'Clear heights differ'],
  yaw: ['朝向不一致', 'Orientation mismatch'],
  horizontal: ['闭环水平偏差', 'Horizontal loop drift'],
  vertical: ['闭环高度偏差', 'Vertical loop drift'],
  visual: [
    '未检测到贴图，请人工核对材质与细节。',
    'No image textures. Inspect colours and detail manually.'
  ],
  tall: ['单层高度超过 15 米，请核对比例。', 'Height exceeds 15 m. Verify scale.'],
  mobile: ['建议在目标设备上复测载入和帧率。', 'Check loading and frame rate on target devices.'],
  occupied: ['这个门位已经使用。', 'Doorway already used.'],
  linksError: ['连接无效。', 'Invalid connection.'],
  identity: ['空间名称或编号有误。', 'Check space name and ID.'],
  project: ['工程格式无效，最多支持 12 个空间。', 'Invalid project. Use up to 12 spaces.'],
  invalid: ['请核对文件、门位标记和输入内容。', 'Check the file, doorway markers and form values.'],
  image: ['需要内嵌的 PNG 或 JPEG。', 'Use embedded PNG or JPEG images.'],
  textures: ['贴图数量超限。', 'Too many textures.'],
  pixels: ['贴图尺寸或总像素超限。', 'Texture pixel budget exceeded.'],
  encoding: ['模型编码有误。', 'Invalid model encoding.'],
  size: ['文件或空间尺寸超限。', 'Check file size or space dimensions.'],
  buffer: ['模型缺少内嵌缓冲区。', 'Missing embedded geometry buffer.'],
  empty: ['没有三角网格，只有标记不能试走。', 'No triangles found. Markers alone cannot be walked.'],
  unsupported: [
    '请烘焙为带贴图的静态模型。骨骼、形变和未识别的扩展需要先在源工程处理。',
    'Bake skins, morphs and unsupported extensions to a static mesh with textures.'
  ],
  geometry: ['模型或通行检查失败。', 'Geometry or walk check failed.'],
  budget: [
    '模型超出预算，请简化网格或贴图。',
    'Model exceeds the budget. Simplify geometry or textures.'
  ],
  extent: ['场景范围过大，请核对米制比例。', 'Scene too large. Check the scale in metres.'],
  complex: ['网格过于密集，请简化后再试。', 'Reduce overlapping or very dense geometry.'],
  processing: ['处理未完成，请简化模型后重试。', 'Processing failed. Simplify and retry.'],
  actor: ['请重新打开工作台。', 'Reopen the studio.'],
  ticket: ['审核入口已失效，请重新启动审核端。', 'Review link expired. Restart the review server.'],
  forbidden: ['当前身份没有操作权限。', 'This session cannot perform that action.'],
  confirm: ['请先确认。', 'Confirm to continue.'],
  conflict: ['状态已变，请重新加载记录。', 'State changed. Reload the list.'],
  not_found: ['找不到该投稿。', 'Submission not found.'],
  too_large: ['工程超过 48 MiB。', 'Project exceeds 48 MiB.'],
  corrupt: ['文件校验失败。', 'Integrity check failed.'],
  consent: ['请先核对授权。', 'Confirm your rights to submit.'],
  busy: ['正在处理另一个工程，请稍后再试。', 'Another project is processing. Try again soon.'],
  capacity: ['本机收件箱已满。', 'Local inbox is full.'],
  server: ['服务未能完成请求。', 'Server could not complete this request.']
}
const original = new URL(location.href).searchParams.get('lang')
const language = original || localStorage.getItem('kit-language') || navigator.language
export let zh = language.toLowerCase().startsWith('zh')
export const say = (cn, en) => (zh ? cn : en)
export const t = (key) => (Object.hasOwn(words, key) ? words[key][zh ? 0 : 1] : key)
export const explain = (error) =>
  Object.hasOwn(words, error?.code) ? t(error.code) : error?.message || t('invalid')
export function changeLanguage() {
  zh = !zh
  localStorage.setItem('kit-language', zh ? 'zh' : 'en')
  const url = new URL(location.href)
  url.searchParams.set('lang', zh ? 'zh' : 'en')
  history.replaceState(null, '', url)
}
