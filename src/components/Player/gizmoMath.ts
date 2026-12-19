import { naturalSize } from '@/engine/CanvasRenderer';
import { resolveTransform, type ResolvedTransform } from '@/engine/scene';
import type { Project, VisualClip } from '@/types/editor';

export interface ClipBox {
  transform: ResolvedTransform;
  /** Unscaled size in project pixels. */
  width: number;
  height: number;
}

export const clipBox = (project: Project, clip: VisualClip, time: number): ClipBox => ({
  transform: resolveTransform(clip, time - clip.startTime, project),
  ...naturalSize(clip, project),
});

/** Canvas point (project pixels from the centre) to 0..1 box coordinates from the top left. */
export function toBoxPoint({ transform, width, height }: ClipBox, x: number, y: number) {
  const angle = (-transform.rotation * Math.PI) / 180;
  const dx = x - transform.x;
  const dy = y - transform.y;
  return {
    u: (dx * Math.cos(angle) - dy * Math.sin(angle)) / (width * transform.scaleX) + 0.5,
    v: (dx * Math.sin(angle) + dy * Math.cos(angle)) / (height * transform.scaleY) + 0.5,
  };
}
