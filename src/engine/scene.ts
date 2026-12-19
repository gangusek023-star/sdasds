/** What is on screen at a given time. Shared by preview, export and the canvas gizmo. */
import type {
  AdjustmentClip,
  AudioProperty,
  Clip,
  ColorAdjustments,
  ColorProperty,
  EffectClip,
  KeyframeableProperty,
  Mask,
  MediaAsset,
  Project,
  Track,
  Transform,
  Transition,
  VisualClip,
} from '@/types/editor';
import { clipEnd, isTimedClip, sourceTimeAt, TIME_EPSILON } from '@/utils/clips';
import { applyEasing, lerp } from '@/utils/curves';
import { clamp } from '@/utils/time';
import { interpolateKeyframes } from './KeyframeInterpolator';

export type SceneItem =
  | { kind: 'clip'; clip: VisualClip }
  | { kind: 'transition'; from: VisualClip; to: VisualClip; transition: Transition; progress: number }
  | { kind: 'effect'; clip: EffectClip }
  | { kind: 'adjustment'; clip: AdjustmentClip };

export const isVisualClip = (clip: Clip): clip is VisualClip => 'transform' in clip;

export interface ActiveTransition {
  from: VisualClip;
  to: VisualClip;
  transition: Transition;
  start: number;
  end: number;
}

/** Transition over the cut before `clips[index]`, if the clips still touch. */
export function transitionBefore(clips: readonly Clip[], index: number): ActiveTransition | null {
  const to = clips[index];
  const from = clips[index - 1];
  if (!to || !from || !isVisualClip(to) || !isVisualClip(from) || !to.transitionIn) return null;
  if (Math.abs(clipEnd(from) - to.startTime) > TIME_EPSILON) return null;
  const half = Math.min(to.transitionIn.duration, from.duration, to.duration) / 2;
  return {
    from,
    to,
    transition: to.transitionIn,
    start: to.startTime - half,
    end: to.startTime + half,
  };
}

const contains = (clip: Clip, time: number): boolean =>
  time >= clip.startTime - TIME_EPSILON && time < clipEnd(clip) - TIME_EPSILON;

function trackItem(track: Track, time: number): SceneItem | null {
  for (const [index, clip] of track.clips.entries()) {
    const active = transitionBefore(track.clips, index);
    if (active && time >= active.start && time < active.end) {
      const progress = (time - active.start) / (active.end - active.start);
      return { kind: 'transition', progress, ...active };
    }
    if (!contains(clip, time)) continue;
    const next = transitionBefore(track.clips, index + 1);
    if (next && time >= next.start) continue;
    if (clip.type === 'effect') return { kind: 'effect', clip };
    if (clip.type === 'adjustment') return { kind: 'adjustment', clip };
    return isVisualClip(clip) ? { kind: 'clip', clip } : null;
  }
  return null;
}

/** Bottom to top. */
export const sceneAt = (project: Project, time: number): SceneItem[] =>
  project.tracks.flatMap((track) => {
    const item = track.visible ? trackItem(track, time) : null;
    return item ? [item] : [];
  });

export const sceneClips = (items: SceneItem[]): VisualClip[] =>
  items.flatMap((item) => {
    if (item.kind === 'clip') return [item.clip];
    return item.kind === 'transition' ? [item.from, item.to] : [];
  });

/** Source position kept inside the file, so transitions freeze on the outer frames. */
export function clampedSourceTime(clip: Clip, asset: MediaAsset, time: number): number {
  if (!isTimedClip(clip)) return 0;
  const frame = 1 / (asset.fps ?? 30);
  return clamp(sourceTimeAt(clip, time - clip.startTime), 0, Math.max(0, asset.duration - frame));
}

// ---------------------------------------------------------------------------
// Animated property values
// ---------------------------------------------------------------------------

