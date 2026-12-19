/** Pure clip geometry. Every function takes plain (non-draft) data and returns new objects. */
import type { Clip, Id, KeyframeMap, Project, TimedClip, Track } from '@/types/editor';
import { advanceSource, playedDuration } from './curves';
import { createId } from './factories';
import {
  clamp,
  frameDuration,
  frameToTime,
  snapToFrame,
  timeToFrameCeil,
  timeToFrameFloor,
} from './time';

/** Below this, two edges count as touching. Far smaller than one frame at any fps. */
export const TIME_EPSILON = 1e-6;

export type ClipEdge = 'start' | 'end';

export const clipEnd = (clip: Pick<Clip, 'startTime' | 'duration'>): number =>
  clip.startTime + clip.duration;

export const isTimedClip = (clip: Clip): clip is TimedClip =>
  clip.type === 'video' || clip.type === 'audio';

export interface ClipLocation {
  clip: Clip;
  track: Track;
}

export function findClip(project: Project, clipId: Id): ClipLocation | null {
  for (const track of project.tracks) {
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip) return { clip, track };
  }
  return null;
}

export const clipsOverlap = (
  a: Pick<Clip, 'startTime' | 'duration'>,
  b: Pick<Clip, 'startTime' | 'duration'>,
): boolean =>
  a.startTime < clipEnd(b) - TIME_EPSILON && b.startTime < clipEnd(a) - TIME_EPSILON;

/** Expects clips sorted by start time. */
export const hasOverlaps = (clips: Clip[]): boolean =>
  clips.some((clip, index) => {
    const next = clips[index + 1];
    return next !== undefined && clipsOverlap(clip, next);
  });

/** Smallest shift >= 0 that lets all `incoming` clips land on their tracks together. */
export function findFreeOffset(project: Project, incoming: Clip[]): number {
  let offset = 0;
  for (;;) {
    let required = offset;
    for (const clip of incoming) {
      const shifted = { startTime: clip.startTime + offset, duration: clip.duration };
      const track = project.tracks.find((candidate) => candidate.id === clip.trackId);
      const obstacle = track?.clips.find((existing) => clipsOverlap(existing, shifted));
      if (obstacle) required = Math.max(required, clipEnd(obstacle) - clip.startTime);
    }
    if (required === offset) return offset;
    offset = required;
  }
}

/** Source position shown `localTime` seconds after the clip starts. */
export function sourceTimeAt(clip: TimedClip, localTime: number): number {
  const sourceEnd = clip.sourceStart + clip.sourceDuration;
  return clip.reversed
    ? advanceSource(clip, sourceEnd, -localTime)
    : advanceSource(clip, clip.sourceStart, localTime);
}

const shiftKeyframes = (keyframes: KeyframeMap, delta: number): KeyframeMap =>
  Object.fromEntries(
    Object.entries(keyframes).map(([property, frames]) => [
      property,
      frames.map((frame) => ({ ...frame, time: frame.time + delta })),
    ]),
  );

/** Keeps fades inside the clip; the fade-out gives way first. */
function fitFades<T extends Clip>(clip: T): T {
  if (!isTimedClip(clip)) return clip;
  const fadeIn = clamp(clip.fadeIn, 0, clip.duration);
  return { ...clip, fadeIn, fadeOut: clamp(clip.fadeOut, 0, clip.duration - fadeIn) };
}

/** Moves one edge by `delta` seconds without validating limits; see `trimRange`. */
export function trimClip<T extends Clip>(clip: T, edge: ClipEdge, delta: number): T {
  const duration = edge === 'start' ? clip.duration - delta : clip.duration + delta;
  let next: T = { ...clip, duration };
  if (edge === 'start') {
    next.startTime = clip.startTime + delta;
    next.keyframes = shiftKeyframes(clip.keyframes, -delta);
  }
  if (isTimedClip(clip)) {
    const edgeSource = sourceTimeAt(clip, edge === 'start' ? delta : clip.duration + delta);
    const sourceEnd = clip.sourceStart + clip.sourceDuration;
    const movesSourceStart = (edge === 'start') !== clip.reversed;
    const span = movesSourceStart
      ? { sourceStart: Math.max(0, edgeSource), sourceDuration: sourceEnd - Math.max(0, edgeSource) }
      : { sourceDuration: edgeSource - clip.sourceStart };
    next = { ...next, ...span };
  }
  return fitFades(next);
}

