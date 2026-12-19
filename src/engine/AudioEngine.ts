/**
 * Clip audio is rendered in short chunks: source decoding, speed, reversal, gate,
 * volume, fades and pan happen in samples, filters and EQ in Web Audio. Preview
 * and export schedule the same chunks, so they sound the same.
 */
import { AudioBufferSink } from 'mediabunny';
import type { Clip, Id, MediaAsset, Project, TimedClip, Track } from '@/types/editor';
import { clipEnd, isTimedClip, sourceTimeAt } from '@/utils/clips';
import { clamp } from '@/utils/time';
import { getMediaBlob, openMedia } from './mediaFiles';
import { audioValueAt, transitionBefore } from './scene';

/** Chunk length on the clip's own timeline. */
export const CHUNK_SECONDS = 2;
/** Neighbouring chunks overlap and crossfade by this much. */
const CROSSFADE = 0.01;
const BLOCK_SECONDS = 5;
const MAX_CACHED_BLOCKS = 48;

interface SourceBlock {
  channels: [Float32Array, Float32Array];
  sampleRate: number;
}

const blocks = new Map<string, Promise<SourceBlock | null>>();
const wholeFiles = new Map<Id, Promise<AudioBuffer | null>>();

export function clearAudioCache(): void {
  blocks.clear();
  wholeFiles.clear();
}

function decodeWholeFile(assetId: Id): Promise<AudioBuffer | null> {
  let decoded = wholeFiles.get(assetId);
  if (!decoded) {
    decoded = (async () => {
      const blob = getMediaBlob(assetId);
      if (!blob) return null;
      try {
        return await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await blob.arrayBuffer());
      } catch {
        return null;
      }
    })();
    wholeFiles.set(assetId, decoded);
  }
  return decoded;
}

async function decodeBlock(assetId: Id, index: number): Promise<SourceBlock | null> {
  const start = index * BLOCK_SECONDS;
  const media = await openMedia(assetId);
  const copyInto = (block: SourceBlock, buffer: AudioBuffer, timestamp: number) => {
    const offset = Math.round((timestamp - start) * block.sampleRate);
    block.channels.forEach((target, channel) => {
      const source = buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1));
      const from = Math.max(0, -offset);
      const to = Math.min(source.length, target.length - offset);
      if (to > from) target.set(source.subarray(from, to), offset + from);
    });
  };
  const createBlock = (sampleRate: number): SourceBlock => {
    const length = Math.ceil(BLOCK_SECONDS * sampleRate);
    return { channels: [new Float32Array(length), new Float32Array(length)], sampleRate };
  };

  if (media?.audio) {
    let block: SourceBlock | null = null;
    const sink = new AudioBufferSink(media.audio);
    for await (const { buffer, timestamp } of sink.buffers(start, start + BLOCK_SECONDS)) {
      block ??= createBlock(buffer.sampleRate);
      copyInto(block, buffer, timestamp);
    }
    return block;
  }
  const whole = await decodeWholeFile(assetId);
  if (!whole) return null;
  const block = createBlock(whole.sampleRate);
  copyInto(block, whole, 0);
  return block;
}

function getBlock(assetId: Id, index: number): Promise<SourceBlock | null> {
  const key = `${assetId}:${index}`;
  let block = blocks.get(key);
  if (block) blocks.delete(key);
  else block = decodeBlock(assetId, index).catch(() => null);
  blocks.set(key, block);
  if (blocks.size > MAX_CACHED_BLOCKS) {
    const oldest = blocks.keys().next().value;
    if (oldest !== undefined) blocks.delete(oldest);
  }
  return block;
}

interface SourceSpan {
  channels: Float32Array[];
  sampleRate: number;
  start: number;
}

async function readSource(assetId: Id, start: number, end: number): Promise<SourceSpan | null> {
  const firstBlock = Math.max(0, Math.floor(start / BLOCK_SECONDS));
  const lastBlock = Math.max(firstBlock, Math.floor(end / BLOCK_SECONDS));
  const parts = await Promise.all(
    Array.from({ length: lastBlock - firstBlock + 1 }, (_, i) => getBlock(assetId, firstBlock + i)),
  );
  const sampleRate = parts.find((part) => part !== null)?.sampleRate;
  if (!sampleRate) return null;
  const from = Math.floor(start * sampleRate);
  const length = Math.max(1, Math.ceil(end * sampleRate) - from);
  const channels = [new Float32Array(length), new Float32Array(length)];
  parts.forEach((part, i) => {
    if (!part) return;
    const blockStart = Math.round((firstBlock + i) * BLOCK_SECONDS * sampleRate);
    part.channels.forEach((source, channel) => {
      const offset = blockStart - from;
      const begin = Math.max(0, -offset);
      const finish = Math.min(source.length, length - offset);
      if (finish > begin) channels[channel]!.set(source.subarray(begin, finish), offset + begin);
    });
  });
  return { channels, sampleRate, start: from / sampleRate };
}

