import type { BezierControls, Easing, SpeedPoint } from '@/types/editor';
import { clamp } from './time';

export const MIN_SPEED = 0.1;
export const MAX_SPEED = 10;
export const LINEAR_CONTROLS: BezierControls = [0, 0, 1, 1];

const EASING_CONTROLS: Record<Exclude<Easing, 'bezier'>, BezierControls> = {
  linear: LINEAR_CONTROLS,
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
  easeInOut: [0.42, 0, 0.58, 1],
};

export const lerp = (from: number, to: number, amount: number): number =>
  from + (to - from) * amount;

const bezierAxis = (t: number, p1: number, p2: number): number => {
  const inverse = 1 - t;
  return 3 * inverse * inverse * t * p1 + 3 * inverse * t * t * p2 + t * t * t;
};

const bezierSlope = (t: number, p1: number, p2: number): number => {
  const inverse = 1 - t;
  return 3 * inverse * inverse * p1 + 6 * inverse * t * (p2 - p1) + 3 * t * t * (1 - p2);
};

/** y of a CSS-style cubic Bezier at horizontal position `x` (0..1). */
export function cubicBezier(x: number, controls: BezierControls): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const [rawX1, y1, rawX2, y2] = controls;
  // Keeping x within 0..1 is what guarantees a single y for every x.
  const x1 = clamp(rawX1, 0, 1);
  const x2 = clamp(rawX2, 0, 1);

  let t = x;
  for (let i = 0; i < 8; i += 1) {
    const error = bezierAxis(t, x1, x2) - x;
    if (Math.abs(error) < 1e-7) return bezierAxis(t, y1, y2);
    const slope = bezierSlope(t, x1, x2);
    if (Math.abs(slope) < 1e-6) break;
    t = clamp(t - error / slope, 0, 1);
  }

  // Newton stalls where the curve is nearly vertical; bisection always converges.
  let low = 0;
  let high = 1;
  for (let i = 0; i < 40; i += 1) {
    t = (low + high) / 2;
    if (bezierAxis(t, x1, x2) < x) low = t;
    else high = t;
  }
  return bezierAxis(t, y1, y2);
}

/** Maps linear progress 0..1 through an easing. */
export function applyEasing(
  progress: number,
  easing: Easing,
  controls: BezierControls = LINEAR_CONTROLS,
): number {
  if (easing === 'linear') return clamp(progress, 0, 1);
  return cubicBezier(progress, easing === 'bezier' ? controls : EASING_CONTROLS[easing]);
}

// ---------------------------------------------------------------------------
// Speed: conversion between source time and played time
// ---------------------------------------------------------------------------

export interface SpeedSettings {
  speed: number;
  speedCurve: SpeedPoint[];
}

const clampSpeed = (speed: number): number => clamp(speed, MIN_SPEED, MAX_SPEED);

/** `played[i]` is the playing time needed to get from `source[0]` to `source[i]`. */
interface SpeedTable {
  source: number[];
  played: number[];
  firstSpeed: number;
  lastSpeed: number;
}

const SAMPLES_PER_SEGMENT = 64;
const tableCache = new WeakMap<SpeedPoint[], SpeedTable>();

function buildSpeedTable(curve: SpeedPoint[]): SpeedTable {
  const points = [...curve].sort((a, b) => a.sourceTime - b.sourceTime);
  const first = points[0];
  if (!first) throw new Error('Krzywa prędkości nie może być pusta.');

  const source = [first.sourceTime];
  const played = [0];
  let previousSpeed = clampSpeed(first.speed);
  let elapsed = 0;

  for (let i = 1; i < points.length; i += 1) {
    const from = points[i - 1]!;
    const to = points[i]!;
    const step = (to.sourceTime - from.sourceTime) / SAMPLES_PER_SEGMENT;
    if (step <= 0) {
      previousSpeed = clampSpeed(to.speed);
      continue;
    }
    for (let sample = 1; sample <= SAMPLES_PER_SEGMENT; sample += 1) {
      const eased = cubicBezier(sample / SAMPLES_PER_SEGMENT, from.bezierControls);
      const speed = clampSpeed(lerp(from.speed, to.speed, eased));
      elapsed += (step * (1 / previousSpeed + 1 / speed)) / 2;
      source.push(from.sourceTime + step * sample);
      played.push(elapsed);
      previousSpeed = speed;
    }
  }
  return { source, played, firstSpeed: clampSpeed(first.speed), lastSpeed: previousSpeed };
}

function getSpeedTable(curve: SpeedPoint[]): SpeedTable {
  let table = tableCache.get(curve);
  if (!table) {
    table = buildSpeedTable(curve);
    tableCache.set(curve, table);
  }
  return table;
}

/** Piecewise-linear lookup in two ascending arrays, extended past both ends. */
function lookup(
  x: number,
  xs: number[],
  ys: number[],
  slopeBefore: number,
  slopeAfter: number,
): number {
  const last = xs.length - 1;
  if (x <= xs[0]!) return ys[0]! + (x - xs[0]!) * slopeBefore;
  if (x >= xs[last]!) return ys[last]! + (x - xs[last]!) * slopeAfter;
  let low = 0;
  let high = last;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (xs[middle]! <= x) low = middle;
    else high = middle;
  }
  return lerp(ys[low]!, ys[high]!, (x - xs[low]!) / (xs[high]! - xs[low]!));
}

/** Playing time of a source position, from an arbitrary but fixed origin. */
function sourceToPlayed({ speed, speedCurve }: SpeedSettings, sourceTime: number): number {
  if (speedCurve.length === 0) return sourceTime / clampSpeed(speed);
  const table = getSpeedTable(speedCurve);
  return lookup(sourceTime, table.source, table.played, 1 / table.firstSpeed, 1 / table.lastSpeed);
}

function playedToSource({ speed, speedCurve }: SpeedSettings, playedTime: number): number {
  if (speedCurve.length === 0) return playedTime * clampSpeed(speed);
  const table = getSpeedTable(speedCurve);
  return lookup(playedTime, table.played, table.source, table.firstSpeed, table.lastSpeed);
}

/** How long the source span takes to play. */
export const playedDuration = (
  settings: SpeedSettings,
  sourceStart: number,
  sourceEnd: number,
): number => sourceToPlayed(settings, sourceEnd) - sourceToPlayed(settings, sourceStart);

/** Source position reached from `sourceTime` after playing for `played` seconds (may be negative). */
export const advanceSource = (
  settings: SpeedSettings,
  sourceTime: number,
  played: number,
): number => playedToSource(settings, sourceToPlayed(settings, sourceTime) + played);
