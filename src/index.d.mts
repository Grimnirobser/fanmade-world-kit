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
export interface Mesh {
  pos: Float32Array
  nor?: Float32Array
  uv?: Float32Array
  color?: Float32Array
  index: Uint32Array
  material: number
  cut?: 'north' | 'south' | 'west' | 'east' | 'roof'
}
export interface Material {
  color: [number, number, number, number]
  glow: Vec3
  rough: number
  metal: number
  double: boolean
  alphaMode: 'OPAQUE' | 'MASK' | 'BLEND'
  cutoff: number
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
    'file' | 'triangles' | 'vertices' | 'draws' | 'images' | 'pixels' | 'markers' | 'parts' | 'project',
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