/** Catmull-Rom interpolation; exact at whole sample positions. */
function sampleAt(data: Float32Array, position: number): number {
  const index = Math.floor(position);
  const t = position - index;
  const b = data[index] ?? 0;
  if (t === 0) return b;
  const a = data[index - 1] ?? b;
  const c = data[index + 1] ?? 0;
  const d = data[index + 2] ?? c;
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/**
 * Changes speed without changing pitch (WSOLA). `positionAt(i)` gives the source
 * sample wanted at output sample `i`; it must not decrease.
 */
export function timeStretch(
  channels: readonly Float32Array[],
  length: number,
  sampleRate: number,
  positionAt: (index: number) => number,
): Float32Array[] {
  const grain = Math.round(sampleRate * 0.04) & ~1;
  const hop = grain / 2;
  const search = Math.round(sampleRate * 0.01);
  const window = Float32Array.from(
    { length: grain },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / grain),
  );
  const output = channels.map(() => new Float32Array(length));
  const first = channels[0];
  if (!first) return output;
  const mono = channels.length > 1 ? first.map((value, i) => value + channels[1]![i]!) : first;

  let previousStart: number | null = null;
  for (let center = 0; center - hop < length; center += hop) {
    const wanted = Math.round(positionAt(center)) - hop;
    let start = wanted;
    if (previousStart !== null) {
      // The grain that continues the previous one most smoothly.
      const natural: number = previousStart + hop;
      let best = -Infinity;
      for (let shift = -search; shift <= search; shift += 4) {
        let correlation = 0;
        let energy = 1e-6;
        for (let i = 0; i < hop; i += 8) {
          const candidate = mono[wanted + shift + i] ?? 0;
          correlation += (mono[natural + i] ?? 0) * candidate;
          energy += candidate * candidate;
        }
        const score = correlation / Math.sqrt(energy);
        if (score > best) {
          best = score;
          start = wanted + shift;
        }
      }
    }
    for (const [channel, source] of channels.entries()) {
      const target = output[channel]!;
      for (let i = 0; i < grain; i += 1) {
        const at = center - hop + i;
        if (at >= 0 && at < length) target[at]! += (source[start + i] ?? 0) * window[i]!;
      }
    }
    previousStart = start;
  }
  return output;
}

function applyGate(channels: Float32Array[], sampleRate: number, thresholdDb: number): void {
  const threshold = 10 ** (thresholdDb / 20);
  const release = Math.exp(-1 / (sampleRate * 0.08));
  const attack = Math.exp(-1 / (sampleRate * 0.002));
  let level = threshold;
  let gain = 1;
  for (let i = 0; i < (channels[0]?.length ?? 0); i += 1) {
    const peak = Math.max(...channels.map((channel) => Math.abs(channel[i]!)));
    level = Math.max(peak, level * release);
    const target = level > threshold ? 1 : 0.05;
    const rate = target > gain ? attack : release;
    gain = target + (gain - target) * rate;
    for (const channel of channels) channel[i]! *= gain;
  }
}

/** Sound of both clips dips at a transition; returns the share left at `time`. */
function transitionGain(track: Track, clip: Clip, time: number): number {
  const index = track.clips.indexOf(clip);
  let gain = 1;
  const entering = transitionBefore(track.clips, index);
  if (entering) gain *= clamp((time - clip.startTime) / (entering.end - clip.startTime), 0, 1);
  const leaving = transitionBefore(track.clips, index + 1);
  if (leaving) gain *= clamp((clipEnd(clip) - time) / (clipEnd(clip) - leaving.start), 0, 1);
  return gain;
}

