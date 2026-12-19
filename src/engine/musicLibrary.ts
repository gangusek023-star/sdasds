import { importFiles } from '@/engine/importMedia';
import { useProjectStore } from '@/store/useProjectStore';
import type { MediaAsset } from '@/types/editor';

export interface MusicTrack {
  id: string;
  title: string;
  mood: string;
  bpm: number;
  /** Seconds. */
  duration: number;
  /** Cover gradient. */
  colors: readonly [string, string];
}

/** Original instrumentals composed for this app by `tools/make_music.py`. */
export const MUSIC: readonly MusicTrack[] = [
  { id: 'sloneczny-poranek', title: 'Słoneczny poranek', mood: 'Pogodny pop', bpm: 112, duration: 53, colors: ['#ffc400', '#ff7a00'] },
  { id: 'pelny-gaz', title: 'Pełny gaz', mood: 'Energetyczny house', bpm: 126, duration: 55, colors: ['#ff4d6a', '#a855f7'] },
  { id: 'neonowe-miasto', title: 'Neonowe miasto', mood: 'Synthwave', bpm: 100, duration: 59, colors: ['#ff2bd6', '#3b2bff'] },
  { id: 'nocny-blok', title: 'Nocny blok', mood: 'Trap', bpm: 142, duration: 56, colors: ['#52525b', '#18181b'] },
  { id: 'kawa-i-deszcz', title: 'Kawa i deszcz', mood: 'Lo-fi', bpm: 78, duration: 51, colors: ['#a3734c', '#4b3a5f'] },
  { id: 'zachod-slonca', title: 'Zachód słońca', mood: 'Tropical house', bpm: 104, duration: 57, colors: ['#ff9966', '#ff5e8e'] },
  { id: 'wielki-final', title: 'Wielki finał', mood: 'Filmowy, podniosły', bpm: 88, duration: 56, colors: ['#b45309', '#450a0a'] },
  { id: 'spacer-w-chmurach', title: 'Spacer w chmurach', mood: 'Spokojny ambient', bpm: 68, duration: 51, colors: ['#7dd3fc', '#818cf8'] },
  { id: 'piksele', title: 'Piksele', mood: 'Gry retro', bpm: 150, duration: 53, colors: ['#22c55e', '#0ea5e9'] },
  { id: 'na-palcach', title: 'Na palcach', mood: 'Zabawny', bpm: 98, duration: 51, colors: ['#00e5c3', '#84cc16'] },
];

export const musicUrl = (track: MusicTrack): string =>
  new URL(`music/${track.id}.mp3`, document.baseURI).href;

const fileName = (track: MusicTrack): string => `${track.title}.mp3`;

export const trackOfAsset = (asset: MediaAsset): MusicTrack | undefined =>
  MUSIC.find((track) => fileName(track) === asset.name);

/** Adds the track to the project's media, once. */
export async function importTrack(track: MusicTrack): Promise<MediaAsset> {
  const existing = useProjectStore
    .getState()
    .project.mediaAssets.find((asset) => asset.name === fileName(track));
  if (existing) return existing;
  const response = await fetch(musicUrl(track));
  if (!response.ok) throw new Error('Nie udało się wczytać utworu.');
  const file = new File([await response.blob()], fileName(track), { type: 'audio/mpeg' });
  const { assets, errors } = await importFiles([file]);
  if (!assets[0]) throw new Error(errors[0] ?? 'Nie udało się wczytać utworu.');
  return assets[0];
}
