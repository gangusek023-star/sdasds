import type {
  AdjustmentClip,
  AudioClip,
  AudioProperties,
  Clip,
  ClipType,
  ColorAdjustments,
  Effect,
  EffectClip,
  EffectType,
  ExportSettings,
  Id,
  ImageClip,
  MediaAsset,
  Project,
  ShapeClip,
  ShapeProperties,
  TextClip,
  TextStyle,
  TimedSource,
  TimelineMarker,
  Track,
  TrackType,
  Transform,
  VideoClip,
  VisualProperties,
} from '@/types/editor';
import { frameDuration, snapToFrame, snapToFrameFloor } from './time';

export const DEFAULT_STILL_DURATION = 5;

export const createId = (): Id => crypto.randomUUID();

export const createTransform = (): Transform => ({
  x: 0,
  y: 0,
  scaleX: 1,
  scaleY: 1,
  rotation: 0,
  opacity: 1,
  flipX: false,
  flipY: false,
  blendMode: 'normal',
  crop: { top: 0, right: 0, bottom: 0, left: 0 },
});

export const createColorAdjustments = (): ColorAdjustments => ({
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  vibrance: 0,
  sharpness: 0,
  vignette: 0,
  grain: 0,
});

const createVisualProperties = (): VisualProperties => ({
  transform: createTransform(),
  colorAdjustments: createColorAdjustments(),
  filter: null,
  mask: null,
  effects: [],
  animations: { in: null, out: null, loop: null },
  transitionIn: null,
});

export const createAudioProperties = (): AudioProperties => ({
  volume: 1,
  muted: false,
  fadeIn: 0,
  fadeOut: 0,
  pan: 0,
  equalizer: { low: 0, lowMid: 0, mid: 0, highMid: 0, high: 0 },
  noiseReduction: { enabled: false, highPassHz: 80, lowPassHz: 12000, gateThresholdDb: -50 },
});

export const createTextStyle = (): TextStyle => ({
  fontFamily: 'Inter Variable',
  fontSize: 96,
  fontWeight: 700,
  italic: false,
  underline: false,
  uppercase: false,
  align: 'center',
  letterSpacing: 0,
  lineHeight: 1.2,
  color: '#FFFFFF',
  stroke: { enabled: false, color: '#000000', width: 4 },
  shadow: { enabled: false, color: '#000000', blur: 8, offsetX: 0, offsetY: 4, opacity: 0.6 },
  background: { enabled: false, color: '#000000', padding: 16, borderRadius: 12, opacity: 0.6 },
});

export const createEffect = (type: EffectType): Effect => ({
  id: createId(),
  type,
  enabled: true,
  intensity: 0.5,
  speed: 1,
});

/** `trackId` is empty until the store places the clip on a track. */
const createClipBase = (name: string, startTime: number, duration: number) => ({
  id: createId(),
  trackId: '',
  name,
  startTime,
  duration,
  keyframes: {},
  linkedClipId: null,
});

const createTimedSource = (assetId: Id, sourceDuration: number): TimedSource => ({
  assetId,
  sourceStart: 0,
  sourceDuration,
  speed: 1,
  speedCurve: [],
  keepPitch: true,
  reversed: false,
});

export function createClipFromAsset(
  asset: MediaAsset,
  startTime: number,
  fps: number,
): VideoClip | ImageClip | AudioClip {
  const start = snapToFrame(Math.max(0, startTime), fps);
  // Rounding down keeps the last frame inside the file.
  const duration = Math.max(frameDuration(fps), snapToFrameFloor(asset.duration, fps));
  switch (asset.type) {
    case 'video':
      return {
        ...createClipBase(asset.name, start, duration),
        ...createTimedSource(asset.id, duration),
        ...createVisualProperties(),
        ...createAudioProperties(),
        type: 'video',
        chromaKey: null,
        background: { type: 'none' },
        stabilization: null,
      };
    case 'audio':
      return createAudioClip(asset, start, fps);
    case 'image':
      return {
        ...createClipBase(asset.name, start, DEFAULT_STILL_DURATION),
        ...createVisualProperties(),
        type: 'image',
        assetId: asset.id,
        chromaKey: null,
        background: { type: 'none' },
      };
  }
}

