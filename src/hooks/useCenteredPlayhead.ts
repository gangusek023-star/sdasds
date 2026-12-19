import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useHistoryStore } from '@/store/useHistoryStore';
import { useProjectStore } from '@/store/useProjectStore';
import { clamp, snapToFrame } from '@/utils/time';

/**
 * Phone timeline: the playhead stands still in the middle and the tracks move under
 * it, so scrolling with a finger is scrubbing. Returns the scroll handler.
 */
export function useCenteredPlayhead(
  scroller: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  layoutKey: number,
): () => void {
  const scale = useEditorUIStore((state) => state.timelineScale);
  /** True while a scroll moves the playhead, which must not scroll back. */
  const scrubbing = useRef(false);

  useLayoutEffect(() => {
    if (enabled && scroller.current) {
      scroller.current.scrollLeft = useEditorUIStore.getState().playhead * scale;
    }
  }, [enabled, scale, layoutKey, scroller]);

  useEffect(() => {
    if (!enabled) return;
    return useEditorUIStore.subscribe((state, previous) => {
      if (state.playhead === previous.playhead || scrubbing.current || !scroller.current) return;
      scroller.current.scrollLeft = state.playhead * state.timelineScale;
    });
  }, [enabled, scroller]);

  return () => {
    const element = scroller.current;
    const { isPlaying, playhead, timelineScale, setPlayhead } = useEditorUIStore.getState();
    if (!enabled || !element || isPlaying || useHistoryStore.getState().transaction) return;
    if (Math.abs(element.scrollLeft - playhead * timelineScale) < 1.5) return;
    const { duration, fps } = useProjectStore.getState().project;
    scrubbing.current = true;
    setPlayhead(clamp(snapToFrame(element.scrollLeft / timelineScale, fps), 0, duration));
    scrubbing.current = false;
  };
}