async function renderChunk(
  clip: TimedClip,
  track: Track,
  asset: MediaAsset,
  index: number,
  sampleRate: number,
): Promise<{ channels: Float32Array[]; localStart: number } | null> {
  const isFirst = index === 0;
  const isLast = (index + 1) * CHUNK_SECONDS >= clip.duration;
  const localStart = index * CHUNK_SECONDS - (isFirst ? 0 : CROSSFADE / 2);
  const localEnd = isLast ? clip.duration : (index + 1) * CHUNK_SECONDS + CROSSFADE / 2;
  const length = Math.max(1, Math.round((localEnd - localStart) * sampleRate));

  const edgeA = sourceTimeAt(clip, localStart);
  const edgeB = sourceTimeAt(clip, localEnd);
  const margin = 0.1;
  const span = await readSource(
    clip.assetId,
    Math.max(0, Math.min(edgeA, edgeB) - margin),
    Math.min(asset.duration, Math.max(edgeA, edgeB) + margin),
  );
  if (!span) return null;

  // Positions are sampled sparsely: evaluating the speed curve per sample is needlessly slow.
  const stride = 256;
  const knots = Float64Array.from({ length: Math.ceil(length / stride) + 2 }, (_, i) => {
    const source = sourceTimeAt(clip, localStart + (i * stride) / sampleRate);
    return (source - span.start) * span.sampleRate;
  });
  const positionAt = (sample: number): number => {
    const at = sample / stride;
    const knot = Math.min(Math.floor(at), knots.length - 2);
    return knots[knot]! + (knots[knot + 1]! - knots[knot]!) * (at - knot);
  };

  const changesSpeed = clip.speedCurve.length > 0 || Math.abs(clip.speed - 1) > 1e-3;
  let channels: Float32Array[];
  if (changesSpeed && clip.keepPitch) {
    const sourceLength = span.channels[0]?.length ?? 0;
    const input = clip.reversed ? span.channels.map((data) => data.slice().reverse()) : span.channels;
    const ratio = span.sampleRate / sampleRate;
    const direct = clip.reversed
      ? (sample: number) => sourceLength - 1 - positionAt(sample)
      : positionAt;
    // Stretch at the source rate, then convert to the output rate.
    const stretchedLength = Math.ceil(length * ratio) + 2;
    const stretched = timeStretch(input, stretchedLength, span.sampleRate, (i) => direct(i / ratio));
    channels = stretched.map((data) =>
      Float32Array.from({ length }, (_, i) => sampleAt(data, i * ratio)),
    );
  } else {
    channels = span.channels.map((data) =>
      Float32Array.from({ length }, (_, i) => sampleAt(data, positionAt(i))),
    );
  }

  if (clip.noiseReduction.enabled) {
    applyGate(channels, sampleRate, clip.noiseReduction.gateThresholdDb);
  }

  const gainAt = (sample: number): [number, number] => {
    const local = localStart + sample / sampleRate;
    let gain = audioValueAt(clip, 'volume', local) * transitionGain(track, clip, clip.startTime + local);
    if (clip.fadeIn > 0) gain *= clamp(local / clip.fadeIn, 0, 1);
    if (clip.fadeOut > 0) gain *= clamp((clip.duration - local) / clip.fadeOut, 0, 1);
    if (!isFirst) gain *= clamp((local - localStart) / CROSSFADE, 0, 1);
    if (!isLast) gain *= clamp((localEnd - local) / CROSSFADE, 0, 1);
    const pan = audioValueAt(clip, 'pan', local);
    return [gain * Math.min(1, 1 - pan), gain * Math.min(1, 1 + pan)];
  };
  const step = 32;
  let current = gainAt(0);
  for (let offset = 0; offset < length; offset += step) {
    const next = gainAt(offset + step);
    for (let i = offset; i < Math.min(length, offset + step); i += 1) {
      const blend = (i - offset) / step;
      channels[0]![i]! *= current[0] + (next[0] - current[0]) * blend;
      channels[1]![i]! *= current[1] + (next[1] - current[1]) * blend;
    }
    current = next;
  }
  return { channels, localStart };
}

/** Filters and equalizer of one clip. */
function createChain(context: BaseAudioContext, clip: TimedClip, destination: AudioNode): AudioNode {
  const nodes: BiquadFilterNode[] = [];
  const filter = (type: BiquadFilterType, frequency: number, gain = 0) => {
    const node = context.createBiquadFilter();
    node.type = type;
    node.frequency.value = Math.min(frequency, context.sampleRate / 2);
    node.gain.value = gain;
    nodes.push(node);
  };
  if (clip.noiseReduction.enabled) {
    filter('highpass', clip.noiseReduction.highPassHz);
    filter('lowpass', clip.noiseReduction.lowPassHz);
  }
  const { low, lowMid, mid, highMid, high } = clip.equalizer;
  if (low) filter('lowshelf', 100, low);
  if (lowMid) filter('peaking', 350, lowMid);
  if (mid) filter('peaking', 1200, mid);
  if (highMid) filter('peaking', 4000, highMid);
  if (high) filter('highshelf', 10000, high);
  nodes.forEach((node, i) => node.connect(nodes[i + 1] ?? destination));
  return nodes[0] ?? destination;
}

interface AudibleClip {
  clip: TimedClip;
  track: Track;
  asset: MediaAsset;
}

