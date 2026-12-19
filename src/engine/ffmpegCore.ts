import stCoreUrl from '@ffmpeg/core?url';
import stWasmUrl from '@ffmpeg/core/wasm?url';

export interface CoreUrls {
  coreURL: string;
  wasmURL: string;
  workerURL?: string;
}

const absolute = (url: string): string => new URL(url, document.baseURI).href;

/** The threaded core needs SharedArrayBuffer, which an Android WebView never offers. */
export async function coreUrls(): Promise<CoreUrls> {
  if (!__ANDROID_APP__ && window.crossOriginIsolated) {
    const { coreURL, wasmURL, workerURL } = await import('./ffmpegThreadedCore');
    return { coreURL: absolute(coreURL), wasmURL: absolute(wasmURL), workerURL: absolute(workerURL) };
  }
  return { coreURL: absolute(stCoreUrl), wasmURL: absolute(stWasmUrl) };
}
