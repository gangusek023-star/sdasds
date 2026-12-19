import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';

export type WaveformRequest =
  | { type: 'file'; blob: Blob; duration: number; count: number }
  /** Already decoded on the main thread, where decodeAudioData lives. */
  | { type: 'samples'; samples: Float32Array; count: number };

export type WaveformMessage =
  | { type: 'done'; peaks: Float32Array }
  | { type: 'error'; message: string };

const post = (message: WaveformMessage): void => self.postMessage(message);

async function peaksOfFile(blob: Blob, duration: number, count: number): Promise<Float32Array> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) throw new Error('Nieobsługiwany kodek audio.');
    const peaks = new Float32Array(count);
    let buffer = new Float32Array(0);
    for await (const sample of new AudioSampleSink(track).samples()) {
      const frames = sample.numberOfFrames;
      if (buffer.length < frames) buffer = new Float32Array(frames);
      sample.copyTo(buffer, { planeIndex: 0, format: 'f32-planar' });
      const scale = count / duration;
      for (let i = 0; i < frames; i += 1) {
        const bucket = Math.floor((sample.timestamp + i / sample.sampleRate) * scale);
        const value = Math.abs(buffer[i]!);
        if (bucket >= 0 && bucket < count && value > peaks[bucket]!) peaks[bucket] = value;
      }
      sample.close();
    }
    return peaks;
  } finally {
    input.dispose();
  }
}

function peaksOfSamples(samples: Float32Array, count: number): Float32Array {
  const peaks = new Float32Array(count);
  for (let i = 0; i < samples.length; i += 1) {
    const bucket = Math.min(count - 1, Math.floor((i / samples.length) * count));
    peaks[bucket] = Math.max(peaks[bucket]!, Math.abs(samples[i]!));
  }
  return peaks;
}

self.onmessage = async ({ data }: MessageEvent<WaveformRequest>) => {
  try {
    const peaks =
      data.type === 'file'
        ? await peaksOfFile(data.blob, data.duration, data.count)
        : peaksOfSamples(data.samples, data.count);
    post({ type: 'done', peaks });
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
