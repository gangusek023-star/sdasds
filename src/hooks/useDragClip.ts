import type { PointerEvent as ReactPointerEvent } from 'react';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useHistoryStore } from '@/store/useHistoryStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { Clip, Id } from '@/types/editor';
import { findClip } from '@/utils/clips';
import { isTrackCompatible } from '@/utils/factories';
import { followPointer } from './usePointerDrag';
import { useSnapping } from './useSnapping';

const DRAG_THRESHOLD = 4;

const trackUnder = (event: PointerEvent): Id | null =>
  document
    .elementsFromPoint(event.clientX, event.clientY)
    .find((element): element is HTMLElement => element instanceof HTMLElement && !!element.dataset.trackId)
    ?.dataset.trackId ?? null;

/** Moves the clip, or the whole selection when the clip belongs to it. */
export function useDragClip(scroller: () => HTMLElement | null) {
  const snap = useSnapping();
  return (event: ReactPointerEvent, clip: Clip) => {
    const { timelineScale, linkedSelection } = useEditorUIStore.getState();
    const store = useProjectStore.getState();
    const startX = event.clientX;
    const startScroll = scroller()?.scrollLeft ?? 0;
    let dragging = false;

    const selected = useEditorUIStore.getState().selectedClipIds;
    const ids = selected.includes(clip.id) ? [clip.id, ...selected.filter((id) => id !== clip.id)] : [clip.id];
    const group = ids.flatMap((id) => findClip(store.project, id)?.clip ?? []);
    const moving = new Set(ids);
    if (linkedSelection) {
      for (const item of group) if (item.linkedClipId) moving.add(item.linkedClipId);
    }

    followPointer(event, {
      onMove: (move) => {
        const distance = move.clientX - startX + (scroller()?.scrollLeft ?? 0) - startScroll;
        if (!dragging) {
          if (Math.hypot(move.clientX - startX, move.clientY - event.clientY) < DRAG_THRESHOLD) return;
          dragging = true;
          store.beginTransaction('Przesunięcie');
        } else if (!useHistoryStore.getState().transaction) return; // cancelled with Escape

        const delta = distance / timelineScale;
        const edges = group.flatMap((item) => [
          item.startTime + delta,
          item.startTime + item.duration + delta,
        ]);
        const startTime = Math.max(0, clip.startTime + delta + snap(edges, moving));
        const { project, moveClips } = useProjectStore.getState();
        const trackOf = (id: Id) => findClip(project, id)?.track.id ?? '';
        const moves = ids.map((clipId) => ({ clipId, trackId: trackOf(clipId), startTime }));
        const hovered = ids.length === 1 ? trackUnder(move) : null;
        const target = project.tracks.find((track) => track.id === hovered);
        const first = moves[0]!;
        const changesTrack =
          target && target.id !== first.trackId && !target.locked && isTrackCompatible(target.type, clip);
        if (changesTrack && moveClips([{ ...first, trackId: target.id }], { linked: linkedSelection })) {
          return;
        }
        moveClips(moves, { linked: linkedSelection });
      },
      onEnd: (cancelled) => {
        if (!dragging) return;
        if (cancelled) useProjectStore.getState().cancelTransaction();
        else useProjectStore.getState().commitTransaction();
      },
    });
  };
}
