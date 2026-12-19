/** Works on the waveform peaks that every sound already has, so no decoding is needed. */

export interface Span {
  start: number;
  end: number;
}

const MIN_BPM = 70;
const MAX_BPM = 170;

/** Beat times of music with a steady tempo. Empty when no tempo stands out. */
export function detectBeats(peaks: Float32Array, duration: number): number[] {
  const rate = peaks.length / duration;
  if (peaks.length < rate * 4) return [];

  // Rises in level, measured against the local average, mark the hits.
  const onsets = new Float32Array(peaks.length);
  for (let i = 1; i < peaks.length; i += 1) onsets[i] = Math.max(0, peaks[i]! - peaks[i - 1]!);
  const mean = onsets.reduce((sum, value) => sum + value, 0) / onsets.length;
  for (let i = 0; i < onsets.length; i += 1) onsets[i] = Math.max(0, onsets[i]! - mean);

  const at = (position: number): number => {
    const index = Math.round(position);
    return Math.max(onsets[index - 1] ?? 0, onsets[index] ?? 0, onsets[index + 1] ?? 0);
  };
  const score = (period: number, phase: number): number => {
    let sum = 0;
    let count = 0;
    for (let position = phase; position < onsets.length; position += period) {
      sum += at(position);
      count += 1;
    }
    return sum / count;
  };

  let best = { score: 0, period: 0, phase: 0 };
  let total = 0;
  let tried = 0;
  for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm += 0.25) {
    const period = (60 / bpm) * rate;
    for (let phase = 0; phase < period; phase += 1) {
      const value = score(period, phase);
      total += value;
      tried += 1;
      if (value > best.score) best = { score: value, period, phase };
    }
  }
  if (best.score <= 0 || best.score < (total / tried) * 1.6) return [];
  const beats: number[] = [];
  for (let position = best.phase; position < peaks.length; position += best.period) {
    beats.push(position / rate);
  }
  return beats;
}

const SPEECH_PADDING = 0.12;

/** Pauses of at least `minimum` seconds, with a little air left around the speech. */
export function findSilences(peaks: Float32Array, duration: number, minimum = 0.5): Span[] {
  const rate = peaks.length / duration;
  const sorted = Float32Array.from(peaks).sort();
  const loud = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const noise = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
  const threshold = Math.max(0.008, Math.min(loud * 0.12, noise * 2.5 + 0.004));
  const silences: Span[] = [];
  let begin: number | null = null;
  for (let i = 0; i <= peaks.length; i += 1) {
    const quiet = i < peaks.length && peaks[i]! < threshold;
    if (quiet) begin ??= i;
    else if (begin !== null) {
      const start = begin === 0 ? 0 : begin / rate + SPEECH_PADDING;
      const end = i === peaks.length ? duration : i / rate - SPEECH_PADDING;
      if (end - start >= minimum) silences.push({ start, end });
      begin = null;
    }
  }
  return silences;
}
