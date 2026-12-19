/** Absorbs float error when a time is already meant to be on the frame grid. */
const FRAME_EPSILON = 1e-4;

export const frameDuration = (fps: number): number => 1 / fps;

export const timeToFrame = (time: number, fps: number): number => Math.round(time * fps);

/** Index of the frame being displayed at `time`. */
export const timeToFrameFloor = (time: number, fps: number): number =>
  Math.floor(time * fps + FRAME_EPSILON);

export const timeToFrameCeil = (time: number, fps: number): number =>
  Math.ceil(time * fps - FRAME_EPSILON);

export const frameToTime = (frame: number, fps: number): number => frame / fps;

export const snapToFrame = (time: number, fps: number): number =>
  frameToTime(timeToFrame(time, fps), fps);

export const snapToFrameFloor = (time: number, fps: number): number =>
  frameToTime(timeToFrameFloor(time, fps), fps);

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

const pad = (value: number): string => String(value).padStart(2, '0');

/** `MM:SS:FF`, or `HH:MM:SS:FF` from one hour up. Non-drop-frame. */
export function formatTimecode(time: number, fps: number): string {
  const nominalFps = Math.round(fps);
  const totalFrames = Math.max(0, timeToFrameFloor(time, fps));
  const frames = totalFrames % nominalFps;
  const totalSeconds = Math.floor(totalFrames / nominalFps);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const base = `${pad(minutes)}:${pad(totalSeconds % 60)}:${pad(frames)}`;
  return hours > 0 ? `${pad(hours)}:${base}` : base;
}

/** Inverse of `formatTimecode`. Returns null when the text is not a valid timecode. */
export function parseTimecode(text: string, fps: number): number | null {
  const match = /^(?:(\d+):)?(\d{1,3}):(\d{1,2}):(\d{1,2})$/.exec(text.trim());
  if (!match) return null;
  const nominalFps = Math.round(fps);
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const frames = Number(match[4]);
  if (seconds > 59 || frames >= nominalFps || (match[1] !== undefined && minutes > 59)) return null;
  return frameToTime((hours * 3600 + minutes * 60 + seconds) * nominalFps + frames, fps);
}

/** Compact length for media cards: `0:07`, `12:30`, `1:02:03`. */
export function formatDuration(time: number): string {
  const total = Math.max(0, Math.round(time));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = pad(total % 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${seconds}` : `${minutes}:${seconds}`;
}
