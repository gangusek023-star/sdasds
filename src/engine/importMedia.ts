import { saveDerived, saveMediaBlob, type StoredThumbnail } from '@/db/database';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { Id, MediaAsset, MediaType, Stabilization, VideoClip } from '@/types/editor';
import { createId } from '@/utils/factories';
import type { StabilizeMessage, StabilizeRequest } from '@/workers/stabilizeWorker';
import StabilizeWorker from '@/workers/stabilizeWorker?worker';
import type { ThumbnailMessage, ThumbnailRequest } from '@/workers/thumbnailWorker';
import ThumbnailWorker from '@/workers/thumbnailWorker?worker';
import type { WaveformMessage, WaveformRequest } from '@/workers/waveformWorker';
import WaveformWorker from '@/workers/waveformWorker?worker';
import { createVideoElement, getMediaBlob, openMedia, seekTo, setMediaBlob, waitForMedia } from './mediaFiles';

const THUMBNAIL_HEIGHT = 96;
const MAX_THUMBNAILS = 80;
const PEAKS_PER_SECOND = 60;
const MAX_PEAKS = 200_000;

const EXTENSIONS: Record<MediaType, RegExp> = {
  video: /\.(mp4|m4v|mov|webm|mkv|3gp|avi|ts)$/i,
  audio: /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac)$/i,
  image: /\.(jpe?g|png|webp|gif|avif|bmp|svg)$/i,
};

function detectType(file: File): MediaType | null {
  for (const type of ['video', 'audio', 'image'] as const) {
    if (file.type.startsWith(`${type}/`)) return type;
  }
  // Android file providers often report a generic MIME type.
  for (const type of ['video', 'audio', 'image'] as const) {
    if (EXTENSIONS[type].test(file.name)) return type;
  }
  return null;
}

type Probe = Pick<MediaAsset, 'type' | 'duration' | 'width' | 'height' | 'fps' | 'hasAudio'>;

async function probeImage(url: string): Promise<Probe> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return {
    type: 'image',
    duration: 0,
    width: image.naturalWidth || 1024,
    height: image.naturalHeight || 1024,
    fps: null,
    hasAudio: false,
  };
}

async function probeTimed(assetId: Id, type: 'video' | 'audio', url: string): Promise<Probe> {
  const media = await openMedia(assetId);
  if (media && (media.video || (type === 'audio' && media.audio)) && media.duration > 0) {
    if (!media.video) {
      return { type: 'audio', duration: media.duration, width: 0, height: 0, fps: null, hasAudio: true };
    }
    const [width, height, rate] = await Promise.all([
      media.video.getDisplayWidth(),
      media.video.getDisplayHeight(),
      media.video.computeFrameRateMetrics({ targetPacketCount: 120 }).catch(() => null),
    ]);
    const fps = rate ? Math.round(rate.bestGuessFrameRate * 1000) / 1000 : null;
    return { type: 'video', duration: media.duration, width, height, fps, hasAudio: media.audio !== null };
  }
  const element = document.createElement(type);
  element.preload = 'metadata';
  const loaded = waitForMedia(element, 'loadedmetadata');
  element.src = url;
  await loaded;
  if (!Number.isFinite(element.duration) || element.duration <= 0) {
    throw new Error('Nie udało się odczytać długości pliku.');
  }
  const video = element instanceof HTMLVideoElement ? element : null;
  return {
    type: video && video.videoWidth > 0 ? 'video' : 'audio',
    duration: element.duration,
    width: video?.videoWidth ?? 0,
    height: video?.videoHeight ?? 0,
    fps: null,
    hasAudio: true,
  };
}

/** Resolves with the first value that `onMessage` returns other than undefined. */
function callWorker<Request, Message extends { type: string }, Result>(
  worker: Worker,
  request: Request,
  onMessage: (message: Message) => Result | undefined,
): Promise<Result> {
  return new Promise<Result>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<Message>) => {
      try {
        const result = onMessage(data);
        if (result !== undefined) resolve(result);
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    };
    worker.onerror = (event) => reject(new Error(event.message || 'Błąd procesu w tle.'));
    worker.postMessage(request);
  }).finally(() => worker.terminate());
}

const toBlob = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Nie udało się zapisać obrazu.'))),
      'image/jpeg',
      0.7,
    ),
  );

/** Slow path for codecs that only the media element can play. */
async function thumbnailsFromElement(
  url: string,
  times: number[],
  onThumbnail: (thumbnail: StoredThumbnail) => void,
): Promise<void> {
  const video = await createVideoElement(url);
  const canvas = document.createElement('canvas');
  canvas.height = THUMBNAIL_HEIGHT;
  canvas.width = Math.round((THUMBNAIL_HEIGHT * video.videoWidth) / video.videoHeight);
  for (const time of times) {
    await seekTo(video, time);
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    onThumbnail({ time, width: canvas.width, height: canvas.height, blob: await toBlob(canvas) });
  }
  video.removeAttribute('src');
  video.load();
}

async function imageThumbnail(asset: MediaAsset): Promise<StoredThumbnail> {
  const image = new Image();
  image.src = asset.objectUrl ?? '';
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.height = THUMBNAIL_HEIGHT * 2;
  canvas.width = Math.max(1, Math.round((canvas.height * asset.width) / asset.height));
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = '#1F1F27';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  }
  return { time: 0, width: canvas.width, height: canvas.height, blob: await toBlob(canvas) };
}

