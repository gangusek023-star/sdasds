import { Loader2, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { MUSIC, type MusicTrack } from '@/engine/musicLibrary';
import { createMontage, type MontageOptions } from '@/store/smartCommands';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import { MusicList } from '../AssetPanel/MusicList';
import { Modal } from '../ui/Modal';

const LENGTHS = [15, 30, 60] as const;
const PACES: readonly { value: MontageOptions['beatsPerClip']; label: string }[] = [
  { value: 8, label: 'Spokojne' },
  { value: 4, label: 'Średnie' },
  { value: 2, label: 'Szybkie' },
];

export function MontageModal({ onClose }: { onClose: () => void }) {
  const isEmpty = useProjectStore((state) => state.project.duration === 0);
  const [track, setTrack] = useState<MusicTrack>(MUSIC[0]!);
  const [length, setLength] = useState<number>(30);
  const [beatsPerClip, setBeatsPerClip] = useState<MontageOptions['beatsPerClip']>(4);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    const ui = useEditorUIStore.getState();
    setBusy(true);
    try {
      await createMontage({ track, length, beatsPerClip });
      ui.setSheet(null);
      onClose();
    } catch (error) {
      ui.notify(error instanceof Error ? error.message : 'Automontaż nie powiódł się.');
      setBusy(false);
    }
  };

  return (
    <Modal title="Automontaż" onClose={onClose} locked={busy}>
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-4">
          <fieldset>
            <legend className="mb-2 text-zinc-400">Długość</legend>
            <div className="flex gap-1.5">
              {LENGTHS.map((value) => (
                <button key={value} type="button" className="button flex-1 !px-1" aria-pressed={length === value} onClick={() => setLength(value)}>
                  {value} s
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-zinc-400">Cięcia</legend>
            <select
              aria-label="Tempo cięć"
              className="field min-h-9"
              value={beatsPerClip}
              onChange={(event) => setBeatsPerClip(Number(event.target.value) as MontageOptions['beatsPerClip'])}
            >
              {PACES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </fieldset>
        </div>
        <div className="max-h-[42dvh] overflow-y-auto">
          <MusicList selectedId={track.id} onPick={setTrack} />
        </div>
        {!isEmpty && (
          <p className="text-zinc-400">Zastąpi obecną oś czasu. Możesz to cofnąć jednym przyciskiem.</p>
        )}
        <button type="button" className="button-primary min-h-12 text-base" disabled={busy} onClick={() => void run()}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Wand2 className="h-5 w-5" />}
          Zrób film
        </button>
      </div>
    </Modal>
  );
}
