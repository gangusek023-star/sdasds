/** 16-bit stereo WAV from consecutive buffers. */
export function encodeWav(buffers: readonly AudioBuffer[], sampleRate: number): Uint8Array<ArrayBuffer> {
  const frames = buffers.reduce((total, buffer) => total + buffer.length, 0);
  const bytes = new Uint8Array(44 + frames * 4);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + frames * 4, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, frames * 4, true);
  let offset = 44;
  for (const buffer of buffers) {
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1));
    for (let i = 0; i < buffer.length; i += 1) {
      view.setInt16(offset, Math.max(-1, Math.min(1, left[i]!)) * 0x7fff, true);
      view.setInt16(offset + 2, Math.max(-1, Math.min(1, right[i]!)) * 0x7fff, true);
      offset += 4;
    }
  }
  return bytes;
}
