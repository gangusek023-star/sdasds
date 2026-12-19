import {
  Activity,
  Blend,
  Camera,
  ChevronLeft,
  ClipboardPaste,
  Contrast,
  Copy,
  Drama,
  Expand,
  Gauge,
  Move,
  Paintbrush,
  Palette,
  Pencil,
  Ratio,
  Rewind,
  Scissors,
  Sparkles,
  SplitSquareHorizontal,
  Trash2,
  Unlink,
  Volume2,
  VolumeX,
  Wand2,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useSelectedClip } from '@/hooks/useSelection';
import { isVisualClip } from '@/engine/scene';
import * as smart from '@/store/smartCommands';
import * as commands from '@/store/timelineCommands';
import { useEditorUIStore, type AssetTab, type InspectorTab } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { Clip } from '@/types/editor';
import { isTimedClip } from '@/utils/clips';
import { ASSET_TABS } from '../AssetPanel/AssetPanel';

interface Tool {
  label: string;
  icon: LucideIcon;
  run: () => void;
  active?: boolean;
  danger?: boolean;
}

function openInspector(tab: InspectorTab): void {
  const ui = useEditorUIStore.getState();
  ui.setInspectorTab(tab);
  ui.setSheet('inspector');
}

function openAssets(tab: AssetTab): void {
  const ui = useEditorUIStore.getState();
  ui.setAssetTab(tab);
  ui.setSheet('assets');
}

/** Everything that makes sense for the clip, the most common tools first. */
function toolsFor(clip: Clip, hasLook: boolean): Tool[] {
  const store = useProjectStore.getState();
  const { linkedSelection: linked } = useEditorUIStore.getState();
  const isPicture = clip.type === 'video' || clip.type === 'image';
  const visual = isVisualClip(clip);
  const timed = isTimedClip(clip);
  const list: (Tool | false)[] = [
    { label: 'Podziel', icon: SplitSquareHorizontal, run: commands.splitAtPlayhead },
    (clip.type === 'text' || clip.type === 'shape') && {
      label: 'Edytuj',
      icon: Pencil,
      run: () => openInspector('content'),
    },
    timed && { label: 'Prędkość', icon: Gauge, run: () => openInspector('speed') },
    timed && {
      label: 'Głośność',
      icon: clip.muted ? VolumeX : Volume2,
      run: () => openInspector('audio'),
    },
    isPicture && { label: 'Wypełnij', icon: Expand, run: () => smart.toggleFill(clip.id) },
    visual && { label: 'Animacja', icon: Zap, run: () => openInspector('animation') },
    isPicture && { label: 'Filtry', icon: Palette, run: () => openAssets('filters') },
    (visual || clip.type === 'effect') && {
      label: 'Efekty',
      icon: Sparkles,
      run: () => (clip.type === 'effect' ? openInspector('effects') : openAssets('effects')),
    },
    isPicture && { label: 'Przejście', icon: Blend, run: () => openAssets('transitions') },
    (isPicture || clip.type === 'adjustment') && {
      label: 'Kolor',
      icon: Contrast,
      run: () => openInspector('color'),
    },
    visual && { label: 'Pozycja', icon: Move, run: () => openInspector('basic') },
    isPicture && { label: 'Wytnij tło', icon: Scissors, run: () => openInspector('cutout') },
    visual && { label: 'Maska', icon: Drama, run: () => openInspector('mask') },
    timed && { label: 'Rytm', icon: Activity, run: () => smart.markBeats(clip.id) },
    timed && { label: 'Bez ciszy', icon: Wand2, run: () => smart.cutSilence(clip.id) },
    timed && {
      label: 'Od tyłu',
      icon: Rewind,
      active: clip.reversed,
      run: () => store.reverseClip(clip.id, { linked }),
    },
    clip.type === 'video' && {
      label: 'Stopklatka',
      icon: Camera,
      run: () => void commands.freezeFrame(clip.id),
    },
    clip.type === 'video' &&
      !clip.linkedClipId && {
        label: 'Odłącz audio',
        icon: Unlink,
        run: () => commands.detachAudio(clip.id),
      },
    visual && { label: 'Kopiuj styl', icon: Paintbrush, run: () => smart.copyLook(clip.id) },
    visual && hasLook && { label: 'Wklej styl', icon: ClipboardPaste, run: smart.pasteLook },
    { label: 'Duplikuj', icon: Copy, run: commands.duplicateSelection },
    { label: 'Usuń', icon: Trash2, danger: true, run: () => commands.deleteSelection() },
  ];
  return list.filter((tool) => tool !== false);
}

const projectTools = (): Tool[] => [
  ...ASSET_TABS.map(({ id, label, icon }) => ({ label, icon, run: () => openAssets(id) })),
  {
    label: 'Automontaż',
    icon: Wand2,
    run: () => useEditorUIStore.getState().openModal('montage'),
  },
  {
    label: 'Format',
    icon: Ratio,
    run: () => useEditorUIStore.getState().setSheet('inspector'),
  },
];

/** Tools of the selected clip, or of the project when nothing is selected. */
export function BottomBar() {
  const clip = useSelectedClip();
  const count = useEditorUIStore((state) => state.selectedClipIds.length);
  const hasLook = useEditorUIStore((state) => state.copiedLook !== null);
  const { clearSelection } = useEditorUIStore.getState();
  const tools = clip
    ? toolsFor(clip, hasLook)
    : count > 1
      ? toolsForMany(hasLook)
      : projectTools();

  return (
    <nav
      aria-label={count > 0 ? 'Narzędzia klipu' : 'Narzędzia'}
      className="flex shrink-0 border-t border-line bg-panel"
    >
      {count > 0 && (
        <button
          type="button"
          aria-label="Wróć do narzędzi projektu"
          className="flex w-11 shrink-0 items-center justify-center border-r border-line bg-card text-white"
          onClick={clearSelection}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
      )}
      <div key={clip?.id ?? count} className="no-scrollbar flex flex-1 overflow-x-auto">
        {tools.map(({ label, icon: Icon, run, active, danger }) => (
          <button
            key={label}
            type="button"
            aria-pressed={active}
            className={`flex min-h-[3.75rem] min-w-[4.4rem] flex-1 flex-col items-center justify-center gap-1.5 whitespace-nowrap px-1 text-[11px] outline-none active:bg-card focus-visible:bg-card ${
              danger ? 'text-playhead' : active ? 'text-accent' : 'text-zinc-200'
            }`}
            onClick={run}
          >
            <Icon className="h-[1.35rem] w-[1.35rem]" strokeWidth={1.75} />
            {label}
          </button>
        ))}
      </div>
    </nav>
  );
}

function toolsForMany(hasLook: boolean): Tool[] {
  return [
    { label: 'Podziel', icon: SplitSquareHorizontal, run: commands.splitAtPlayhead },
    { label: 'Duplikuj', icon: Copy, run: commands.duplicateSelection },
    ...(hasLook ? [{ label: 'Wklej styl', icon: ClipboardPaste, run: smart.pasteLook }] : []),
    { label: 'Usuń', icon: Trash2, danger: true, run: () => commands.deleteSelection() },
  ];
}
