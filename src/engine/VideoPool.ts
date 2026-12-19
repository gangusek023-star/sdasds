import type { Id, MediaAsset, Project, VideoClip, VisualClip } from '@/types/editor';
import { clipEnd, isTimedClip } from '@/utils/clips';
import { clamp } from '@/utils/time';
import type { SourceFrame } from './CanvasRenderer';
import { clampedSourceTime, sceneAt, sceneClips } from './scene';

interface PooledVideo {
  element: HTMLVideoElement;
  objectUrl: string;
  /** Target of a seek requested while another was still running. */
  pendingSeek: number | null;
  version: number;
}

const PREFETCH_SECONDS = 1.5;
/** Largest tolerated gap between picture and clock before seeking. */
const MAX_DRIFT = 0.12;

/** Media elements that feed the preview, one per clip near the playhead. */
export class VideoPool {
  private readonly videos = new Map<Id, PooledVideo>();
  private readonly images = new Map<string, HTMLCanvasElement | 'loading'>();

  /** `onFrame` runs when a picture arrives outside the playback loop. */
  constructor(private readonly onFrame: () => void) {}

  private getVideo(clip: VideoClip, asset: MediaAsset): PooledVideo | null {
    if (!asset.objectUrl) return null;
    const existing = this.videos.get(clip.id);
    if (existing?.objectUrl === asset.objectUrl) return existing;
    this.drop(clip.id);
    const element = document.createElement('video');
    element.muted = true;
    element.playsInline = true;
    element.preload = 'auto';
    element.src = asset.objectUrl;
    const pooled: PooledVideo = { element, objectUrl: asset.objectUrl, pendingSeek: null, version: 0 };
    const arrived = () => {
      pooled.version += 1;
      if (pooled.pendingSeek !== null) {
        element.currentTime = pooled.pendingSeek;
        pooled.pendingSeek = null;
      }
      this.onFrame();
    };
    element.addEventListener('seeked', arrived);
    element.addEventListener('loadeddata', arrived);
    this.videos.set(clip.id, pooled);
    return pooled;
  }

  private drop(clipId: Id): void {
    const pooled = this.videos.get(clipId);
    if (!pooled) return;
    pooled.element.pause();
    pooled.element.removeAttribute('src');
    pooled.element.load();
    this.videos.delete(clipId);
  }

  private seek(pooled: PooledVideo, time: number): void {
    if (pooled.element.seeking) pooled.pendingSeek = time;
    else if (Math.abs(pooled.element.currentTime - time) > 1e-3) pooled.element.currentTime = time;
  }

  /** Brings every needed element to project time `time`. */
  sync(project: Project, time: number, rate: number, playing: boolean): void {
    const visible = new Set<VisualClip>(sceneClips(sceneAt(project, time)));
    const needed = new Set<Id>();
    for (const track of project.tracks) {
      if (!track.visible) continue;
      for (const clip of track.clips) {
        if (clip.type !== 'video') continue;
        const isVisible = visible.has(clip);
        const distance = rate >= 0 ? clip.startTime - time : time - clipEnd(clip);
        if (!isVisible && (distance < 0 || distance > PREFETCH_SECONDS)) continue;
        const asset = project.mediaAssets.find((candidate) => candidate.id === clip.assetId);
        const pooled = asset && this.getVideo(clip, asset);
        if (!pooled) continue;
        needed.add(clip.id);
        this.syncClip(pooled, clip, asset, isVisible ? time : clip.startTime, rate, playing && isVisible);
      }
    }
    for (const id of this.videos.keys()) if (!needed.has(id)) this.drop(id);
  }

  private syncClip(
    pooled: PooledVideo,
    clip: VideoClip,
    asset: MediaAsset,
    time: number,
    rate: number,
    playing: boolean,
  ): void {
    const { element } = pooled;
    const target = clampedSourceTime(clip, asset, time);
    // Half a frame in, so rounding never lands on the previous picture.
    const seekTarget = target + 0.4 / (asset.fps ?? 30);
    const speed = (clampedSourceTime(clip, asset, time + 0.05) - target) / 0.05 * rate;
    // Elements cannot play backwards or at extreme rates, so those are stepped by seeking.
    if (!playing || speed < 0.07 || speed > 15) {
      if (!element.paused) element.pause();
      this.seek(pooled, seekTarget);
      return;
    }
    const drift = element.currentTime - target;
    if (Math.abs(drift) > MAX_DRIFT * Math.max(1, speed)) this.seek(pooled, seekTarget);
    // Small drift is absorbed by playing slightly faster or slower.
    const correction = Math.abs(drift) > 0.02 ? clamp(1 - drift, 0.9, 1.1) : 1;
    const playbackRate = clamp(speed * correction, 0.0625, 16);
    if (Math.abs(element.playbackRate - playbackRate) > 0.01) element.playbackRate = playbackRate;
    if (element.paused && element.readyState >= 2) void element.play().catch(() => undefined);
    pooled.version += 1;
  }

  readonly lookup = (clip: VisualClip, asset: MediaAsset): SourceFrame | null => {
    if (clip.type === 'image') return this.image(asset);
    if (!isTimedClip(clip)) return null;
    const pooled = this.videos.get(clip.id);
    if (!pooled || pooled.element.readyState < 2) return null;
    return { image: pooled.element, version: pooled.version };
  };

  private image(asset: MediaAsset): SourceFrame | null {
    const url = asset.objectUrl;
    if (!url) return null;
    const entry = this.images.get(url);
    if (entry && entry !== 'loading') return { image: entry, version: url };
    if (!entry) {
      this.images.set(url, 'loading');
      void loadImageCanvas(asset).then((canvas) => {
        this.images.set(url, canvas);
        this.onFrame();
      }, () => undefined);
    }
    return null;
  }

  clear(): void {
    for (const id of [...this.videos.keys()]) this.drop(id);
    this.images.clear();
  }
}

const MAX_IMAGE_SIDE = 4096;

/** WebGL ignores upload flags for ImageBitmap, hence the canvas. */
export async function loadImageCanvas(asset: MediaAsset): Promise<HTMLCanvasElement> {
  const image = new Image();
  image.src = asset.objectUrl ?? '';
  await image.decode();
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(asset.width, asset.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(asset.width * scale));
  canvas.height = Math.max(1, Math.round(asset.height * scale));
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
