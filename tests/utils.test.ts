import { describe, expect, it } from 'vitest';
import type { SpeedPoint } from '@/types/editor';
import { advanceSource, applyEasing, cubicBezier, playedDuration } from '@/utils/curves';
import { formatDuration, formatTimecode, parseTimecode } from '@/utils/time';

describe('timecode', () => {
  it('formats frames, minutes and hours', () => {
    expect(formatTimecode(0, 30)).toBe('00:00:00');
    expect(formatTimecode(61.5, 30)).toBe('01:01:15');
    expect(formatTimecode(3600 + 2 / 24, 24)).toBe('01:00:00:02');
    expect(formatTimecode(-1, 30)).toBe('00:00:00');
  });

  it.each([24, 25, 30, 50, 60])('round-trips every frame at %i fps', (fps) => {
    for (let frame = 0; frame < fps * 130; frame += 1) {
      const time = frame / fps;
      expect(parseTimecode(formatTimecode(time, fps), fps)).toBeCloseTo(time, 9);
    }
  });

  it('rejects malformed timecodes', () => {
    for (const text of ['', '12', '00:61:00', '00:00:30', 'aa:bb:cc', '1:75:00:00']) {
      expect(parseTimecode(text, 30)).toBeNull();
    }
  });

  it('formats media durations', () => {
    expect(formatDuration(7)).toBe('0:07');
    expect(formatDuration(3723)).toBe('1:02:03');
  });
});

describe('easing', () => {
  it('keeps the end points and is symmetric for easeInOut', () => {
    for (const easing of ['linear', 'easeIn', 'easeOut', 'easeInOut'] as const) {
      expect(applyEasing(0, easing)).toBe(0);
      expect(applyEasing(1, easing)).toBe(1);
    }
    expect(applyEasing(0.5, 'easeInOut')).toBeCloseTo(0.5, 6);
    // Reference value of CSS `ease` at x = 0.5.
    expect(cubicBezier(0.5, [0.25, 0.1, 0.25, 1])).toBeCloseTo(0.8024, 3);
  });

  it('converges on near-vertical curves', () => {
    const steep = cubicBezier(0.5, [1, 0, 0, 1]);
    expect(steep).toBeCloseTo(0.5, 4);
    expect(cubicBezier(0.49, [1, 0, 0, 1])).toBeLessThan(steep);
  });
});

describe('speed', () => {
  const point = (sourceTime: number, speed: number): SpeedPoint => ({
    id: String(sourceTime),
    sourceTime,
    speed,
    bezierControls: [0, 0, 1, 1],
  });

  it('handles constant speed', () => {
    const settings = { speed: 2, speedCurve: [] };
    expect(playedDuration(settings, 1, 5)).toBe(2);
    expect(advanceSource(settings, 1, 2)).toBe(5);
  });

  it('matches the analytic duration of a linear ramp', () => {
    const settings = { speed: 1, speedCurve: [point(0, 1), point(4, 3)] };
    // Integral of dx / (1 + x / 2) over 0..4 is 2 ln 3.
    expect(playedDuration(settings, 0, 4)).toBeCloseTo(2 * Math.log(3), 3);
  });

  it('inverts exactly, also outside the curve', () => {
    const settings = { speed: 1, speedCurve: [point(2, 0.5), point(4, 8), point(6, 1)] };
    for (let source = 0; source <= 10; source += 0.37) {
      const played = playedDuration(settings, 1, source);
      expect(advanceSource(settings, 1, played)).toBeCloseTo(source, 8);
    }
  });
});
