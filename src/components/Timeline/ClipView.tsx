import { Link2, Timer } from 'lucide-react';
import { ContextMenu } from 'radix-ui';
import { memo, type PointerEvent as ReactPointerEvent } from 'react';
import { keyframeTimes } from '@/store/clipProperties';
import * as smart from '@/store/smartCommands';
import * as commands from '@/store/timelineCommands';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { Clip, ClipType } from '@/types/editor';
import { isTimedClip, type ClipEdge } from '@/utils/clips';
import { ClipContent } from './ClipContent';

const COLORS: Record<ClipType, string> = {
  video: 'bg-[#123a4a]',
  image: 'bg-[#2b3350]',
  audio: 'bg-[#0f3d36]',
  text: 'bg-[#5b3b12]',
  shape: 'bg-[#4a2350]',
  effect: 'bg-[#40246b]',
  adjustment: 'bg-[#374151]',
};

interface ClipViewProps {
  clip: Clip;
  scale: number;
  height: number;
  selected: boolean;
  locked: boolean;
  viewStart: number;
  viewEnd: number;
  /** Seconds the incoming transition covers inside this clip. */
  transitionHalf: number;
  onDrag: (event: ReactPointerEvent, clip: Clip) => void;
  onTrim: (event: ReactPointerEvent, clip: Clip, edge: ClipEdge) => void;
}

function ClipMenu({ clip }: { clip: Clip }) {
  const store = useProjectStore.getState();
  const linked = useEditorUIStore((state) => state.linkedSelection);
  const hasLook = useEditorUIStore((state) => state.copiedLook !== null);
  const items: { label: string; hint?: string; run: () => void; hidden?: boolean }[] = [
    { label: 'Podziel', hint: 'S', run: commands.splitAtPlayhead },
    { label: 'Kopiuj', hint: 'Ctrl+C', run: commands.copySelection },
    { label: 'Duplikuj', hint: 'Ctrl+D', run: commands.duplicateSelection },
    {
      label: 'Odwróć odtwarzanie',
      run: () => store.reverseClip(clip.id, { linked }),
      hidden: !isTimedClip(clip),
    },
    { label: 'Stopklatka', run: () => void commands.freezeFrame(clip.id), hidden: clip.type !== 'video' },
    {
      label: 'Odłącz audio',
      run: () => commands.detachAudio(clip.id),
      hidden: clip.type !== 'video' || clip.linkedClipId !== null,
    },
    {
      label: 'Zaznacz rytm markerami',
      run: () => smart.markBeats(clip.id),
      hidden: !isTimedClip(clip),
    },
    { label: 'Wytnij ciszę', run: () => smart.cutSilence(clip.id), hidden: !isTimedClip(clip) },
    {
      label: 'Wypełnij / dopasuj kadr',
      run: () => smart.toggleFill(clip.id),
      hidden: clip.type !== 'video' && clip.type !== 'image',
    },
    { label: 'Kopiuj wygląd', run: () => smart.copyLook(clip.id), hidden: !('transform' in clip) },
    { label: 'Wklej wygląd', run: smart.pasteLook, hidden: !hasLook || !('transform' in clip) },
    { label: 'Rozłącz klipy', run: () => store.unlinkClip(clip.id), hidden: !clip.linkedClipId },
    { label: 'Usuń', hint: 'Del', run: () => commands.deleteSelection() },
    { label: 'Usuń i dosuń', hint: 'Shift+Del', run: () => commands.deleteSelection(true) },
  ];
  return (
    <ContextMenu.Portal>
      <ContextMenu.Content
        className="z-50 min-w-48 rounded-lg border border-line bg-panel p-1 shadow-xl"
        // React events pass through portals to the timeline, which would clear the selection.
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      >
        {items
          .filter((item) => !item.hidden)
          .map((item) => (
            <ContextMenu.Item key={item.label} className="menu-item" onSelect={item.run}>
              {item.label}
              {item.hint && <span className="text-xs text-zinc-500">{item.hint}</span>}
            </ContextMenu.Item>
          ))}
      </ContextMenu.Content>
    </ContextMenu.Portal>
  );
}

export const ClipView = memo(function ClipView(props: ClipViewProps) {
  const { clip, scale, height, selected, locked, viewStart, viewEnd, transitionHalf, onDrag, onTrim } = props;
  const left = clip.startTime * scale;
  const width = Math.max(3, clip.duration * scale);

  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.button !== 0 || locked) return;
    event.stopPropagation();
    const ui = useEditorUIStore.getState();
    if (ui.tool === 'blade') {
      const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
      useProjectStore
        .getState()
        .splitClips([clip.id], clip.startTime + x / scale, { linked: ui.linkedSelection });
      return;
    }
    // On touch the first swipe scrolls; a clip moves only once it is selected.
    if (event.pointerType === 'touch' && !selected) return;
    if (event.shiftKey) {
      ui.toggleClipSelection(clip.id);
      return;
    }
    if (!selected) ui.selectClips([clip.id]);
    onDrag(event, clip);
  };

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild disabled={locked}>
        <div
          data-clip-id={clip.id}
          data-clip-type={clip.type}
          role="button"
          aria-label={`Klip: ${clip.type === 'text' ? clip.text : clip.name}`}
          aria-pressed={selected}
          className={`absolute top-0.5 overflow-hidden rounded-md border ${COLORS[clip.type]} ${
            selected ? 'z-10 border-accent' : 'border-black/40'
          } ${locked ? 'opacity-50' : ''}`}
          style={{ left, width, height: height - 4, touchAction: selected ? 'none' : 'pan-x pan-y' }}
          onPointerDown={onPointerDown}
          onClick={(event) => {
            event.stopPropagation();
            const ui = useEditorUIStore.getState();
            if (!locked && ui.tool === 'select' && !selected && !event.shiftKey) ui.selectClips([clip.id]);
          }}
          onContextMenu={() => {
            if (!selected) useEditorUIStore.getState().selectClips([clip.id]);
          }}
        >
          <ClipContent
            clip={clip}
            scale={scale}
            height={height - 6}
            from={Math.max(0, viewStart - left)}
            to={Math.min(width, viewEnd - left)}
          />
          {transitionHalf > 0 && (
            <div
              className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-accent/80 to-transparent"
              style={{ width: transitionHalf * scale }}
            />
          )}
          <div className="pointer-events-none absolute right-1 top-0.5 flex gap-1 text-white">
            {isTimedClip(clip) && (clip.speed !== 1 || clip.speedCurve.length > 0) && <Timer className="h-3 w-3" />}
            {clip.linkedClipId && <Link2 className="h-3 w-3" />}
          </div>
          {keyframeTimes(clip).map((time) => (
            <span
              key={time}
              className="pointer-events-none absolute bottom-1 h-2 w-2 -translate-x-1/2 rotate-45 border border-black/60 bg-white"
              style={{ left: time * scale }}
            />
          ))}
          {!locked &&
            (['start', 'end'] as const).map((edge) => (
              <div
                key={edge}
                data-trim={edge}
                className={`absolute inset-y-0 cursor-ew-resize touch-none ${edge === 'start' ? 'left-0' : 'right-0'} ${
                  selected ? 'w-3.5 bg-accent/90 sm:w-2' : 'w-1.5 hover:bg-accent/60 max-lg:hidden'
                }`}
                onPointerDown={(event) => event.button === 0 && onTrim(event, clip, edge)}
              />
            ))}
        </div>
      </ContextMenu.Trigger>
      <ClipMenu clip={clip} />
    </ContextMenu.Root>
  );
});
