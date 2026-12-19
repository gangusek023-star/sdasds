import {
  BookmarkPlus,
  Camera,
  Copy,
  Link2,
  Magnet,
  Maximize2,
  MousePointer2,
  Plus,
  Rewind,
  Scissors,
  SplitSquareHorizontal,
  Trash2,
  Unlink,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useIsDesktop } from '@/hooks/useMediaQuery';
import { useSelectedClip } from '@/hooks/useSelection';
import * as commands from '@/store/timelineCommands';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { TrackType } from '@/types/editor';
import { isTimedClip } from '@/utils/clips';
import { TRACK_LABELS } from '@/utils/factories';

interface ToolProps {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
}

const Tool = ({ icon: Icon, label, onClick, disabled, pressed }: ToolProps) => (
  <button
    type="button"
    className="icon-button"
    aria-label={label}
    title={label}
    aria-pressed={pressed}
    disabled={disabled}
    onClick={onClick}
  >
    <Icon className="h-4 w-4" />
  </button>
);

const Divider = () => <span className="mx-1 h-5 w-px shrink-0 bg-line" />;

export function Toolbar({ onFit }: { onFit: () => void }) {
  const isDesktop = useIsDesktop();
  const tool = useEditorUIStore((state) => state.tool);
  const snapping = useEditorUIStore((state) => state.snapping);
  const linked = useEditorUIStore((state) => state.linkedSelection);
  const hasSelection = useEditorUIStore((state) => state.selectedClipIds.length > 0);
  const clip = useSelectedClip();
  const ui = useEditorUIStore.getState();
  const store = useProjectStore.getState();
  const zoom = (factor: number) =>
    ui.setTimelineScale(useEditorUIStore.getState().timelineScale * factor);

  return (
    <div className="no-scrollbar flex shrink-0 items-center overflow-x-auto border-b border-line bg-panel px-1.5">
      {isDesktop && (
        <>
          <Tool icon={MousePointer2} label="Zaznaczanie (V)" pressed={tool === 'select'} onClick={() => ui.setTool('select')} />
          <Tool icon={Scissors} label="Żyletka (B)" pressed={tool === 'blade'} onClick={() => ui.setTool('blade')} />
          <Divider />
        </>
      )}
      {isDesktop && (
        <>
      <Tool icon={SplitSquareHorizontal} label="Podziel (S)" onClick={commands.splitAtPlayhead} />
      <Tool icon={Trash2} label="Usuń (Del)" disabled={!hasSelection} onClick={() => commands.deleteSelection()} />
      <button
        type="button"
        className="icon-button !w-auto whitespace-nowrap px-2 text-xs"
        disabled={!hasSelection}
        title="Usuń i dosuń kolejne klipy (Shift+Del)"
        onClick={() => commands.deleteSelection(true)}
      >
        Usuń i dosuń
      </button>
      <Tool icon={Copy} label="Duplikuj (Ctrl+D)" disabled={!hasSelection} onClick={commands.duplicateSelection} />
      <Tool
        icon={Camera}
        label="Stopklatka"
        disabled={clip?.type !== 'video'}
        onClick={() => clip && void commands.freezeFrame(clip.id)}
      />
      <Tool
        icon={Rewind}
        label="Odwróć odtwarzanie"
        disabled={!clip || !isTimedClip(clip)}
        pressed={clip !== null && isTimedClip(clip) && clip.reversed}
        onClick={() => clip && store.reverseClip(clip.id, { linked })}
      />
      <Tool
        icon={Unlink}
        label="Odłącz audio"
        disabled={clip?.type !== 'video' || clip.linkedClipId !== null}
        onClick={() => clip && commands.detachAudio(clip.id)}
      />
        </>
      )}
      <Tool icon={BookmarkPlus} label="Dodaj marker (M)" onClick={() => store.addMarker(useEditorUIStore.getState().playhead)} />
      <Divider />
      <Tool icon={Magnet} label="Przyciąganie" pressed={snapping} onClick={ui.toggleSnapping} />
      <Tool icon={Link2} label="Łącz klipy" pressed={linked} onClick={ui.toggleLinkedSelection} />
      <DropdownMenu.Root>
        <DropdownMenu.Trigger className="icon-button" aria-label="Dodaj ścieżkę" title="Dodaj ścieżkę">
          <Plus className="h-4 w-4" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="z-50 min-w-40 rounded-lg border border-line bg-panel p-1 shadow-xl">
            {(Object.entries(TRACK_LABELS) as [TrackType, string][]).map(([type, label]) => (
              <DropdownMenu.Item key={type} className="menu-item" onSelect={() => store.addTrack(type)}>
                {label}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <span className="ml-auto" />
      <Tool icon={ZoomOut} label="Pomniejsz oś czasu" onClick={() => zoom(1 / 1.4)} />
      <Tool icon={ZoomIn} label="Powiększ oś czasu" onClick={() => zoom(1.4)} />
      <Tool icon={Maximize2} label="Dopasuj do okna" onClick={onFit} />
    </div>
  );
}
