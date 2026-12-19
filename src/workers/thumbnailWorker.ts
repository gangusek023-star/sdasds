import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';

export interface ThumbnailRequest {
  blob: Blob;
  times: number[];
  height: number;
}

export type ThumbnailMessage =
  | { type: 'thumbnail'; time: number; width: number; height: number; blob: Blob }
  | { type: 'done' }
  | { type: 'error'; message: string };

const post = (message: ThumbnailMessage): void => self.postMessage(message);

async function run({ blob, times, height }: ThumbnailRequest): Promise<void> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('Nieobsługiwany kodek wideo.');
    const [first, sourceWidth, sourceHeight] = await Promise.all([
      track.getFirstTimestamp(),
      track.getDisplayWidth(),
      track.getDisplayHeight(),
    ]);
    const width = Math.max(2, Math.round((height * sourceWidth) / sourceHeight));
    const sink = new CanvasSink(track, { width, height, fit: 'fill', poolSize: 2 });
    let index = 0;
    for await (const frame of sink.canvasesAtTimestamps(times.map((time) => Math.max(time, first)))) {
      const time = times[index] ?? 0;
      index += 1;
      if (!frame || !(frame.canvas instanceof OffscreenCanvas)) continue;
      const image = await frame.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
      post({ type: 'thumbnail', time, width, height, blob: image });
    }
    post({ type: 'done' });
  } finally {
    input.dispose();
  }
}

self.onmessage = (event: MessageEvent<ThumbnailRequest>) => {
  run(event.data).catch((error: unknown) =>
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) }),
  );
};
