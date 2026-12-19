import {
  AudioBufferSource,
  BufferTarget,
  canEncodeAudio,
  canEncodeVideo,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  WebMOutputFormat,
} from 'mediabunny';
import type { ExportResolution, ExportSettings, Project } from '@/types/editor';
import { audibleClips, mixDown } from './AudioEngine';
import { CanvasRenderer } from './CanvasRenderer';
import { ExportFrames } from './ExportFrames';
import { encodeWithFFmpeg } from './FFmpegExporter';

export interface ExportJob {
  project: Project;
  settings: ExportSettings;
  /** Project time range. */
  start: number;
  end: number;
  signal: AbortSignal;
  onProgress: (progress: number) => void;
  onLog: (line: string) => void;
}

/** One picture sequence and one soundtrack, ready for any encoder. */
export interface RenderedMedia {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  duration: number;
  hasAudio: boolean;
  videoBitrate: number;
  renderFrame: (index: number) => Promise<void>;
  renderAudio: (start: number, end: number) => Promise<AudioBuffer>;
}

export const SAMPLE_RATE = 48_000;
const SEGMENT_SECONDS = 5;
const SHORT_SIDE: Record<ExportResolution, number> = { '720p': 720, '1080p': 1080, '4k': 2160 };
const BITS_PER_PIXEL = { low: 0.05, medium: 0.09, high: 0.15 } as const;

/** "1080p" names the shorter side, so vertical videos keep their shape. */
export function outputSize(project: Project, resolution: ExportResolution) {
  const scale = SHORT_SIDE[resolution] / Math.min(project.width, project.height);
  const even = (value: number) => Math.round((value * scale) / 2) * 2;
  return { width: even(project.width), height: even(project.height) };
}

export function videoBitrate(project: Project, settings: ExportSettings): number {
  if (settings.quality === 'custom') return settings.bitrate * 1000;
  const { width, height } = outputSize(project, settings.resolution);
  return Math.round(width * height * settings.fps * BITS_PER_PIXEL[settings.quality]);
}

async function encodeWithWebCodecs(media: RenderedMedia, job: ExportJob): Promise<Blob> {
  const { settings, signal } = job;
  const isMp4 = settings.format === 'mp4';
  const target = new BufferTarget();
  const output = new Output({
    format: isMp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target,
  });
  try {
    const video = new CanvasSource(media.canvas, {
      codec: isMp4 ? 'avc' : 'vp9',
      quality: new Quality({ bitrate: media.videoBitrate }),
      keyFrameInterval: 2,
    });
    output.addVideoTrack(video, { frameRate: media.fps });

    let audio: AudioBufferSource | null = null;
    if (media.hasAudio) {
      const quality = new Quality({ bitrate: settings.audioBitrate * 1000 });
      const codec = isMp4 ? 'aac' : 'opus';
      const options = { numberOfChannels: 2, sampleRate: SAMPLE_RATE, quality };
      if (codec === 'aac' && !(await canEncodeAudio('aac', options))) {
        job.onLog('Brak systemowego kodera AAC, używam wbudowanego.');
        const { registerAacEncoder } = await import('@mediabunny/aac-encoder');
        registerAacEncoder();
      }
      audio = new AudioBufferSource({ codec, quality });
      output.addAudioTrack(audio);
    }
    await output.start();

    const framesPerSegment = media.fps * SEGMENT_SECONDS;
    for (let first = 0; first < media.frameCount; first += framesPerSegment) {
      const last = Math.min(media.frameCount, first + framesPerSegment);
      if (audio) {
        const end = last === media.frameCount ? media.duration : last / media.fps;
        await audio.add(await media.renderAudio(first / media.fps, end));
      }
      for (let index = first; index < last; index += 1) {
        signal.throwIfAborted();
        await media.renderFrame(index);
        await video.add(index / media.fps, 1 / media.fps);
        job.onProgress((index + 1) / media.frameCount);
      }
    }
    await output.finalize();
  } catch (error) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel();
    throw error;
  }
  if (!target.buffer) throw new Error('Koder nie zwrócił danych.');
  return new Blob([target.buffer], { type: isMp4 ? 'video/mp4' : 'video/webm' });
}

export async function exportProject(job: ExportJob): Promise<Blob> {
  const { project, settings, start, end, signal, onLog } = job;
  const { width, height } = outputSize(project, settings.resolution);
  const { fps } = settings;
  const duration = end - start;
  const frameCount = Math.max(1, Math.round(duration * fps));
  const bitrate = videoBitrate(project, settings);
  const frameTime = (index: number) => start + index / fps;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const renderer = new CanvasRenderer(canvas);
  const frames = new ExportFrames(
    project,
    Array.from({ length: frameCount }, (_, index) => frameTime(index)),
    { width, height },
  );
  const media: RenderedMedia = {
    canvas,
    width,
    height,
    fps,
    frameCount,
    duration,
    videoBitrate: bitrate,
    hasAudio: audibleClips(project).some(
      ({ clip }) => clip.startTime < end && clip.startTime + clip.duration > start,
    ),
    renderFrame: async (index) => {
      const time = frameTime(index);
      await frames.prepare(time);
      renderer.render(project, time, frames.lookup);
    },
    renderAudio: (from, to) => mixDown(project, start + from, start + to, SAMPLE_RATE),
  };

  onLog(`Obraz ${width}×${height}, ${fps} kl./s, ${frameCount} klatek, ${Math.round(bitrate / 1000)} kb/s.`);
  try {
    let engine = settings.engine;
    if (engine === 'webcodecs') {
      const supported =
        typeof VideoEncoder === 'function' &&
        (await canEncodeVideo(settings.format === 'mp4' ? 'avc' : 'vp9', {
          width,
          height,
          frameRate: fps,
          quality: new Quality({ bitrate }),
        }));
      if (!supported) {
        onLog('Urządzenie nie koduje tego formatu przez WebCodecs, przełączam na FFmpeg.');
        engine = 'ffmpeg';
      }
    }
    onLog(engine === 'webcodecs' ? 'Koder: WebCodecs.' : 'Koder: FFmpeg.wasm.');
    const blob =
      engine === 'webcodecs'
        ? await encodeWithWebCodecs(media, job)
        : await encodeWithFFmpeg(media, job);
    signal.throwIfAborted();
    onLog(`Gotowe: ${(blob.size / 1024 / 1024).toFixed(1)} MB.`);
    return blob;
  } finally {
    frames.close();
    renderer.dispose();
  }
}
