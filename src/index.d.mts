/** All lengths in metres, all angles in radians. +Y up, +Z into a doorway. */
export type Vec3 = [number, number, number]
export type Frame = [number, number, number, number]
export type Point = [number, number]
export interface Marker {
  id: string
  frame: Frame
  width: number
  height: number
}
export interface DoorTable {
  format: 'world-openings/1'
  place: string
  revision: string
  openings: Marker[]
}
export interface Link {
  from: string
  exit: string
  to: string
  entry: string
}
export interface Issue {
  level: 'error' | 'warning' | 'notice'
  code: string
  part?: string
  portal?: string
  value?: number
}
export interface Totals {
  points?: number
  triangles: number
  vertices: number
  draws: number
  textures: number
  pixels: number
}
export interface Bounds extends Totals {
  min: Vec3
  max: Vec3
}
export interface GaussianData {
  dc: Float32Array
  rotation: Float32Array
  scale: Float32Array
  opacity: Float32Array
  colorSpace: 'srgb_rec709_display' | 'lin_rec709_display'
}
export type Lighting = 'day' | 'evening' | 'night'
export type PhysicalMap =
  | 'clearcoatMap'
  | 'clearcoatRoughnessMap'
  | 'clearcoatNormalMap'
  | 'transmissionMap'
  | 'thicknessMap'
  | 'specularIntensityMap'
  | 'specularColorMap'
  | 'sheenColorMap'
  | 'sheenRoughnessMap'
  | 'iridescenceMap'
  | 'iridescenceThicknessMap'
export type TextureRole = 'map' | 'normal' | 'orm' | 'emissive' | 'ao' | PhysicalMap
export interface Frames {
  columns: number
  rows: number
  count: number
  fps: number
}
export interface Mesh {
  mode?: 0
  splat?: GaussianData
  pos: Float32Array
  nor?: Float32Array
  uv?: Float32Array
  uv1?: Float32Array
  color?: Float32Array
  index: Uint32Array
  material: number
  cut?: 'north' | 'south' | 'west' | 'east' | 'roof'
}
export interface Material extends Partial<Record<PhysicalMap, number>> {
  physical?: Record<string, number | Vec3>
  channels?: Partial<Record<TextureRole, 0 | 1>>
  color: [number, number, number, number]
  glow: Vec3
  rough: number
  metal: number
  double: boolean
  alphaMode: 'OPAQUE' | 'MASK' | 'BLEND'
  cutoff: number
  unlit?: boolean
  strength?: number
  frames?: Frames
  normalScale?: number
  occlusionStrength?: number
  samplers?: Partial<
    Record<TextureRole, { wrapS: number; wrapT: number; magFilter: number; minFilter: number }>
  >
  transforms?: Partial<Record<TextureRole, { offset: Point; scale: Point; rotation: number }>>
  map?: number
  orm?: number
  normal?: number
  emissive?: number
  ao?: number
}
export interface EmbeddedImage {
  bytes: Uint8Array
  width: number
  height: number
  mimeType: 'image/png' | 'image/jpeg'
}
export interface Model {
  look?: Lighting
  terrain?: boolean
  missingMaterial?: boolean
  higherBands?: boolean
  meshes: Mesh[]
  materials: Material[]
  markers: Marker[]
  images: EmbeddedImage[]
  stats: Bounds
}
export interface Space {
  id: string
  name: string
  model: Model
}
export interface Project {
  format: 'world-kit/1'
  title: string
  parts: Space[]
  links: Link[]
}
export interface Placement extends Space {
  pose: Frame
  meshes: Mesh[]
  markers: (Marker & { linked: boolean })[]
  bounds: Bounds
}
export interface Seam extends Link {
  ok: boolean
  width: number
  p: Frame
  q: Frame
  diff: Record<keyof typeof limits, number>
}
export interface Layout {
  parts: Placement[]
  stats: Totals & { markers: number }
  seams: Seam[]
  issues: Issue[]
  min: Vec3
  max: Vec3
}
export interface WalkGrid {
  open: Uint8Array
  owner: Uint8Array
  solids: Uint8Array
  w: number
  h: number
  left: number
  top: number
  elevation?: Float32Array
  axisX?: Float64Array
  axisZ?: Float64Array
  coord(index: number): Point
  cell(x: number, z: number): number
}
export interface Walk {
  step: number
  radius: number
  head: number
  area: number
  length: number
  spawn?: Point
  route: Point[]
  grid: WalkGrid
  groundAt?(x: number, z: number): number
  roomAt(x: number, z: number): string | undefined
  canTravel(a: Point, b: Point): boolean
}
export interface Assembly extends Layout {
  ok: boolean
  parts: (Placement & { area: number })[]
  walk: Walk
}
export type Kind = 'walk' | 'building' | 'hall' | 'passage' | 'class'
export type Source = Uint8Array | ArrayBuffer
export class KitError extends Error {
  readonly code: string
  constructor(code: string, message: string)
}
export const templates: Readonly<Record<Kind, { size: Point; min: Point; cn: string; label: string }>>
export const budgets: Readonly<
  Record<
    | 'file'
    | 'triangles'
    | 'points'
    | 'vertices'
    | 'draws'
    | 'images'
    | 'pixels'
    | 'markers'
    | 'parts'
    | 'project',
    number
  >