/** Only the sound of a video or audio file. */
export const createAudioClip = (asset: MediaAsset, startTime: number, fps: number): AudioClip => {
  const duration = Math.max(frameDuration(fps), snapToFrameFloor(asset.duration, fps));
  return {
    ...createClipBase(asset.name, snapToFrame(Math.max(0, startTime), fps), duration),
    ...createTimedSource(asset.id, duration),
    ...createAudioProperties(),
    type: 'audio',
  };
};

export const createTextClip = (
  text: string,
  startTime: number,
  duration = DEFAULT_STILL_DURATION,
): TextClip => ({
  ...createClipBase(text.split('\n')[0] || 'Tekst', startTime, duration),
  ...createVisualProperties(),
  type: 'text',
  text,
  textStyle: createTextStyle(),
});

export const createShapeClip = (
  name: string,
  shape: ShapeProperties,
  startTime: number,
  duration = DEFAULT_STILL_DURATION,
): ShapeClip => ({
  ...createClipBase(name, startTime, duration),
  ...createVisualProperties(),
  type: 'shape',
  shape,
});

export const createEffectClip = (
  name: string,
  effect: EffectType,
  startTime: number,
  duration = DEFAULT_STILL_DURATION,
): EffectClip => ({
  ...createClipBase(name, startTime, duration),
  type: 'effect',
  effects: [createEffect(effect)],
});

export const createAdjustmentClip = (
  startTime: number,
  duration = DEFAULT_STILL_DURATION,
): AdjustmentClip => ({
  ...createClipBase('Korekcja', startTime, duration),
  type: 'adjustment',
  opacity: 1,
  colorAdjustments: createColorAdjustments(),
  filter: null,
});

export const TRACK_LABELS: Record<TrackType, string> = {
  video: 'Wideo',
  overlay: 'Nakładka',
  audio: 'Audio',
  text: 'Tekst',
  effect: 'Efekty',
  adjustment: 'Korekcja',
};

const TRACK_HEIGHTS: Record<TrackType, number> = {
  video: 64,
  overlay: 56,
  audio: 48,
  text: 36,
  effect: 36,
  adjustment: 36,
};

/** The first entry is the track type created when a clip has nowhere to go. */
const TRACKS_FOR_CLIP: Record<ClipType, readonly [TrackType, ...TrackType[]]> = {
  video: ['video', 'overlay'],
  image: ['video', 'overlay'],
  audio: ['audio'],
  text: ['text'],
  shape: ['overlay'],
  effect: ['effect'],
  adjustment: ['adjustment'],
};

export const defaultTrackTypeFor = (clipType: ClipType): TrackType => TRACKS_FOR_CLIP[clipType][0];

export const isTrackCompatible = (trackType: TrackType, clip: Pick<Clip, 'type'>): boolean =>
  TRACKS_FOR_CLIP[clip.type].includes(trackType);

export const createTrack = (type: TrackType, name: string): Track => ({
  id: createId(),
  name,
  type,
  order: 0,
  muted: false,
  visible: true,
  locked: false,
  height: TRACK_HEIGHTS[type],
  clips: [],
});

export const createMarker = (time: number, label = '', color = '#00D2FF'): TimelineMarker => ({
  id: createId(),
  time,
  label,
  color,
});

export type ProjectOptions = Partial<
  Pick<Project, 'name' | 'width' | 'height' | 'fps' | 'backgroundColor'>
>;

export function createProject(options: ProjectOptions = {}): Project {
  const now = Date.now();
  return {
    id: createId(),
    name: 'Nowy projekt',
    width: 1920,
    height: 1080,
    fps: 30,
    backgroundColor: '#000000',
    ...options,
    duration: 0,
    createdAt: now,
    updatedAt: now,
    mediaAssets: [],
    tracks: [
      { ...createTrack('audio', 'Audio 1'), order: 0 },
      { ...createTrack('video', 'Wideo 1'), order: 1 },
    ],
    markers: [],
  };
}

export const createExportSettings = (): ExportSettings => ({
  engine: 'webcodecs',
  format: 'mp4',
  codec: 'h264',
  resolution: '1080p',
  fps: 30,
  quality: 'high',
  bitrate: 12000,
  audioBitrate: 192,
  exportRange: 'full',
});
