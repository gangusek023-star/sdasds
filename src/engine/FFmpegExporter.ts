import { FFmpeg } from '@ffmpeg/ffmpeg';
import { SAMPLE_RATE, type ExportJob, type RenderedMedia } from './Exporter';
import { coreUrls } from './ffmpegCore';
import { encodeWav } from './wav';

const SEGMENT_SECONDS = 4;

const jpegFrame = (canvas: HTMLCanvasElement): Promise<Uint8Array> =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => {
        if (blob) blob.arrayBuffer().then((data) => resolve(new Uint8Array(data)), reject);
        else reject(new Error('Nie udało się odczytać klatki.'));
      },
      'image/jpeg',
      0.95,
    ),
  );

/**
 * Encodes with FFmpeg.wasm. The picture arrives already composed by the preview
 * renderer, so masks, effects and keyframes look the same as on screen. Work is
 * split into short segments to keep memory use flat on long projects.
 */
export async function encodeWithFFmpeg(media: RenderedMedia, job: ExportJob): Promise<Blob> {
  const { signal, settings, onLog, onProgress } = job;
  const isMp4 = settings.format === 'mp4';
  const extension = isMp4 ? 'mp4' : 'webm';
  const ffmpeg = new FFmpeg();
  ffmpeg.on('log', ({ message }) => onLog(message));
  const abort = () => ffmpeg.terminate();
  signal.addEventListener('abort', abort, { once: true });

  const run = async (args: string[]): Promise<void> => {
    onLog(`ffmpeg ${args.join(' ')}`);
    const code = await ffmpeg.exec(args);
    if (code !== 0) throw new Error(`FFmpeg zakończył pracę z kodem ${code}. Szczegóły są w logu.`);
  };

  try {
    onLog('Wczytuję FFmpeg.wasm (ok. 32 MB)…');
    await ffmpeg.load(await coreUrls());
    const bitrate = `${Math.round(media.videoBitrate / 1000)}k`;
    const videoArgs = isMp4
      ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', bitrate]
      : ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', bitrate];
    const framesPerSegment = media.fps * SEGMENT_SECONDS;
    const segments: string[] = [];

    for (let first = 0; first < media.frameCount; first += framesPerSegment) {
      const last = Math.min(media.frameCount, first + framesPerSegment);
      for (let index = first; index < last; index += 1) {
        signal.throwIfAborted();
        await media.renderFrame(index);
        await ffmpeg.writeFile(`f${index - first}.jpg`, await jpegFrame(media.canvas));
        onProgress(((index + 0.5) / media.frameCount) * 0.95);
      }
      const name = `part${segments.length}.${extension}`;
      await run([
        '-framerate', String(media.fps),
        '-i', 'f%d.jpg',
        '-filter_complex', '[0:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1[v]',
        '-map', '[v]',
        ...videoArgs,
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
        name,
      ]);
      segments.push(name);
      for (let index = first; index < last; index += 1) await ffmpeg.deleteFile(`f${index - first}.jpg`);
    }

    await ffmpeg.writeFile('parts.txt', segments.map((name) => `file '${name}'`).join('\n'));
    const inputs = ['-f', 'concat', '-safe', '0', '-i', 'parts.txt'];
    let audioArgs: string[] = [];
    if (media.hasAudio) {
      const sound: AudioBuffer[] = [];
      for (let start = 0; start < media.duration; start += 10) {
        signal.throwIfAborted();
        sound.push(await media.renderAudio(start, Math.min(media.duration, start + 10)));
      }
      await ffmpeg.writeFile('sound.wav', encodeWav(sound, SAMPLE_RATE));
      inputs.push('-i', 'sound.wav');
      audioArgs = ['-map', '1:a', '-c:a', isMp4 ? 'aac' : 'libopus', '-b:a', `${settings.audioBitrate}k`];
    }
    const result = `result.${extension}`;
    await run([
      ...inputs,
      '-map', '0:v', '-c:v', 'copy',
      ...audioArgs,
      ...(isMp4 ? ['-movflags', '+faststart'] : []),
      result,
    ]);
    const data = await ffmpeg.readFile(result);
    if (typeof data === 'string') throw new Error('FFmpeg zwrócił nieoczekiwane dane.');
    onProgress(1);
    return new Blob([data as Uint8Array<ArrayBuffer>], { type: `video/${extension}` });
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof Error && /memory|OOM|abort/i.test(error.message)) {
      throw new Error('FFmpegowi zabrakło pamięci. Wybierz niższą rozdzielczość lub krótszy zakres.');
    }
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    ffmpeg.terminate();
  }
}
