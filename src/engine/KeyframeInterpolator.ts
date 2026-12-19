import type { Keyframe } from '@/types/editor';
import { applyEasing, lerp } from '@/utils/curves';

/** Value of an animated property. Expects keyframes sorted by time. */
export function interpolateKeyframes(
  keyframes: readonly Keyframe[] | undefined,
  localTime: number,
  defaultValue: number,
): number {
  const first = keyframes?.[0];
  const last = keyframes?.at(-1);
  if (!keyframes || !first || !last) return defaultValue;
  if (localTime <= first.time) return first.value;
  if (localTime >= last.time) return last.value;
  const nextIndex = keyframes.findIndex((frame) => frame.time > localTime);
  const from = keyframes[nextIndex - 1]!;
  const to = keyframes[nextIndex]!;
  const progress = (localTime - from.time) / (to.time - from.time);
  return lerp(from.value, to.value, applyEasing(progress, from.easing, from.bezierControls));
}
