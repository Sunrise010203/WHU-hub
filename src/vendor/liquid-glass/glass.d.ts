export type GlassMode = 'frosted' | 'refract' | 'solid';
export interface GlassOptions {
  mode?: GlassMode;
  /** Only set true after pixel/visual verification on the deployed engine and version. */
  backdropVerified?: boolean;
  transparency?: 'auto' | 'reduce';
  radius?: number;
  blur?: number;
  saturation?: number;
  refraction?: number;
  edge?: number;
  maxSurfacePixels?: number;
}
export interface GlassState {
  requested: GlassMode;
  renderer: 'solid' | 'frosted' | 'svg';
  reason: string;
  width: number;
  height: number;
  mapGenerations?: number;
  destroyed: boolean;
}
export interface GlassController {
  setOptions(options: GlassOptions): void;
  refresh(): void;
  getState(): GlassState;
  destroy(): void;
}
export declare const GLASS_PRESETS: Readonly<Record<'frosted' | 'clear' | 'solid', Readonly<GlassOptions>>>;
export declare function createGlass(element: HTMLElement, options?: GlassOptions): GlassController;
