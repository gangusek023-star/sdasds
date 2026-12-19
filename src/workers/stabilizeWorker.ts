import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import type { Stabilization } from '@/types/editor';

export interface StabilizeRequest {
  blob: Blob;
  start: number;
  end: number;
}

export type StabilizeMessage =
  | { type: 'progress'; progress: number }
  | { type: 'done'; result: Stabilization }
  | { type: 'error'; message: string };

const post = (message: StabilizeMessage): void => self.postMessage(message);

const WIDTH = 160;
const RADIUS = 10;
/** Must exceed the search radius, so shifted reads stay inside the picture. */
const BORDER = RADIUS + 2;
const SAMPLES_PER_SECOND = 15;
/** Half-width of the smoothing window in samples. */
const SMOOTHING = 12;
const MAX_SHIFT = 0.06;

/** Shift that best aligns `current` with `previous`, with sub-pixel refinement. */
function estimateShift(previous: Float32Array, current: Float32Array, height: number) {
  const costs = new Map<string, number>();
  const cost = (dx: number, dy: number): number => {
    const key = `${dx},${dy}`;
    let total = costs.get(key);
    if (total !== undefined) return total;
    total = 0;
    for (let y = BORDER; y < height - BORDER; y += 2) {
      for (let x = BORDER; x < WIDTH - BORDER; x += 2) {
        total += Math.abs(previous[y * WIDTH + x]! - current[(y + dy) * WIDTH + x + dx]!);
      }
    }
    costs.set(key, total);
    return total;
  };
  let best = { dx: 0, dy: 0, value: cost(0, 0) };
  for (let dy = -RADIUS; dy <= RADIUS; dy += 1) {
    for (let dx = -RADIUS; dx <= RADIUS; dx += 1) {
      const value = cost(dx, dy);
      if (value < best.value) best = { dx, dy, value };
    }
  }
  const refine = (before: number, after: number): number => {
    const curvature = before - 2 * best.value + after;
    return curvature > 0 ? Math.max(-0.5, Math.min(0.5, (before - after) / (2 * curvature))) : 0;
  };
  const { dx, dy } = best;
  return {
    x: dx + (Math.abs(dx) < RADIUS ? refine(cost(dx - 1, dy), cost(dx + 1, dy)) : 0),
    y: dy + (Math.abs(dy) < RADIUS ? refine(cost(dx, dy - 1), cost(dx, dy + 1)) : 0),
  };
}

const smooth = (path: number[]): number[] =>
  path.map((_, index) => {
    let sum = 0;
    let weight = 0;
    for (let offset = -SMOOTHING * 2; offset <= SMOOTHING * 2; offset += 1) {
      const value = path[index + offset];
      if (value === undefined) continue;
      const w = Math.exp(-(offset * offset) / (2 * SMOOTHING * SMOOTHING));
      sum += value * w;
      weight += w;
    }
    return sum / weight;
  });

async function run({ blob, start, end }: StabilizeRequest): Promise<void> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('Nieobsługiwany kodek wideo.');
    const [first, sourceWidth, sourceHeight] = await Promise.all([
      track.getFirstTimestamp(),
      track.getDisplayWidth(),
      track.getDisplayHeight(),
    ]);
    const height = Math.max(BORDER * 4, Math.round((WIDTH * sourceHeight) / sourceWidth));
    const step = 1 / SAMPLES_PER_SECOND;
    const count = Math.max(2, Math.ceil((end - start) / step) + 1);
    const times = Array.from({ length: count }, (_, index) =>
      Math.max(first, Math.min(end, start + index * step)),
    );
    const sink = new CanvasSink(track, { width: WIDTH, height, fit: 'fill', poolSize: 1 });
    const pathX: number[] = [];
    const pathY: number[] = [];
    let previous: Float32Array | null = null;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      const context = frame?.canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | null;
      let shift = { x: 0, y: 0 };
      if (context) {
        const { data } = context.getImageData(0, 0, WIDTH, height);
        const gray = new Float32Array(WIDTH * height);
        for (let i = 0; i < gray.length; i += 1) {
          gray[i] = data[i * 4]! * 0.3 + data[i * 4 + 1]! * 0.59 + data[i * 4 + 2]! * 0.11;
        }
        if (previous) shift = estimateShift(previous, gray, height);
        previous = gray;
      }
      pathX.push((pathX.at(-1) ?? 0) + shift.x);
      pathY.push((pathY.at(-1) ?? 0) + shift.y);
      post({ type: 'progress', progress: pathX.length / count });
    }
    const correct = (path: number[], size: number): number[] => {
      const target = smooth(path);
      return path.map((value, index) => {
        const shift = (value - target[index]!) / size;
        return Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, shift));
      });
    };
    const x = correct(pathX, WIDTH);
    const y = correct(pathY, height);
    const largest = Math.max(0, ...x.map(Math.abs), ...y.map(Math.abs));
    post({ type: 'done', result: { start, step, x, y, zoom: 1 / (1 - 2 * largest) } });
  } finally {
    input.dispose();
  }
}

self.onmessage = (event: MessageEvent<StabilizeRequest>) => {
  run(event.data).catch((error: unknown) =>
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) }),
  );
};
