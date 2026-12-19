import type { Draft } from 'immer';
import { valueAt } from '@/engine/scene';
import type { BezierControls, Clip, Easing, Id, Keyframe, KeyframeableProperty } from '@/types/editor';
import { findClip } from '@/utils/clips';
import { createId } from '@/utils/factories';
import { useEditorUIStore } from './useEditorUIStore';
import { useProjectStore, type EditOptions } from './useProjectStore';

/** Two keyframes closer than this are the same one. Below half a frame at 60 fps. */
const KEYFRAME_TOLERANCE = 1 / 130;

const MASK_FIELDS = {
  maskX: 'x',
  maskY: 'y',
  maskWidth: 'width',
  maskHeight: 'height',
  maskRotation: 'rotation',
  maskFeather: 'feather',
} as const;

function setBaseValue(clip: Draft<Clip>, property: KeyframeableProperty, value: number): void {
  switch (property) {
    case 'x':
    case 'y':
    case 'scaleX':
    case 'scaleY':
    case 'rotation':
      if ('transform' in clip) clip.transform[property] = value;
      break;
    case 'opacity':
      if (clip.type === 'adjustment') clip.opacity = value;
      else if ('transform' in clip) clip.transform.opacity = value;
      break;
    case 'maskX':
    case 'maskY':
    case 'maskWidth':
    case 'maskHeight':
    case 'maskRotation':
    case 'maskFeather':
      if ('mask' in clip && clip.mask) clip.mask[MASK_FIELDS[property]] = value;
      break;
    case 'volume':
    case 'pan':
      if (clip.type === 'video' || clip.type === 'audio') clip[property] = value;
      break;
    default:
      if ('colorAdjustments' in clip) clip.colorAdjustments[property] = value;
  }
}

/** Playhead relative to the clip, kept within it. */
export function localPlayhead(clip: Clip): number {
  const { playhead } = useEditorUIStore.getState();
  return Math.min(clip.duration, Math.max(0, playhead - clip.startTime));
}

export const keyframeAt = (
  frames: readonly Keyframe[] | undefined,
  time: number,
): Keyframe | undefined => frames?.find((frame) => Math.abs(frame.time - time) < KEYFRAME_TOLERANCE);

function writeKeyframe(clip: Draft<Clip>, property: KeyframeableProperty, time: number, value: number) {
  const frames = (clip.keyframes[property] ??= []);
  const existing = frames.find((frame) => Math.abs(frame.time - time) < KEYFRAME_TOLERANCE);
  if (existing) existing.value = value;
  else {
    frames.push({ id: createId(), time, value, easing: 'easeInOut' });
    frames.sort((a, b) => a.time - b.time);
  }
}

/** Animated properties get a keyframe at the playhead; others change for the whole clip. */
export function setClipValues(
  clipId: Id,
  values: Partial<Record<KeyframeableProperty, number>>,
  options?: EditOptions,
): void {
  useProjectStore.getState().updateClip(
    clipId,
    (clip) => {
      const time = localPlayhead(clip as Clip);
      for (const [key, value] of Object.entries(values)) {
        const property = key as KeyframeableProperty;
        if (clip.keyframes[property]?.length) writeKeyframe(clip, property, time, value);
        else setBaseValue(clip, property, value);
      }
    },
    options,
  );
}

/** Adds a keyframe at the playhead, or removes the one that is there. */
export function toggleKeyframe(clipId: Id, properties: readonly KeyframeableProperty[]): void {
  const clip = findClip(useProjectStore.getState().project, clipId)?.clip;
  if (!clip) return;
  const time = localPlayhead(clip);
  const remove = properties.some((property) => keyframeAt(clip.keyframes[property], time));
  useProjectStore.getState().updateClip(clipId, (draft) => {
    for (const property of properties) {
      if (!remove) {
        writeKeyframe(draft, property, time, valueAt(clip, property, time));
        continue;
      }
      const frames = draft.keyframes[property]?.filter(
        (frame) => Math.abs(frame.time - time) >= KEYFRAME_TOLERANCE,
      );
      if (frames?.length) draft.keyframes[property] = frames;
      else {
        // The picture should not jump when the last keyframe goes.
        setBaseValue(draft, property, valueAt(clip, property, time));
        delete draft.keyframes[property];
      }
    }
  });
}

export function setKeyframeEasing(
  clipId: Id,
  properties: readonly KeyframeableProperty[],
  time: number,
  easing: Easing,
  bezierControls?: BezierControls,
): void {
  useProjectStore.getState().updateClip(
    clipId,
    (clip) => {
      for (const property of properties) {
        for (const frame of clip.keyframes[property] ?? []) {
          if (Math.abs(frame.time - time) >= KEYFRAME_TOLERANCE) continue;
          frame.easing = easing;
          if (bezierControls) frame.bezierControls = bezierControls;
        }
      }
    },
    { groupKey: `easing:${clipId}` },
  );
}

/** Distinct keyframe times inside the clip, for the timeline and navigation. */
export function keyframeTimes(clip: Clip, properties?: readonly KeyframeableProperty[]): number[] {
  const keys = properties ?? (Object.keys(clip.keyframes) as KeyframeableProperty[]);
  const times = keys
    .flatMap((property) => clip.keyframes[property] ?? [])
    .map((frame) => frame.time)
    .filter((time) => time >= -KEYFRAME_TOLERANCE && time <= clip.duration + KEYFRAME_TOLERANCE)
    .sort((a, b) => a - b);
  return times.filter((time, index) => index === 0 || time - times[index - 1]! > KEYFRAME_TOLERANCE);
}
