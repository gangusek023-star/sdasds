import { Check, Loader2, Pause, Play, Plus } from 'lucide-react';
import { useState } from 'react';
import { MUSIC, type MusicTrack } from '@/engine/musicLibrary';
import { useMusicPreview } from '@/hooks/useMusicPreview';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { formatDuration } from '@/utils/time';

interface MusicListProps {
  /** With a selection the list works as a picker; otherwise each row has an Add button. */
  selectedId?: string;
  onPick: (track: MusicTrack) => Promise<void> | void;
}

export function MusicList({ selectedId, onPick }: MusicListProps) {
  const { playingId, toggle, stop } = useMusicPreview();
  const [busyId, setBusyId] = useState<string | null>(null);
  const isPicker = selectedId !== undefined;

  const pick = async (track: MusicTrack) => {
    if (!isPicker) stop();
    setBusyId(track.id);
    try {
      await onPick(track);
    } catch (error) {
      useEditorUIStore
        .getState()
        .notify(error instanceof Error ? error.message : 'Nie udało się dodać utworu.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ul className="flex flex-col gap-1.5">
      {MUSIC.map((track) => {
        const playing = playingId === track.id;
        const selected = selectedId === track.id;
        return (
          <li
            key={track.id}
            className={`flex items-center gap-3 rounded-xl border p-1.5 pr-2 ${selected ? 'border-accent bg-accent/10' : 'border-transparent bg-card'}`}
          >
            <button
              type="button"
              aria-label={`${playing ? 'Zatrzymaj' : 'Posłuchaj'}: ${track.title}`}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-white outline-none focus-visible:ring-2 focus-visible:ring-white"
              style={{ background: `linear-gradient(135deg, ${track.colors[0]}, ${track.colors[1]})` }}
              onClick={() => toggle(track)}
            >
              {playing ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current" />}
            </button>
            <button
              type="button"
              className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
              aria-label={`${isPicker ? 'Wybierz' : 'Dodaj'}: ${track.title}`}
              aria-pressed={isPicker ? selected : undefined}
              disabled={busyId !== null}
              onClick={() => void pick(track)}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-white">{track.title}</span>
                <span className="block truncate text-xs text-zinc-400">
                  {track.mood} · {formatDuration(track.duration)} · {track.bpm} BPM
                </span>
              </span>
              <span className={`flex h-9 w-9 items-center justify-center rounded-full ${selected ? 'bg-accent text-app' : 'bg-line text-white'}`}>
                {busyId === track.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : selected ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
