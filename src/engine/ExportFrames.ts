import { CanvasSink, type WrappedCanvas } from 'mediabunny';
import type { Id, MediaAsset, Project, VideoClip, VisualClip } from '@/types/editor';
import type { SourceFrame } from './CanvasRenderer';
import { createVideoElement, openMedia, seekTo } from './mediaFiles';
import { clampedSourceTime, sceneAt, sceneClips } from './scene';
import { loadImageCanvas } from './VideoPool';

interface ClipReader {
  next: () => Promise<TexImageSource | null>;
  close: () => void;
}

/** Decodes exactly the source frames an export needs, in order. */
export class ExportFrames {
  private readonly times = new Map<Id, number[]>();
  private readonly readers = new Map<Id, ClipReader>();
  private readonly images = new Map<Id, HTMLCanvasElement>();
  private current = new Map<Id, SourceFrame>();
  private version = 0;

  constructor(
    private readonly project: Project,
    frameTimes: readonly number[],
    private readonly outputSize: { width: number; height: number },
  ) {
    for (const time of frameTimes) {
      for (const { clip, asset } of this.videoClipsAt(time)) {
        const list = this.times.get(clip.id) ?? [];
        list.push(clampedSourceTime(clip, asset, time) + 0.001);
        this.times.set(clip.id, list);
      }
    }
  }

  private videoClipsAt(time: number): { clip: VideoClip; asset: MediaAsset }[] {
    return sceneClips(sceneAt(this.project, time)).flatMap((clip) => {
      if (clip.type !== 'video') return [];
      const asset = this.assetOf(clip.assetId);
      return asset?.objectUrl ? [{ clip, asset }] : [];
    });
  }

  private assetOf(id: Id): MediaAsset | undefined {
    return this.project.mediaAssets.find((asset) => asset.id === id);
  }

  async prepare(time: number): Promise<void> {
    const items = sceneClips(sceneAt(this.project, time));
    const next = new Map<Id, SourceFrame>();
    for (const clip of items) {
      if (clip.type !== 'image') continue;
      const asset = this.assetOf(clip.assetId);
      if (!asset?.objectUrl) continue;
      let image = this.images.get(asset.id);
      if (!image) {
        image = await loadImageCanvas(asset);
        this.images.set(asset.id, image);
      }
      next.set(clip.id, { image, version: asset.id });
    }
    await Promise.all(
      this.videoClipsAt(time).map(async ({ clip, asset }) => {
        let reader = this.readers.get(clip.id);
        if (!reader) {
          reader = await this.openReader(asset, this.times.get(clip.id) ?? []);
          this.readers.set(clip.id, reader);
        }
        const image = await reader.next();
        this.version += 1;
        if (image) next.set(clip.id, { image, version: this.version });
      }),
    );
    // Decoders of finished clips are closed early; phones have only a few.
    for (const [id, reader] of this.readers) {
      if (!next.has(id)) {
        reader.close();
        this.readers.delete(id);
      }
    }
    this.current = next;
  }

  private async openReader(asset: MediaAsset, times: number[]): Promise<ClipReader> {
    const media = await openMedia(asset.id);
    if (media?.video) {
      const first = await media.video.getFirstTimestamp();
      // Decoding at full size is wasteful when the output is much smaller.
      const limit = Math.max(this.outputSize.width, this.outputSize.height) * 1.5;
      const scale = Math.min(1, limit / Math.max(asset.width, asset.height));
      const sink = new CanvasSink(media.video, {
        width: Math.max(2, Math.round(asset.width * scale)),
        height: Math.max(2, Math.round(asset.height * scale)),
        fit: 'fill',
        poolSize: 2,
      });
      const frames = sink.canvasesAtTimestamps(times.map((time) => Math.max(time, first)));
      let last: WrappedCanvas | null = null;
      return {
        next: async () => {
          const { value } = await frames.next();
          last = value ?? last;
          return last?.canvas ?? null;
        },
        close: () => void frames.return(undefined),
      };
    }
    const video = await createVideoElement(asset.objectUrl ?? '');
    let index = 0;
    return {
      next: async () => {
        const time = times[index];
        index += 1;
        if (time !== undefined) await seekTo(video, time);
        return video;
      },
      close: () => {
        video.removeAttribute('src');
        video.load();
      },
    };
  }

  readonly lookup = (clip: VisualClip): SourceFrame | null => this.current.get(clip.id) ?? null;

  close(): void {
    for (const reader of this.readers.values()) reader.close();
    this.readers.clear();
  }
}