>
export const limits: Readonly<Record<'horizontal' | 'vertical' | 'width' | 'height' | 'yaw', number>>
export function checkOpenings(
  reference: DoorTable,
  candidate: DoorTable
): {
  ok: boolean
  count: number
  horizontal: number
  issues: { ids: string[]; measure: keyof typeof limits; value: number; limit: number }[]
}
export function readMarkers(bytes: Source): Marker[]
export function templateGLB(kind: Kind, options?: { size?: Point; opening?: Point }): Uint8Array
export function decodeModel(bytes: Source): Model
export function encodeModel(model: Model): Uint8Array
export function space(id: string, name: string, bytes: Source): Space
export function withMarkers(part: Space, markers: Marker[]): Space
export function createProject(title: string, first: Space): Project
export function sampleProject(zh?: boolean): Project
export function available(project: Project): { part: string; door: Marker }[]
export function candidates(
  project: Project,
  incoming: Space,
  preferred?: string
): (Omit<Link, 'to'> & { rank: number })[]
export function addSpace(project: Project, part: Space, connection?: Omit<Link, 'to'>): Project
export function removeSpace(project: Project, id: string): Project
export function layout(project: Project): Layout
export function assemble(project: Project): Assembly
export function exportGLB(scene: Assembly): Uint8Array
export function saveProject(project: Project): Uint8Array
export function openProject(bytes: Source): Project
export function worldPoint(pose: Frame, point: Frame | Vec3): Frame
export function localPoint(pose: Frame, point: Frame | Vec3): Frame
export function summary(scene: Assembly): Pick<Assembly, 'ok' | 'stats' | 'issues' | 'seams'> & {
  spaces: { id: string; name: string; pose: Frame; markers: Placement['markers']; area: number }[]
  walk: { length: number; area: number; waypoints: Point[] }
}

export interface LocalFile {
  name: string
  data: Source
}
export interface Screen {
  name: string
  bytes: Uint8Array
  mimeType: 'image/jpeg' | 'image/png'
  frames?: Frames
}
export interface OpeningOptions {
  width?: number
  height?: number
}
export interface CutOptions extends OpeningOptions {
  side?: 'north' | 'south' | 'east' | 'west'
  offset?: number
  depth?: number
}
export interface ImportOptions extends CutOptions {
  zh?: boolean
  id?: string
  name?: string
  mode?: 'auto' | 'original' | 'repair' | 'exhibit' | 'district' | 'doorway'
  up?: 'X' | 'Y' | 'Z'
  scale?: number
  size?: number
  center?: Point
  terrain?: boolean
  media?: Screen
}
export interface ImportInfo {
  files?: number
  connections?: Pair[]
  format: string
  mode: 'original' | 'screen' | 'project' | 'district' | 'exhibit' | 'cloud' | 'doorway'
  notices: string[]
  ready: boolean
  ok: boolean
  errors: (Partial<Issue> & { code: string })[]
  original?: Bounds
  stats?: Totals & { markers: number }
  frame?: Frame
  detected?: number
  size?: number
  area?: number
  length?: number
  factor?: number
  scale: number
  sourceScale?: number
  up: 'X' | 'Y' | 'Z'
}
export type ImportResult = { project: Project | null; info: ImportInfo }
export interface Pair extends Link {
  bridge?: number
  zh?: boolean
}
export interface JoinOptions {
  preferred?: string
  source?: string
  target?: string
  mode?: 'auto' | 'direct' | 'bridge'
  zh?: boolean
}
export type Suggestion =
  | { project: Project; choice: Pair & { bridge: number; rank: number }; reason?: never }
  | { project: null; reason: string; choice?: never }

export function unzipScene(input: Source): Promise<LocalFile[]>
export function importScene(files: LocalFile[], options?: ImportOptions): ImportResult
export function ingestFiles(files: LocalFile[], options?: ImportOptions): Promise<ImportResult>
export function compactModel(model: Model): Model
export function convertAxes(part: Space, scale?: number, up?: 'X' | 'Y' | 'Z'): Space
export function inferEntrances(part: Space, options?: OpeningOptions): Marker[]
export function floorFrame(
  model: Model
): { area: number; width: number; depth: number; frame: Frame } | undefined
export function exhibit(part: Space): { part: Space; scale: number }
export function screenRoom(id: string, name: string, media: Omit<Screen, 'name'>): Space
export function district(
  part: Space,
  options?: { size?: number; center?: Point }
): { part: Space; frame: Frame; size: number }
export function doorway(part: Space, options?: CutOptions): { part: Space; frame: Frame }
export function promenade(
  id: string,
  name: string,
  a: Pick<Marker, 'width' | 'height'>,
  b: Pick<Marker, 'width' | 'height'>,
  length?: number
): Space
export function joinProjects(host: Project, guest: Project, connection: Pair): Project
export function suggestJoin(host: Project, guest: Project, options?: JoinOptions): Suggestion
