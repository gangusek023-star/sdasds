import { describe, expect, it } from 'vitest';
import { interpolateKeyframes } from '@/engine/KeyframeInterpolator';
import { formatCaptions, parseCaptions } from '@/engine/SrtParser';
import { detectBeats, findSilences } from '@/engine/soundAnalysis';
import type { Keyframe } from '@/types/editor';

const frame = (time: number, value: number, easing: Keyframe['easing'] = 'linear'): Keyframe => ({
  id: String(time),
  time,
  value,
  easing,
});

describe('interpolateKeyframes', () => {
  it('uses the default without keyframes and holds the outer values', () => {
    expect(interpolateKeyframes(undefined, 1, 7)).toBe(7);
    expect(interpolateKeyframes([], 1, 7)).toBe(7);
    const frames = [frame(1, 10), frame(3, 30)];
    expect(interpolateKeyframes(frames, 0, 7)).toBe(10);
    expect(interpolateKeyframes(frames, 9, 7)).toBe(30);
    expect(interpolateKeyframes(frames, 2, 7)).toBe(20);
  });

  it('applies the easing of the keyframe the segment starts from', () => {
    expect(interpolateKeyframes([frame(0, 0, 'easeIn'), frame(1, 1)], 0.5, 0)).toBeLessThan(0.45);
    expect(interpolateKeyframes([frame(0, 0, 'easeOut'), frame(1, 1)], 0.5, 0)).toBeGreaterThan(0.55);
    const custom: Keyframe = { ...frame(0, 0, 'bezier'), bezierControls: [0.5, 1.6, 0.5, 1.6] };
    expect(interpolateKeyframes([custom, frame(1, 1)], 0.6, 0)).toBeGreaterThan(1);
  });
});

describe('captions', () => {
  it('reads SRT with BOM, CRLF, tags and broken cues', () => {
    const source =
      '\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Zażółć</i>\r\ngęślą\r\n\r\n2\r\nbroken\r\n\r\n3\r\n00:01:00,000 --> 00:01:02,250\r\nB\r\n';
    expect(parseCaptions(source)).toEqual([
      { start: 1.5, end: 3, text: 'Zażółć\ngęślą' },
      { start: 60, end: 62.25, text: 'B' },
    ]);
  });

  it('reads VTT without hours and with settings', () => {
    expect(parseCaptions('WEBVTT\n\n00:01.000 --> 00:02.500 align:start\nHej &amp; cześć')).toEqual([
      { start: 1, end: 2.5, text: 'Hej & cześć' },
    ]);
  });

  it.each(['srt', 'vtt'] as const)('round-trips %s', (format) => {
    const captions = [
      { start: 0.0333, end: 1.9996, text: 'A\nB' },
      { start: 3661.5, end: 3662, text: 'C' },
    ];
    const parsed = parseCaptions(formatCaptions(captions, format));
    expect(parsed.map((caption) => caption.text)).toEqual(['A\nB', 'C']);
    expect(parsed[0]!.end).toBeCloseTo(2, 3);
    expect(parsed[1]!.start).toBeCloseTo(3661.5, 3);
  });
});

describe('sound analysis', () => {
  const RATE = 60;

  it('finds the tempo and phase of steady hits', () => {
    const duration = 30;
    const period = 60 / 112;
    const peaks = Float32Array.from({ length: duration * RATE }, (_, i) => {
      const sinceBeat = (i / RATE - 0.2 + period * 10) % period;
      return 0.15 + 0.8 * Math.exp(-sinceBeat * 18);
    });
    const beats = detectBeats(peaks, duration);
    const average = (beats.at(-1)! - beats[0]!) / (beats.length - 1);
    const ratio = average / period;
    expect([0.5, 1, 2].some((multiple) => Math.abs(ratio - multiple) < 0.01)).toBe(true);
    const offset = (((beats[0]! - 0.2) % period) + period) % period;
    expect(Math.min(offset, period - offset)).toBeLessThan(0.04);
  });

  it('finds no beat in a constant tone', () => {
    expect(detectBeats(new Float32Array(1800).fill(0.5), 30)).toEqual([]);
  });

  it('finds pauses but leaves air around speech', () => {
    const peaks = Float32Array.from({ length: 10 * RATE }, (_, i) => (i / RATE > 4 && i / RATE < 6 ? 0.001 : 0.5));
    const [pause, ...rest] = findSilences(peaks, 10);
    expect(rest).toEqual([]);
    expect(pause!.start).toBeCloseTo(4.13, 1);
    expect(pause!.end).toBeCloseTo(5.88, 1);
  });
});
