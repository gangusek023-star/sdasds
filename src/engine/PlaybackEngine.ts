import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { MediaAsset, VisualClip } from '@/types/editor';
import { clamp, snapToFrameFloor } from '@/utils/time';
import { AudioEngine } from './AudioEngine';
import { CanvasRenderer } from './CanvasRenderer';
import { clearRasterCache } from './rasterize';
import { VideoPool } from './VideoPool';

const AUDIO_LOOKAHEAD = 3;
const MAX_PREVIEW_SIDE = 1920;

/** Drives the preview. The audio clock is the master; pictures follow it. */
class PlaybackEngine {
  private audioEngine: AudioEngine | null = null;
  private renderer: CanvasRenderer | null = null;
  private readonly pool = new VideoPool(() => this.requestRender());
  private anchorTime = 0;
  private anchorClock = 0;
  private renderQueued = false;
  private suspended = false;
  private audioRestart: ReturnType<typeof setTimeout> | undefined;
  readonly canvas = document.createElement('canvas');

  constructor() {
    this.canvas.className = 'block h-full w-full';
    useProjectStore.subscribe(({ project }, previous) => {
      if (project === previous.project) return;
      this.requestRender();
      const soundChanged =
        project.tracks !== previous.project.tracks ||
        project.mediaAssets.length !== previous.project.mediaAssets.length;
      if (soundChanged && useEditorUIStore.getState().isPlaying) {
        clearTimeout(this.audioRestart);
        this.audioRestart = setTimeout(() => this.restart(), 120);
      }
    });
    useEditorUIStore.subscribe((state, previous) => {
      if (state.isPlaying !== previous.isPlaying || state.playbackRate !== previous.playbackRate) {
        if (state.isPlaying) void this.start();
        else this.halt();
      } else if (state.playhead !== previous.playhead && !this.ownUpdate) {
        if (state.isPlaying) this.restart();
        this.requestRender();
      } else if (
        state.previewQuality !== previous.previewQuality ||
        state.previewTime !== previous.previewTime
      ) {
        this.requestRender();
      }
    });
    document.fonts.addEventListener('loadingdone', () => {
      clearRasterCache();
      this.requestRender();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) useEditorUIStore.getState().pause();
      else this.requestRender();
    });
  }

  private tickRequest = 0;
  /** True while the engine itself moves the playhead. */
  private ownUpdate = false;

  private get audio(): AudioEngine {
    this.audioEngine ??= new AudioEngine();
    return this.audioEngine;
  }

  /** Peak output level, 0..1. */
  level(): number {
    return this.audioEngine?.level() ?? 0;
  }

  private async start(): Promise<void> {
    const { project } = useProjectStore.getState();
    const { playhead, playbackRate } = useEditorUIStore.getState();
    await this.audio.context.resume();
    if (!useEditorUIStore.getState().isPlaying) return;
    const atEnd = playhead >= project.duration - 1 / project.fps;
    if (playbackRate > 0 && atEnd) this.setPlayhead(0);
    this.restart();
    cancelAnimationFrame(this.tickRequest);
    this.tickRequest = requestAnimationFrame(this.tick);
  }

  private restart(): void {
    this.anchorTime = useEditorUIStore.getState().playhead;
    this.anchorClock = this.audio.context.currentTime + 0.05;
    this.audio.start();
  }

  private halt(): void {
    clearTimeout(this.audioRestart);
    this.audioEngine?.stop();
    const { project } = useProjectStore.getState();
    this.setPlayhead(snapToFrameFloor(useEditorUIStore.getState().playhead, project.fps));
    this.requestRender();
  }

  private setPlayhead(time: number): void {
    this.ownUpdate = true;
    useEditorUIStore.getState().setPlayhead(time);
    this.ownUpdate = false;
  }

  private readonly tick = (): void => {
    const { isPlaying, playbackRate } = useEditorUIStore.getState();
    if (!isPlaying || this.suspended) return;
    const { project } = useProjectStore.getState();
    const elapsed = Math.max(0, this.audio.context.currentTime - this.anchorClock);
    const time = clamp(this.anchorTime + elapsed * playbackRate, 0, project.duration);
    this.setPlayhead(time);
    if (playbackRate === 1) {
      const zeroAt = this.anchorClock - this.anchorTime;
      this.audio.schedule(project, time, zeroAt, AUDIO_LOOKAHEAD);
    }
    this.draw(time, playbackRate, true);
    if ((playbackRate > 0 && time >= project.duration) || (playbackRate < 0 && time <= 0)) {
      useEditorUIStore.getState().pause();
      return;
    }
    this.tickRequest = requestAnimationFrame(this.tick);
  };

  requestRender(): void {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      const { isPlaying, playhead, previewTime } = useEditorUIStore.getState();
      if (!isPlaying && !this.suspended) this.draw(previewTime ?? playhead, 1, false);
    });
  }

  private draw(time: number, rate: number, playing: boolean): void {
    const { project } = useProjectStore.getState();
    const { previewQuality } = useEditorUIStore.getState();
    const fit = Math.min(1, MAX_PREVIEW_SIDE / Math.max(project.width, project.height));
    const scale = fit * previewQuality;
    this.renderer ??= new CanvasRenderer(this.canvas);
    this.renderer.resize(
      Math.max(2, Math.round(project.width * scale)),
      Math.max(2, Math.round(project.height * scale)),
    );
    this.pool.sync(project, time, rate, playing);
    this.renderer.render(project, time, this.pool.lookup);
  }

  /** Frees decoders while an export needs them. */
  suspend(): void {
    useEditorUIStore.getState().pause();
    this.suspended = true;
    this.pool.clear();
  }

  resume(): void {
    this.suspended = false;
    this.requestRender();
  }

  /** Drops media of the closed project. */
  reset(): void {
    useEditorUIStore.getState().pause();
    this.pool.clear();
    this.requestRender();
  }

  capture(type: 'image/jpeg' | 'image/png', maxSide: number): Promise<Blob | null> {
    const scale = Math.min(1, maxSide / Math.max(this.canvas.width, this.canvas.height));
    const copy = document.createElement('canvas');
    copy.width = Math.max(1, Math.round(this.canvas.width * scale));
    copy.height = Math.max(1, Math.round(this.canvas.height * scale));
    copy.getContext('2d')?.drawImage(this.canvas, 0, 0, copy.width, copy.height);
    return new Promise((resolve) => copy.toBlob(resolve, type, 0.75));
  }

  /** Colour of a clip's source picture at (u, v) from its top-left corner, as #RRGGBB. */
  pickSourceColor(clip: VisualClip, asset: MediaAsset, u: number, v: number): string | null {
    const image = this.pool.lookup(clip, asset)?.image;
    if (!(image instanceof HTMLVideoElement) && !(image instanceof HTMLCanvasElement)) return null;
    const width = image instanceof HTMLVideoElement ? image.videoWidth : image.width;
    const height = image instanceof HTMLVideoElement ? image.videoHeight : image.height;
    const pixel = document.createElement('canvas');
    pixel.width = pixel.height = 1;
    const context = pixel.getContext('2d');
    if (!context) return null;
    // Averaging a small square evens out compression noise.
    context.drawImage(image, u * width - 4, v * height - 4, 8, 8, 0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
    return `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
  }
}

export const playbackEngine = new PlaybackEngine();
