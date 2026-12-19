import { ALL_FORMATS, BlobSource, Input, type InputAudioTrack, type InputVideoTrack } from 'mediabunny';
import type { Id } from '@/types/editor';

/** Source files of the open project. Files are too large for the undoable store. */
const blobs = new Map<Id, Blob>();

interface OpenedMedia {
  input: Input;
  /** Null when the browser cannot decode the track through WebCodecs. */
  video: InputVideoTrack | null;
  audio: InputAudioTrack | null;
  duration: number;
}
const opened = new Map<Id, Promise<OpenedMedia | null>>();

export function setMediaBlob(assetId: Id, blob: Blob): void {
  closeMedia(assetId);
  blobs.set(assetId, blob);
}

export const getMediaBlob = (assetId: Id): Blob | null => blobs.get(assetId) ?? null;

function closeMedia(assetId: Id): void {
  void opened.get(assetId)?.then((media) => media?.input.dispose());
  opened.delete(assetId);
}

export function clearMedia(): void {
  for (const id of [...opened.keys()]) closeMedia(id);
  blobs.clear();
}

async function open(blob: Blob): Promise<OpenedMedia | null> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const [video, audio, duration] = await Promise.all([
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
      input.computeDuration(),
    ]);
    const canUseWebCodecs = typeof VideoDecoder === 'function' && typeof AudioDecoder === 'function';
    return {
      input,
      video: canUseWebCodecs && video && (await video.canDecode()) ? video : null,
      audio: canUseWebCodecs && audio && (await audio.canDecode()) ? audio : null,
      duration,
    };
  } catch {
    input.dispose();
    return null;
  }
}

/** Opens the demuxer once per file. Null when the container is not supported. */
export function openMedia(assetId: Id): Promise<OpenedMedia | null> {
  let media = opened.get(assetId);
  if (!media) {
    const blob = blobs.get(assetId);
    media = blob ? open(blob) : Promise.resolve(null);
    opened.set(assetId, media);
  }
  return media;
}

/** Waits for one of two events, or fails on error or after `timeout` ms. */
export function waitForMedia(
  element: HTMLMediaElement,
  event: 'loadedmetadata' | 'loadeddata' | 'seeked',
  timeout = 15_000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      element.removeEventListener(event, onEvent);
      element.removeEventListener('error', onError);
      if (error) reject(error);
      else resolve();
    };
    const onEvent = () => finish();
    const onError = () => finish(new Error('Przeglądarka nie potrafi odczytać tego pliku.'));
    const timer = setTimeout(() => finish(new Error('Przekroczono czas odczytu pliku.')), timeout);
    element.addEventListener(event, onEvent);
    element.addEventListener('error', onError);
  });
}

export async function seekTo(video: HTMLVideoElement, time: number): Promise<void> {
  if (Math.abs(video.currentTime - time) < 1e-4 && video.readyState >= 2) return;
  const seeked = waitForMedia(video, 'seeked');
  video.currentTime = time;
  await seeked;
}

export async function createVideoElement(objectUrl: string): Promise<HTMLVideoElement> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const ready = waitForMedia(video, 'loadeddata');
  video.src = objectUrl;
  await ready;
  return video;
}
