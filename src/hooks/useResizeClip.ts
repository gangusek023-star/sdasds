import type { PointerEvent as ReactPointerEvent } from 'react';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useHistoryStore } from '@/store/useHistoryStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { Clip } from '@/types/editor';
import { clipEnd, findClip, type ClipEdge } from '@/utils/clips';
import { followPointer } from './usePointerDrag';
import { useSnapping } from './useSnapping';

/** Trims one edge; the preview shows the frame at that edge meanwhile. */
export function useResizeClip() {
  const snap = useSnapping();
  return (event: ReactPointerEvent, clip: Clip, edge: ClipEdge) => {
    event.stopPropagation();
    const { timelineScale, linkedSelection, playhead, selectClips, setPlayhead } =
      useEditorUIStore.getState();
    const startX = event.clientX;
    const origin = edge === 'start' ? clip.startTime : clipEnd(clip);
    const moving = new Set([clip.id, ...(clip.linkedClipId ? [clip.linkedClipId] : [])]);
    selectClips([clip.id]);
    useProjectStore.getState().beginTransaction('Przycięcie');

    followPointer(event, {
      onMove: (move) => {
        if (!useHistoryStore.getState().transaction) return;
        const time = origin + (move.clientX - startX) / timelineScale;
        const { trimClipEdge, project } = useProjectStore.getState();
        // The playhead follows the edge, so it must not be a snap target itself.
        setPlayhead(playhead);
        trimClipEdge(clip.id, edge, time + snap([time], moving), { linked: linkedSelection });
        const trimmed = findClip(useProjectStore.getState().project, clip.id)?.clip;
        if (trimmed) {
          setPlayhead(
            edge === 'start' ? trimmed.startTime : clipEnd(trimmed) - 1 / project.fps,
          );
        }
      },
      onEnd: (cancelled) => {
        if (cancelled) useProjectStore.getState().cancelTransaction();
        else useProjectStore.getState().commitTransaction();
        setPlayhead(playhead);
      },
    });
  };
}