/**
 * Allowed `delta` for `trimClip`: at least one frame must remain, the clip cannot
 * run into its neighbours, and it cannot show more source than the file has.
 */
export function trimRange(
  project: Project,
  { clip, track }: ClipLocation,
  edge: ClipEdge,
): { min: number; max: number } {
  const others = track.clips.filter((candidate) => candidate.id !== clip.id);
  const keepOneFrame = clip.duration - frameDuration(project.fps);

  let sourceRoom = Infinity;
  if (isTimedClip(clip)) {
    const asset = project.mediaAssets.find((candidate) => candidate.id === clip.assetId);
    const sourceEnd = clip.sourceStart + clip.sourceDuration;
    const extendsTowardsZero = (edge === 'start') !== clip.reversed;
    if (extendsTowardsZero) sourceRoom = playedDuration(clip, 0, clip.sourceStart);
    else if (asset) sourceRoom = playedDuration(clip, sourceEnd, Math.max(sourceEnd, asset.duration));
    else sourceRoom = 0;
  }

  if (edge === 'start') {
    const previousEnd = others
      .filter((other) => other.startTime < clip.startTime)
      .reduce((latest, other) => Math.max(latest, clipEnd(other)), 0);
    return { min: -Math.min(clip.startTime - previousEnd, sourceRoom), max: keepOneFrame };
  }
  const nextStart = others
    .filter((other) => other.startTime > clip.startTime)
    .reduce((earliest, other) => Math.min(earliest, other.startTime), Infinity);
  return { min: -keepOneFrame, max: Math.min(nextStart - clipEnd(clip), sourceRoom) };
}

/** Clamps a time into a range, landing on a frame inside it. Null if the range holds no frame. */
export function clampToFrameInRange(
  time: number,
  min: number,
  max: number,
  fps: number,
): number | null {
  const first = timeToFrameCeil(min, fps);
  const last = max === Infinity ? Infinity : timeToFrameFloor(max, fps);
  if (first > last) return null;
  return frameToTime(clamp(Math.round(time * fps), first, last), fps);
}

/**
 * Moves clip edges to the frame grid of a new project fps. Touching clips stay
 * touching, and clips shorter than a new frame grow to one frame. Expects sorted clips.
 */
export function alignClipsToGrid(clips: Clip[], fps: number): Clip[] {
  let previousEnd = 0;
  return clips.map((clip) => {
    const startTime = Math.max(snapToFrame(clip.startTime, fps), previousEnd);
    const end = Math.max(snapToFrame(clipEnd(clip), fps), startTime + frameDuration(fps));
    previousEnd = end;
    return { ...trimClip(clip, 'end', end - startTime - clip.duration), startTime };
  });
}

/** Cuts a clip in two. `time` is a timeline position strictly inside the clip. */
export function splitClip(clip: Clip, time: number): [left: Clip, right: Clip] {
  const left = trimClip(clip, 'end', time - clipEnd(clip));
  const right = { ...trimClip(clip, 'start', time - clip.startTime), id: createId() };

  // What belongs to the outer edges must not repeat at the cut.
  if (isTimedClip(left)) left.fadeOut = 0;
  if (isTimedClip(right)) right.fadeIn = 0;
  if ('animations' in left) {
    left.animations = { ...left.animations, out: null };
  }
  if ('animations' in right) {
    right.animations = { ...right.animations, in: null };
    right.transitionIn = null;
  }
  return [left, right];
}