export function audibleClips(project: Project): AudibleClip[] {
  return project.tracks
    .filter((track) => !track.muted)
    .flatMap((track) =>
      track.clips.flatMap((clip) => {
        if (!isTimedClip(clip) || clip.muted) return [];
        const asset = project.mediaAssets.find((candidate) => candidate.id === clip.assetId);
        return asset?.hasAudio ? [{ clip, track, asset }] : [];
      }),
    );
}

function toAudioBuffer(context: BaseAudioContext, channels: Float32Array[]): AudioBuffer {
  const buffer = context.createBuffer(2, channels[0]?.length ?? 1, context.sampleRate);
  channels.forEach((data, channel) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, channel));
  return buffer;
}

/** Mixes [start, end) of the project to stereo. */
export async function mixDown(
  project: Project,
  start: number,
  end: number,
  sampleRate: number,
): Promise<AudioBuffer> {
  // Filters need a moment of earlier sound to settle.
  const preRoll = Math.min(start, 0.25);
  const origin = start - preRoll;
  const totalFrames = Math.round((end - origin) * sampleRate);
  const context = new OfflineAudioContext(2, Math.max(1, totalFrames), sampleRate);
  for (const { clip, track, asset } of audibleClips(project)) {
    if (clipEnd(clip) <= origin || clip.startTime >= end) continue;
    const chain = createChain(context, clip, context.destination);
    const first = Math.max(0, Math.floor((origin - clip.startTime - CROSSFADE) / CHUNK_SECONDS));
    for (let index = first; index * CHUNK_SECONDS < clip.duration; index += 1) {
      if (clip.startTime + index * CHUNK_SECONDS - CROSSFADE >= end) break;
      const chunk = await renderChunk(clip, track, asset, index, sampleRate);
      if (!chunk) continue;
      const node = context.createBufferSource();
      node.buffer = toAudioBuffer(context, chunk.channels);
      node.connect(chain);
      const when = clip.startTime + chunk.localStart - origin;
      node.start(Math.max(0, when), Math.max(0, -when));
    }
  }
  const rendered = await context.startRendering();
  const skip = Math.round(preRoll * sampleRate);
  if (skip === 0) return rendered;
  const result = new AudioBuffer({
    numberOfChannels: 2,
    length: Math.max(1, rendered.length - skip),
    sampleRate,
  });
  for (const channel of [0, 1]) {
    result.copyToChannel(rendered.getChannelData(channel).subarray(skip), channel);
  }
  return result;
}

/** Live playback of the project's sound, scheduled slightly ahead of the playhead. */
export class AudioEngine {
  readonly context = new AudioContext({ latencyHint: 'interactive' });
  private readonly master = this.context.createGain();
  private readonly analyser = this.context.createAnalyser();
  private session = 0;
  private output: GainNode | null = null;
  private readonly chains = new Map<Id, AudioNode>();
  private readonly scheduled = new Set<string>();

  constructor() {
    this.master.connect(this.analyser);
    this.analyser.connect(this.context.destination);
  }

  /** Peak level of what is playing now, 0..1. */
  level(): number {
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    return Math.min(1, data.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0));
  }

  start(): void {
    this.stop();
    this.output = this.context.createGain();
    this.output.connect(this.master);
  }

  stop(): void {
    this.session += 1;
    this.output?.disconnect();
    this.output = null;
    this.chains.clear();
    this.scheduled.clear();
  }

  /** Queues chunks due within `lookahead` seconds. `zeroAt` is the context time of project time 0. */
  schedule(project: Project, time: number, zeroAt: number, lookahead: number): void {
    const { output, session, context } = this;
    if (!output) return;
    for (const { clip, track, asset } of audibleClips(project)) {
      if (clipEnd(clip) <= time || clip.startTime > time + lookahead) continue;
      let chain = this.chains.get(clip.id);
      if (!chain) {
        chain = createChain(context, clip, output);
        this.chains.set(clip.id, chain);
      }
      const input = chain;
      const first = Math.max(0, Math.floor((time - clip.startTime) / CHUNK_SECONDS));
      for (let index = first; index * CHUNK_SECONDS < clip.duration; index += 1) {
        if (clip.startTime + index * CHUNK_SECONDS > time + lookahead) break;
        const key = `${clip.id}:${index}`;
        if (this.scheduled.has(key)) continue;
        this.scheduled.add(key);
        void renderChunk(clip, track, asset, index, context.sampleRate).then((chunk) => {
          if (!chunk || session !== this.session) return;
          const node = context.createBufferSource();
          node.buffer = toAudioBuffer(context, chunk.channels);
          node.connect(input);
          const when = zeroAt + clip.startTime + chunk.localStart;
          const late = Math.max(0, context.currentTime + 0.005 - when);
          if (late < node.buffer.duration) node.start(when + late, late);
        });
      }
    }
  }
}
