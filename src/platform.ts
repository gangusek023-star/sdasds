/** Differences between a browser tab and the Android app. */

interface AndroidBridge {
  beginFile(name: string, mimeType: string): boolean;
  /** Base64 data. */
  appendFile(data: string): boolean;
  /** Returns the content URI, or an empty string on failure. */
  finishFile(): string;
  cancelFile(): void;
  shareFile(uri: string, mimeType: string): void;
  setKeepAwake(enabled: boolean): void;
}

declare global {
  interface Window {
    AndroidBridge?: AndroidBridge;
    /** Called by the app on the system Back gesture. Returns whether it was handled. */
    handleAndroidBack?: () => boolean;
  }
}

const CHUNK_BYTES = 768 * 1024;

const toBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('Nie udało się odczytać danych.'));
    reader.readAsDataURL(blob);
  });

export interface SavedFile {
  /** Where the person will find it. */
  location: string;
  share: (() => void) | null;
}

export async function saveFile(blob: Blob, name: string): Promise<SavedFile> {
  const bridge = window.AndroidBridge;
  if (!bridge) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { location: 'folder pobranych plików', share: null };
  }
  const failed = () => new Error('Nie udało się zapisać pliku. Sprawdź wolne miejsce w telefonie.');
  if (!bridge.beginFile(name, blob.type)) throw failed();
  for (let offset = 0; offset < blob.size; offset += CHUNK_BYTES) {
    if (!bridge.appendFile(await toBase64(blob.slice(offset, offset + CHUNK_BYTES)))) {
      bridge.cancelFile();
      throw failed();
    }
  }
  const uri = bridge.finishFile();
  if (!uri) throw failed();
  const isVideo = blob.type.startsWith('video/');
  return {
    location: isVideo ? 'Galeria, album „Edytor wideo”' : 'folder Pobrane',
    share: () => bridge.shareFile(uri, blob.type),
  };
}

export const setKeepAwake = (enabled: boolean): void => window.AndroidBridge?.setKeepAwake(enabled);
