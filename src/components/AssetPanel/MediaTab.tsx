import { AudioLines, FolderOpen, Link, Loader2, Plus, Trash2, Upload, Wand2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { importFiles, relinkAsset } from '@/engine/importMedia';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { MediaAsset, MediaType } from '@/types/editor';
import { formatDuration } from '@/utils/time';
import { ASSET_DRAG_TYPE } from '../Timeline/Timeline';

type Filter = 'all' | MediaType;
type Sort = 'newest' | 'name' | 'duration' | 'size';

const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'video', label: 'Wideo' },
  { value: 'audio', label: 'Audio' },
  { value: 'image', label: 'Obrazy' },
];

const SORTERS: Record<Sort, (a: MediaAsset, b: MediaAsset) => number> = {
  newest: (a, b) => b.createdAt - a.createdAt,
  name: (a, b) => a.name.localeCompare(b.name, 'pl'),
  duration: (a, b) => b.duration - a.duration,
  size: (a, b) => b.fileSize - a.fileSize,
};

/** Imports files and, into an empty project, also lays them out on the timeline. */
export async function importAndPlace(files: readonly File[]): Promise<void> {
  const ui = useEditorUIStore.getState();
  const wasEmpty = useProjectStore.getState().project.duration === 0;
  ui.setImporting(true);
  try {
    const { assets, errors } = await importFiles(files);
    if (errors.length > 0) ui.notify(errors.join('\n'));
    if (!wasEmpty) return;
    for (const asset of assets) useProjectStore.getState().addClipFromAsset(asset.id, 0);
  } finally {
    ui.setImporting(false);
  }
}

function AssetCard({ asset }: { asset: MediaAsset }) {
  const relinkInput = useRef<HTMLInputElement>(null);
  const { addClipFromAsset, removeAsset } = useProjectStore.getState();
  const add = () => {
    const ui = useEditorUIStore.getState();
    const id = addClipFromAsset(asset.id, ui.playhead);
    if (id) ui.selectClips([id]);
  };
  const thumbnail = asset.thumbnails[0];
  return (
    <li
      className="group relative overflow-hidden rounded-lg border border-line bg-card"
      draggable={asset.objectUrl !== null}
      onDragStart={(event) => {
        event.dataTransfer.setData(ASSET_DRAG_TYPE, asset.id);
        event.dataTransfer.effectAllowed = 'copy';
      }}
    >
      <button
        type="button"
        className="relative flex aspect-video w-full items-center justify-center bg-black/40 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        aria-label={asset.objectUrl ? `Dodaj do osi czasu: ${asset.name}` : `Wskaż plik ponownie: ${asset.name}`}
        onClick={() => (asset.objectUrl ? add() : relinkInput.current?.click())}
      >
        {thumbnail ? (
          <img src={thumbnail.objectUrl} alt="" draggable={false} className="h-full w-full object-contain" />
        ) : asset.type === 'audio' ? (
          <AudioLines className="h-7 w-7 text-accent-mint" />
        ) : (
          <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
        )}
        {asset.objectUrl ? (
          <span className="absolute bottom-1 right-1 rounded-full bg-accent p-1 text-app">
            <Plus className="h-3.5 w-3.5" />
          </span>
        ) : (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/75 text-xs text-playhead">
            <Link className="h-4 w-4" /> Wskaż plik ponownie
          </span>
        )}
        {asset.type !== 'image' && (
          <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 text-[11px] tabular-nums">
            {formatDuration(asset.duration)}
          </span>
        )}
      </button>
      <div className="flex items-center gap-1 pl-2">
        <div className="min-w-0 flex-1 py-1">
          <p className="truncate text-xs" title={asset.name}>
            {asset.name}
          </p>
          <p className="text-[11px] text-zinc-500">
            {asset.width > 0 ? `${asset.width}×${asset.height}` : 'Dźwięk'}
          </p>
        </div>
        <button
          type="button"
          className="icon-button !h-8 !w-8"
          aria-label={`Usuń z projektu: ${asset.name}`}
          onClick={() => removeAsset(asset.id)}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <input
        ref={relinkInput}
        type="file"
        accept={`${asset.type}/*`}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          relinkAsset(asset, file).catch((error: unknown) =>
            useEditorUIStore.getState().notify(error instanceof Error ? error.message : 'Nie udało się połączyć pliku.'),
          );
        }}
      />
    </li>
  );
}

export function MediaTab() {
  const assets = useProjectStore((state) => state.project.mediaAssets);
  const importing = useEditorUIStore((state) => state.importing);
  const input = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('newest');
  const [query, setQuery] = useState('');

  const shown = assets
    .filter((asset) => filter === 'all' || asset.type === filter)
    .filter((asset) => asset.name.toLocaleLowerCase('pl').includes(query.toLocaleLowerCase('pl')))
    .sort(SORTERS[sort]);

  return (
    <div className="flex flex-col gap-3">
      <button type="button" className="button-primary" disabled={importing} onClick={() => input.current?.click()}>
        {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        {importing ? 'Importuję…' : 'Importuj pliki'}
      </button>
      {assets.some((asset) => asset.type !== 'audio') && (
        <button
          type="button"
          className="flex min-h-14 items-center gap-3 rounded-xl bg-gradient-to-r from-[#7c3aed] to-[#00a3ff] px-4 text-left text-white outline-none focus-visible:ring-2 focus-visible:ring-white"
          onClick={() => useEditorUIStore.getState().openModal('montage')}
        >
          <Wand2 className="h-5 w-5 shrink-0" />
          <span>
            <span className="block font-semibold">Automontaż</span>
            <span className="block text-xs text-white/80">Film pocięty do rytmu muzyki, jednym przyciskiem</span>
          </span>
        </button>
      )}
      <input
        ref={input}
        data-testid="media-input"
        type="file"
        multiple
        accept="video/*,audio/*,image/*"
        className="hidden"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length > 0) void importAndPlace(files);
        }}
      />
      {assets.length === 0 ? (
        <p className="flex flex-col items-center gap-2 px-4 py-8 text-center text-zinc-500">
          <FolderOpen className="h-8 w-8" />
          Wybierz filmy, zdjęcia lub muzykę. Pliki zostają na tym urządzeniu.
        </p>
      ) : (
        <>
          <div className="flex gap-2">
            <input
              type="search"
              className="field min-w-0 flex-1"
              placeholder="Szukaj"
              aria-label="Szukaj w mediach"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <select className="field !w-32" aria-label="Sortowanie" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              <option value="newest">Najnowsze</option>
              <option value="name">Nazwa</option>
              <option value="duration">Czas</option>
              <option value="size">Rozmiar</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-1">
            {FILTERS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                className={`rounded-full px-2.5 py-1 text-xs ${filter === value ? 'bg-accent text-app' : 'bg-card text-zinc-400'}`}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
            {shown.map((asset) => (
              <AssetCard key={asset.id} asset={asset} />
            ))}
          </ul>
          {shown.length === 0 && <p className="text-center text-zinc-500">Nic nie pasuje do wyszukiwania.</p>}
        </>
      )}
    </div>
  );
}
