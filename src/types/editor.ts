/**
 * Editor domain model.
 *
 * Conventions shared by every module:
 * - All times are in seconds. Timeline times sit on the project's frame grid.
 * - Angles are degrees, clockwise. Normalised amounts are 0..1 or -1..1 as noted.
 * - The model is immutable: only the stores produce new versions of it.
 */

export type Id = string;

// ---------------------------------------------------------------------------
// Keyframes
// ---------------------------------------------------------------------------

export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'bezier';

/** x1, y1, x2, y2 of a CSS-style cubic Bezier from (0,0) to (1,1). */
export type BezierControls = [number, number, number, number];

export interface Keyframe {
  id: Id;
  /**
   * Relative to the clip start. May be negative or exceed the clip duration:
   * trimming and splitting keep hidden keyframes so the animation stays exact
   * and comes back when the clip is extended again.
   */
  time: number;
  value: number;
  /** Shape of the segment from this keyframe to the next one. */
  easing: Easing;
  /** Used only when `easing` is 'bezier'. */
  bezierControls?: BezierControls;
}

export type TransformProperty = 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'opacity';

export type ColorProperty = keyof ColorAdjustments;

export type MaskProperty =
  | 'maskX'
  | 'maskY'
  | 'maskWidth'
  | 'maskHeight'
  | 'maskRotation'
  | 'maskFeather';

export type AudioProperty = 'volume' | 'pan';

export type KeyframeableProperty =
  | TransformProperty
  | ColorProperty
  | MaskProperty
  | AudioProperty;

export type KeyframeMap = Partial<Record<KeyframeableProperty, Keyframe[]>>;

// ---------------------------------------------------------------------------
// Media library
// ---------------------------------------------------------------------------

export type MediaType = 'video' | 'audio' | 'image';

export interface MediaThumbnail {
  /** Position in the source file. */
  time: number;
  width: number;
  height: number;
  objectUrl: string;
}

export interface MediaAsset {
  id: Id;
  name: string;
  type: MediaType;
  /** Null when the source file is offline and must be relinked. */
  objectUrl: string | null;
  /** 0 for images. */
  duration: number;
  /** 0 for audio. */
  width: number;
  height: number;
  /** Null when not applicable or not yet detected. */
  fps: number | null;
  hasAudio: boolean;
  fileSize: number;
  mimeType: string;
  thumbnails: MediaThumbnail[];
  /** Absolute peaks 0..1, evenly spaced over `duration`. Null until computed. */
  waveformPeaks: Float32Array | null;
  createdAt: number;
}

// ---------------------------------------------------------------------------
// Visual properties
// ---------------------------------------------------------------------------

export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten';

