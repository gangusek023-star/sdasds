import { ChevronLeft, Download, Keyboard, Redo2, Undo2 } from 'lucide-react';
import { useIsDesktop } from '@/hooks/useMediaQuery';
import type { SaveStatus } from '@/hooks/useAutosave';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useHistoryStore } from '@/store/useHistoryStore';
import { useProjectStore } from '@/store/useProjectStore';

const STATUS_LABELS: Record<SaveStatus, string> = {
  saved: 'Zapisano',
  saving: 'Zapisuję…',
  error: 'Błąd zapisu',
};

export function TopBar({ saveStatus, onClose }: { saveStatus: SaveStatus; onClose: () => void }) {
  const isDesktop = useIsDesktop();
  const name = useProjectStore((state) => state.project.name);
  const isEmpty = useProjectStore((state) => state.project.duration === 0);
  const { updateProject, undo, redo } = useProjectStore.getState();
  const { openModal } = useEditorUIStore.getState();
  const undoLabel = useHistoryStore((state) => state.past.at(-1)?.label);
  const redoLabel = useHistoryStore((state) => state.future.at(-1)?.label);

  return (
    <header className="flex h-12 shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
      <button type="button" className="icon-button" aria-label="Lista projektów" onClick={onClose}>
        <ChevronLeft className="h-5 w-5" />
      </button>
      <input
        aria-label="Nazwa projektu"
        className="w-0 min-w-0 max-w-64 flex-1 truncate rounded-md border border-transparent bg-transparent px-2 py-1 font-medium text-white outline-none hover:border-line focus-visible:border-accent"
        value={name}
        onChange={(event) => updateProject({ name: event.target.value }, { groupKey: 'name' })}
        onBlur={() => {
          if (name.trim() === '') updateProject({ name: 'Bez nazwy' }, { groupKey: 'name' });
        }}
      />
      <span
        role="status"
        className={`whitespace-nowrap text-xs ${saveStatus === 'error' ? 'text-playhead' : 'text-zinc-500'}`}
      >
        {STATUS_LABELS[saveStatus]}
      </span>
      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          className="icon-button"
          aria-label="Cofnij"
          title={undoLabel ? `Cofnij: ${undoLabel}` : 'Cofnij'}
          disabled={!undoLabel}
          onClick={undo}
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Ponów"
          title={redoLabel ? `Ponów: ${redoLabel}` : 'Ponów'}
          disabled={!redoLabel}
          onClick={redo}
        >
          <Redo2 className="h-4 w-4" />
        </button>
        {isDesktop && (
          <button
            type="button"
            className="icon-button"
            aria-label="Skróty klawiszowe"
            title="Skróty klawiszowe"
            onClick={() => openModal('shortcuts')}
          >
            <Keyboard className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          className="button-primary ml-1"
          disabled={isEmpty}
          onClick={() => openModal('export')}
        >
          <Download className="h-4 w-4" />
          Eksport
        </button>
      </div>
    </header>
  );
}
