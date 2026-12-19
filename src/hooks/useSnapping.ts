import { useCallback } from 'react';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { Id } from '@/types/editor';
import { clipEnd } from '@/utils/clips';

const SNAP_PIXELS = 9;

/**
 * Returns a function that finds the smallest correction aligning any of `times`
 * with the playhead, a marker, the start, or an edge of a clip that is not moving.
 */
export function useSnapping() {
  return useCallback((times: readonly number[], moving: ReadonlySet<Id>): number => {
    const { snapping, timelineScale, playhead } = useEditorUIStore.getState();
    if (!snapping) return 0;
    const { tracks, markers } = useProjectStore.getState().project;
    const targets = [0, playhead, ...markers.map((marker) => marker.time)];
    for (const clip of tracks.flatMap((track) => track.clips)) {
      if (!moving.has(clip.id)) targets.push(clip.startTime, clipEnd(clip));
    }
    let best = SNAP_PIXELS / timelineScale;
    let correction = 0;
    for (const time of times) {
      for (const target of targets) {
        if (Math.abs(target - time) < best) {
          best = Math.abs(target - time);
          correction = target - time;
        }
      }
    }
    return correction;
  }, []);
}