export function baseValue(clip: Clip, property: KeyframeableProperty): number {
  switch (property) {
    case 'x':
    case 'y':
    case 'scaleX':
    case 'scaleY':
    case 'rotation':
      return isVisualClip(clip) ? clip.transform[property] : 0;
    case 'opacity':
      if (clip.type === 'adjustment') return clip.opacity;
      return isVisualClip(clip) ? clip.transform.opacity : 1;
    case 'maskX':
      return maskOf(clip)?.x ?? 0;
    case 'maskY':
      return maskOf(clip)?.y ?? 0;
    case 'maskWidth':
      return maskOf(clip)?.width ?? 0.5;
    case 'maskHeight':
      return maskOf(clip)?.height ?? 0.5;
    case 'maskRotation':
      return maskOf(clip)?.rotation ?? 0;
    case 'maskFeather':
      return maskOf(clip)?.feather ?? 0;
    case 'volume':
    case 'pan':
      return isTimedClip(clip) ? clip[property] : 0;
    default:
      return 'colorAdjustments' in clip ? clip.colorAdjustments[property] : 0;
  }
}

const maskOf = (clip: Clip): Mask | null => ('mask' in clip ? clip.mask : null);

/** Value at clip-local time, keyframes included. */
export const valueAt = (clip: Clip, property: KeyframeableProperty, localTime: number): number =>
  interpolateKeyframes(clip.keyframes[property], localTime, baseValue(clip, property));

export const audioValueAt = (clip: Clip, property: AudioProperty, localTime: number): number =>
  valueAt(clip, property, localTime);

const COLOR_PROPERTIES: ColorProperty[] = [
  'brightness',
  'contrast',
  'saturation',
  'exposure',
  'temperature',
  'tint',
  'highlights',
  'shadows',
  'vibrance',
  'sharpness',
  'vignette',
  'grain',
];

const NEUTRAL: ColorAdjustments = {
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
};

/** Filters are named sets of adjustments, so a filter and manual correction simply add up. */
export const FILTER_PRESETS: Record<
  NonNullable<AdjustmentClip['filter']>['preset'],
  { label: string; values: Partial<ColorAdjustments> }
> = {
  cinematic: {
    label: 'Kinowy',
    values: { contrast: 0.22, saturation: -0.12, temperature: 0.12, tint: -0.1, shadows: -0.15, vignette: 0.25 },
  },
  vintage: {
    label: 'Vintage',
    values: { contrast: -0.12, saturation: -0.25, temperature: 0.35, shadows: 0.3, grain: 0.3, vignette: 0.3 },
  },
  moody: {
    label: 'Nastrojowy',
    values: { exposure: -0.15, contrast: 0.25, saturation: -0.35, temperature: -0.18, highlights: -0.25 },
  },
  warm: { label: 'Ciepły', values: { temperature: 0.45, vibrance: 0.2, brightness: 0.05 } },
  cool: { label: 'Chłodny', values: { temperature: -0.45, contrast: 0.08, vibrance: 0.1 } },
  highContrast: {
    label: 'Wysoki kontrast',
    values: { contrast: 0.55, saturation: 0.1, sharpness: 0.3 },
  },
  film: {
    label: 'Film',
    values: { contrast: 0.12, saturation: -0.1, highlights: -0.2, shadows: 0.2, grain: 0.35, tint: 0.06 },
  },
  golden: {
    label: 'Złota godzina',
    values: { temperature: 0.6, tint: 0.12, exposure: 0.08, highlights: 0.15, vibrance: 0.25, vignette: 0.2 },
  },
  teal: { label: 'Morski', values: { temperature: -0.3, tint: -0.35, contrast: 0.18, vibrance: 0.25, shadows: 0.1 } },
  faded: { label: 'Wyblakły', values: { contrast: -0.3, saturation: -0.3, shadows: 0.45, brightness: 0.06 } },
  noir: { label: 'Noir', values: { saturation: -1, contrast: 0.45, vignette: 0.5, grain: 0.3 } },
  vivid: { label: 'Soczysty', values: { saturation: 0.35, vibrance: 0.4, contrast: 0.2, sharpness: 0.25 } },
};

export function resolveColor(
  clip: VisualClip | AdjustmentClip,
  localTime: number,
): ColorAdjustments {
  const result = { ...NEUTRAL };
  const preset = clip.filter ? FILTER_PRESETS[clip.filter.preset].values : {};
  for (const property of COLOR_PROPERTIES) {
    result[property] =
      valueAt(clip, property, localTime) + (preset[property] ?? 0) * (clip.filter?.intensity ?? 0);
  }
  return result;
}