async function generateThumbnails(projectId: Id, asset: MediaAsset, blob: Blob): Promise<void> {
  const thumbnails: StoredThumbnail[] = [];
  const publish = () =>
    useProjectStore.getState().updateAsset(asset.id, {
      thumbnails: thumbnails.map(({ blob: image, ...thumbnail }) => ({
        ...thumbnail,
        objectUrl: URL.createObjectURL(image),
      })),
    });

  if (asset.type === 'image') {
    thumbnails.push(await imageThumbnail(asset));
  } else {
    const count = Math.min(MAX_THUMBNAILS, Math.max(1, Math.ceil(asset.duration)));
    const times = Array.from({ length: count }, (_, index) => (index * asset.duration) / count);
    const add = (thumbnail: StoredThumbnail) => {
      thumbnails.push(thumbnail);
      if (thumbnails.length === 1) publish();
    };
    try {
      await callWorker<ThumbnailRequest, ThumbnailMessage, true>(
        new ThumbnailWorker(),
        { blob, times, height: THUMBNAIL_HEIGHT },
        (message) => {
          if (message.type === 'error') throw new Error(message.message);
          if (message.type === 'thumbnail') {
            const { type: _type, ...thumbnail } = message;
            add(thumbnail);
          }
          return message.type === 'done' ? true : undefined;
        },
      );
    } catch {
      thumbnails.length = 0;
      await thumbnailsFromElement(asset.objectUrl ?? '', times, add);
    }
  }
  publish();
  await saveDerived(projectId, asset.id, { thumbnails });
}

async function generatePeaks(projectId: Id, asset: MediaAsset, blob: Blob): Promise<void> {
  const count = Math.min(MAX_PEAKS, Math.max(1, Math.ceil(asset.duration * PEAKS_PER_SECOND)));
  const request = (data: WaveformRequest) =>
    callWorker<WaveformRequest, WaveformMessage, Float32Array>(
      new WaveformWorker(),
      data,
      (message) => {
        if (message.type === 'error') throw new Error(message.message);
        return message.peaks;
      },
    );
  let peaks: Float32Array;
  try {
    peaks = await request({ type: 'file', blob, duration: asset.duration, count });
  } catch {
    const context = new OfflineAudioContext(1, 1, 22050);
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    peaks = await request({ type: 'samples', samples: decoded.getChannelData(0).slice(), count });
  }
  useProjectStore.getState().updateAsset(asset.id, { waveformPeaks: peaks });
  await saveDerived(projectId, asset.id, { peaks });
}

export interface ImportResult {
  assets: MediaAsset[];
  errors: string[];
}

export async function importFiles(files: readonly File[]): Promise<ImportResult> {
  const projectId = useProjectStore.getState().project.id;
  const assets: MediaAsset[] = [];
  const errors: string[] = [];

  for (const file of files) {
    const type = detectType(file);
    if (!type) {
      errors.push(`${file.name}: nieobsługiwany typ pliku.`);
      continue;
    }
    const id = createId();
    const objectUrl = URL.createObjectURL(file);
    try {
      setMediaBlob(id, file);
      const probe = type === 'image' ? await probeImage(objectUrl) : await probeTimed(id, type, objectUrl);
      const asset: MediaAsset = {
        ...probe,
        id,
        name: file.name,
        objectUrl,
        fileSize: file.size,
        mimeType: file.type,
        thumbnails: [],
        waveformPeaks: null,
        createdAt: Date.now(),
      };
      if (useProjectStore.getState().project.id !== projectId) return { assets, errors };
      useProjectStore.getState().addAssets([asset]);
      assets.push(asset);
      void saveMediaBlob(projectId, id, file).catch(() =>
        useEditorUIStore.getState().notify(
          `Brak miejsca na kopię pliku „${file.name}”. Po zamknięciu aplikacji trzeba będzie wskazać go ponownie.`,
        ),
      );
      if (asset.type !== 'audio') {
        void generateThumbnails(projectId, asset, file).catch((error: unknown) =>
          console.warn('Miniatury niedostępne', error),
        );
      }
      if (asset.hasAudio) {
        void generatePeaks(projectId, asset, file).catch(() => {
          // The element probe cannot tell whether a video has sound; a failed decode can.
          if (asset.type === 'video') useProjectStore.getState().updateAsset(id, { hasAudio: false });
        });
      }
    } catch (error) {
      URL.revokeObjectURL(objectUrl);
      errors.push(`${file.name}: ${error instanceof Error ? error.message : 'nie udało się odczytać pliku.'}`);
    }
  }
  return { assets, errors };
}

/** Reconnects an asset whose stored copy is missing. */
export async function relinkAsset(asset: MediaAsset, file: File): Promise<void> {
  const type = detectType(file);
  if (type !== asset.type) throw new Error('Wybrany plik ma inny typ niż oryginał.');
  const objectUrl = URL.createObjectURL(file);
  setMediaBlob(asset.id, file);
  const probe = type === 'image' ? await probeImage(objectUrl) : await probeTimed(asset.id, type, objectUrl);
  if (probe.duration + 0.1 < asset.duration) {
    throw new Error('Wybrany plik jest krótszy od oryginału.');
  }
  useProjectStore.getState().updateAsset(asset.id, { objectUrl });
  await saveMediaBlob(useProjectStore.getState().project.id, asset.id, file);
}

export async function analyzeShake(
  clip: VideoClip,
  onProgress: (progress: number) => void,
): Promise<Stabilization> {
  const blob = getMediaBlob(clip.assetId);
  if (!blob) throw new Error('Plik źródłowy jest niedostępny.');
  return callWorker<StabilizeRequest, StabilizeMessage, Stabilization>(
    new StabilizeWorker(),
    { blob, start: clip.sourceStart, end: clip.sourceStart + clip.sourceDuration },
    (message) => {
      if (message.type === 'error') throw new Error(message.message);
      if (message.type === 'progress') onProgress(message.progress);
      return message.type === 'done' ? message.result : undefined;
    },
  );
}