/** Fraction of the source removed from each side, 0..1. */
export interface Crop {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Transform {
  /** Offset of the clip centre from the canvas centre, in project pixels. */
  x: number;
  y: number;
  /** 1 = source fitted inside the canvas. */
  scaleX: number;
  scaleY: number;
  rotation: number;
  /** 0..1 */
  opacity: number;
  flipX: boolean;
  flipY: boolean;
  blendMode: BlendMode;
  crop: Crop;
}

/** Every value is neutral at 0. Range -1..1, or 0..1 for the last three. */
export interface ColorAdjustments {
  brightness: number;
  contrast: number;
  saturation: number;
  exposure: number;
  temperature: number;
  tint: number;
  highlights: number;
  shadows: number;
  vibrance: number;
  sharpness: number;
  vignette: number;
  grain: number;
}

export type FilterPreset =
  | 'cinematic'
  | 'vintage'
  | 'moody'
  | 'warm'
  | 'cool'
  | 'highContrast'
  | 'film'
  | 'golden'
  | 'teal'
  | 'faded'
  | 'noir'
  | 'vivid';

export interface ClipFilter {
  preset: FilterPreset;
  /** 0..1 */
  intensity: number;
}

export type MaskShape = 'linear' | 'mirror' | 'circle' | 'rectangle' | 'heart' | 'star';

export interface Mask {
  shape: MaskShape;
  /** Centre and size as fractions of the clip's own box; (0,0) is its centre. */
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  inverted: boolean;
  /** 0..1 */
  feather: number;
}

export interface ChromaKey {
  /** #RRGGBB */
  color: string;
  /** All 0..1 */
  strength: number;
  edgeFeather: number;
  spillSuppression: number;
}

export type ClipBackground =
  | { type: 'none' }
  | { type: 'color'; color: string }
  /** `amount` 0..1 */
  | { type: 'blur'; amount: number }
  | { type: 'gradient'; from: string; to: string; angle: number };

// ---------------------------------------------------------------------------
// Effects, animations, transitions
// ---------------------------------------------------------------------------

export type EffectType =
  | 'blur'
  | 'glitch'
  | 'chromaticAberration'
  | 'vhs'
  | 'grain'
  | 'vignette'
  | 'shake'
  | 'pixelate'
  | 'zoom'
  | 'neon'
  | 'blackAndWhite'
  | 'mirror'
  | 'kaleidoscope'
  | 'lightLeak'
  | 'duotone'
  | 'halftone';

export interface Effect {
  id: Id;
  type: EffectType;
  enabled: boolean;
  /** 0..1 */
  intensity: number;
  /** Rate multiplier for time-based effects; 1 = default. */
  speed: number;
}

export type InOutAnimationType =
  | 'fade'
  | 'slideLeft'
  | 'slideRight'
  | 'slideUp'
  | 'slideDown'
  | 'zoomIn'
  | 'zoomOut'
  | 'spin'
  | 'bounce'
  | 'typewriter';

export type LoopAnimationType = 'pulse' | 'float' | 'swing' | 'spin' | 'shake' | 'blink';

export interface InOutAnimation {
  type: InOutAnimationType;
  duration: number;
}

export interface LoopAnimation {
  type: LoopAnimationType;
  /** Length of one cycle. */
  duration: number;
}

export interface ClipAnimations {
  in: InOutAnimation | null;
  out: InOutAnimation | null;
  loop: LoopAnimation | null;
}

export type TransitionType =
  | 'crossDissolve'
  | 'dipToBlack'
  | 'dipToWhite'
  | 'slideLeft'
  | 'slideRight'
  | 'slideUp'
  | 'slideDown'
  | 'wipe'
  | 'zoomIn'
  | 'zoomOut'
  | 'blurDissolve'
  | 'circle'
  | 'glitch'
  | 'spin'
  | 'flash';

/** "None" is represented by `null` on the clip. */
export interface Transition {
  id: Id;
  type: TransitionType;
  duration: number;
}

// ---------------------------------------------------------------------------
// Speed
// ---------------------------------------------------------------------------

/**
 * Speed is attached to source time, not to clip-relative time. A ramp therefore
 * stays on the same moment of the footage when the clip is trimmed, split,
 * reversed or moved, and none of those operations has to rewrite the curve.
 */
export interface SpeedPoint {
  id: Id;
  /** Seconds in the source file. */
  sourceTime: number;
  /** 0.1..10 */
  speed: number;
  /** Shape of the segment to the next point. */
  bezierControls: BezierControls;
}

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------

/** Gains in dB, -12..12. */
export interface Equalizer {
  low: number;
  lowMid: number;
  mid: number;
  highMid: number;
  high: number;
}

export interface NoiseReduction {
  enabled: boolean;
  highPassHz: number;
  lowPassHz: number;
  gateThresholdDb: number;
}

export interface AudioProperties {
  /** 0..2 */
  volume: number;
  muted: boolean;
  /** Seconds on the timeline. */
  fadeIn: number;
  fadeOut: number;
  /** -1 (left) .. 1 (right) */
  pan: number;
  equalizer: Equalizer;
  noiseReduction: NoiseReduction;
}

// ---------------------------------------------------------------------------
// Text and shapes
// ---------------------------------------------------------------------------

export interface TextStroke {
  enabled: boolean;
  color: string;
  width: number;
}

export interface TextShadow {
  enabled: boolean;
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
  opacity: number;
}

export interface TextBackground {
  enabled: boolean;
  color: string;
  padding: number;
  borderRadius: number;
  opacity: number;
}

export interface TextStyle {
  fontFamily: string;
  /** Project pixels. */
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  underline: boolean;
  uppercase: boolean;
  align: 'left' | 'center' | 'right';
  /** Project pixels. */
  letterSpacing: number;
  /** Multiple of the font size. */
  lineHeight: number;
  color: string;
  stroke: TextStroke;
  shadow: TextShadow;
  background: TextBackground;
}

export type ShapeSource =
  | { kind: 'rectangle'; borderRadius: number }
  | { kind: 'circle' }
  | { kind: 'arrow' }
  | { kind: 'frame'; thickness: number }
  | { kind: 'emoji'; character: string }
  /** SVG path data in a square view box of the given size. */
  | { kind: 'path'; path: string; viewBox: number };

export interface ShapeProperties {
  source: ShapeSource;
  /** Project pixels. */
  width: number;
  height: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
}

// ---------------------------------------------------------------------------
// Clips
// ---------------------------------------------------------------------------

interface ClipBase {
  id: Id;
  trackId: Id;
  name: string;
  /** Position on the timeline. */
  startTime: number;
  /** Length on the timeline, after speed is applied. */
  duration: number;
  keyframes: KeyframeMap;
  /** Link is always mutual: the partner points back to this clip. */
  linkedClipId: Id | null;
}

/** Clips that play a span of a source file. */
export interface TimedSource {
  assetId: Id;
  /** Offset of the used span in the source file. */
  sourceStart: number;
  /** Length of the used span, before speed is applied. */
  sourceDuration: number;
  /** Constant speed 0.1..10. Ignored while `speedCurve` is non-empty. */
  speed: number;
  speedCurve: SpeedPoint[];
  keepPitch: boolean;
  reversed: boolean;
}

export interface VisualProperties {
  transform: Transform;
  colorAdjustments: ColorAdjustments;
  filter: ClipFilter | null;
  mask: Mask | null;
  effects: Effect[];
  animations: ClipAnimations;
  /** Centred on the cut with the previous clip; inactive while the two do not touch. */
  transitionIn: Transition | null;
}

/** Camera-shake correction measured from the footage. */
export interface Stabilization {
  /** Source time of the first sample and spacing between samples. */
  start: number;
  step: number;
  /** Per-sample shift as a fraction of the frame size. */
  x: number[];
  y: number[];
  /** Extra zoom that hides the moving edges. */
  zoom: number;
}

export interface VideoClip extends ClipBase, TimedSource, VisualProperties, AudioProperties {
  type: 'video';
  chromaKey: ChromaKey | null;
  background: ClipBackground;
  stabilization: Stabilization | null;
}

export interface ImageClip extends ClipBase, VisualProperties {
  type: 'image';
  assetId: Id;
  chromaKey: ChromaKey | null;
  background: ClipBackground;
}

export interface AudioClip extends ClipBase, TimedSource, AudioProperties {
  type: 'audio';
}

export interface TextClip extends ClipBase, VisualProperties {
  type: 'text';
  text: string;
  textStyle: TextStyle;
}

export interface ShapeClip extends ClipBase, VisualProperties {
  type: 'shape';
  shape: ShapeProperties;
}

/** Applies its effects to everything rendered below it. */
export interface EffectClip extends ClipBase {
  type: 'effect';
  effects: Effect[];
}

/** Applies colour correction to everything rendered below it. */
export interface AdjustmentClip extends ClipBase {
  type: 'adjustment';
  opacity: number;
  colorAdjustments: ColorAdjustments;
  filter: ClipFilter | null;
}

export type Clip =
  | VideoClip
  | ImageClip
  | AudioClip
  | TextClip
  | ShapeClip
  | EffectClip
  | AdjustmentClip;

export type ClipType = Clip['type'];
export type TimedClip = VideoClip | AudioClip;
export type AssetClip = VideoClip | ImageClip | AudioClip;
export type VisualClip = VideoClip | ImageClip | TextClip | ShapeClip;

// ---------------------------------------------------------------------------
// Tracks, markers, project
// ---------------------------------------------------------------------------

export type TrackType = 'video' | 'overlay' | 'audio' | 'text' | 'effect' | 'adjustment';

export interface Track {
  id: Id;
  name: string;
  type: TrackType;
  /** Compositing order: 0 is drawn first. Always equals the index in `tracks`. */
  order: number;
  muted: boolean;
  visible: boolean;
  locked: boolean;
  /** Row height in CSS pixels. */
  height: number;
  /** Sorted by start time; clips on one track never overlap. */
  clips: Clip[];
}

export interface TimelineMarker {
  id: Id;
  time: number;
  label: string;
  color: string;
}

export interface Project {
  id: Id;
  name: string;
  width: number;
  height: number;
  fps: number;
  backgroundColor: string;
  /** End of the last clip. Maintained by the store. */
  duration: number;
  createdAt: number;
  updatedAt: number;
  mediaAssets: MediaAsset[];
  tracks: Track[];
  markers: TimelineMarker[];
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export type VideoCodec = 'h264' | 'vp9';
export type ExportResolution = '720p' | '1080p' | '4k';
export type ExportQuality = 'low' | 'medium' | 'high' | 'custom';

export type ExportEngine = 'webcodecs' | 'ffmpeg';

interface ExportSettingsBase {
  engine: ExportEngine;
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  quality: ExportQuality;
  /** kbit/s. Used only when `quality` is 'custom'. */
  bitrate: number;
  /** kbit/s */
  audioBitrate: 128 | 192 | 256 | 320;
  exportRange: 'full' | 'selection';
}

/** The container dictates the codec, so invalid pairs cannot be expressed. */
export type ExportSettings = ExportSettingsBase &
  ({ format: 'mp4'; codec: 'h264' } | { format: 'webm'; codec: 'vp9' });