export function resolveMask(clip: VisualClip, localTime: number): Mask | null {
  if (!clip.mask) return null;
  return {
    ...clip.mask,
    x: valueAt(clip, 'maskX', localTime),
    y: valueAt(clip, 'maskY', localTime),
    width: valueAt(clip, 'maskWidth', localTime),
    height: valueAt(clip, 'maskHeight', localTime),
    rotation: valueAt(clip, 'maskRotation', localTime),
    feather: valueAt(clip, 'maskFeather', localTime),
  };
}

export interface ResolvedTransform extends Transform {
  /** Share of the text shown, 0..1 (typewriter animation). */
  reveal: number;
}

const bounceOut = (x: number): number => {
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x - 1.5 / d) ** 2 + 0.75;
  if (x < 2.5 / d) return n * (x - 2.25 / d) ** 2 + 0.9375;
  return n * (x - 2.625 / d) ** 2 + 0.984375;
};

/** `presence` runs 0 -> 1 as the clip arrives; `side` is -1 on the way in, 1 on the way out. */
function applyInOut(
  state: ResolvedTransform,
  type: string,
  presence: number,
  side: 1 | -1,
  size: { width: number; height: number },
  isText: boolean,
): void {
  const eased = applyEasing(presence, 'easeOut');
  const away = 1 - eased;
  const scaleBy = (factor: number) => {
    state.scaleX *= factor;
    state.scaleY *= factor;
  };
  switch (type) {
    case 'slideLeft':
      state.x -= side * away * size.width;
      break;
    case 'slideRight':
      state.x += side * away * size.width;
      break;
    case 'slideUp':
      state.y -= side * away * size.height;
      break;
    case 'slideDown':
      state.y += side * away * size.height;
      break;
    case 'zoomIn':
      scaleBy(side === -1 ? lerp(0.3, 1, eased) : lerp(1.8, 1, eased));
      state.opacity *= eased;
      break;
    case 'zoomOut':
      scaleBy(side === -1 ? lerp(1.8, 1, eased) : lerp(0.3, 1, eased));
      state.opacity *= eased;
      break;
    case 'spin':
      state.rotation += side * away * 180;
      scaleBy(Math.max(0.01, eased));
      state.opacity *= eased;
      break;
    case 'bounce':
      state.y -= (1 - bounceOut(presence)) * size.height * 0.6;
      break;
    case 'typewriter':
      if (isText) state.reveal = Math.min(state.reveal, presence);
      else state.opacity *= eased;
      break;
    default:
      state.opacity *= presence;
  }
}

export function resolveTransform(
  clip: VisualClip,
  localTime: number,
  size: { width: number; height: number },
): ResolvedTransform {
  const state: ResolvedTransform = {
    ...clip.transform,
    x: valueAt(clip, 'x', localTime),
    y: valueAt(clip, 'y', localTime),
    scaleX: valueAt(clip, 'scaleX', localTime),
    scaleY: valueAt(clip, 'scaleY', localTime),
    rotation: valueAt(clip, 'rotation', localTime),
    opacity: valueAt(clip, 'opacity', localTime),
    reveal: 1,
  };
  const { in: entrance, out: exit, loop } = clip.animations;
  const isText = clip.type === 'text';
  if (entrance && localTime < entrance.duration) {
    applyInOut(state, entrance.type, clamp(localTime / entrance.duration, 0, 1), -1, size, isText);
  }
  const remaining = clip.duration - localTime;
  if (exit && remaining < exit.duration) {
    applyInOut(state, exit.type, clamp(remaining / exit.duration, 0, 1), 1, size, isText);
  }
  if (loop) {
    const phase = (localTime / loop.duration) * Math.PI * 2;
    const wave = Math.sin(phase);
    switch (loop.type) {
      case 'pulse':
        state.scaleX *= 1 + wave * 0.06;
        state.scaleY *= 1 + wave * 0.06;
        break;
      case 'float':
        state.y += wave * size.height * 0.02;
        break;
      case 'swing':
        state.rotation += wave * 8;
        break;
      case 'spin':
        state.rotation += (localTime / loop.duration) * 360;
        break;
      case 'shake':
        state.x += Math.sin(phase * 5) * size.width * 0.008;
        state.y += Math.cos(phase * 7) * size.height * 0.008;
        break;
      case 'blink':
        state.opacity *= wave >= 0 ? 1 : 0.15;
        break;
    }
  }
  return state;
}
