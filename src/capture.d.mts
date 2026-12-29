import type { Bounds, Lighting, Screen } from './index.mjs'
export interface CaptureOptions {
  approximate?: boolean
  look?: Lighting
  readImage?: (
    texture: any
  ) => Promise<Pick<Screen, 'bytes' | 'mimeType'>> | Pick<Screen, 'bytes' | 'mimeType'>
}
export type CaptureResult = { bytes: Uint8Array; notices: string[]; stats: Bounds }
interface Object3D {
  readonly isObject3D: boolean
}
export function captureScene(scene: Object3D, options?: CaptureOptions): Promise<CaptureResult>
export function downloadScene(scene: Object3D, options?: CaptureOptions): Promise<CaptureResult>
