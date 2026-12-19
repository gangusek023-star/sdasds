import { RotateCw } from 'lucide-react';
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { isVisualClip, sceneAt, sceneClips } from '@/engine/scene';
import { playbackEngine } from '@/engine/PlaybackEngine';
import { usePinch } from '@/hooks/usePinch';
import { useSelectedClip } from '@/hooks/useSelection';
import { setClipValues } from '@/store/clipProperties';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { VisualClip } from '@/types/editor';
import { findClip, clipEnd } from '@/utils/clips';
import { clipBox, toBoxPoint, type ClipBox } from './gizmoMath';

type Handle = 'move' | 'rotate' | 'nw' | 'ne' | 'se' | 'sw' | 'n' | 'e' | 's' | 'w';

const SNAP_PIXELS = 8;
const MIN_SCALE = 0.02;

const HANDLES: readonly { id: Handle; x: number; y: number; cursor: string }[] = [
  { id: 'nw', x: 0, y: 0, cursor: 'nwse-resize' },
  { id: 'ne', x: 1, y: 0, cursor: 'nesw-resize' },
  { id: 'se', x: 1, y: 1, cursor: 'nwse-resize' },
  { id: 'sw', x: 0, y: 1, cursor: 'nesw-resize' },
  { id: 'n', x: 0.5, y: 0, cursor: 'ns-resize' },
  { id: 'e', x: 1, y: 0.5, cursor: 'ew-resize' },
  { id: 's', x: 0.5, y: 1, cursor: 'ns-resize' },
  { id: 'w', x: 0, y: 0.5, cursor: 'ew-resize' },
];

/** Interactive overlay exactly covering the picture. `scale` is CSS pixels per project pixel. */
export function Gizmo({ scale }: { scale: number }) {
  const project = useProjectStore((state) => state.project);
  const playhead = useEditorUIStore((state) => state.playhead);
  const isPlaying = useEditorUIStore((state) => state.isPlaying);
  const pickClipId = useEditorUIStore((state) => state.colorPickClipId);
  const selected = useSelectedClip();
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });

  const clip =
    selected &&
    isVisualClip(selected) &&
    playhead >= selected.startTime &&
    playhead < clipEnd(selected) + 1e-6
      ? selected
      : null;
  const box = clip && !isPlaying ? clipBox(project, clip, playhead) : null;

  const pinchStart = useRef<ClipBox | null>(null);
  const pinch = usePinch({
    onStart: () => {
      // The first finger has already started a move; the gesture replaces it.
      useProjectStore.getState().cancelTransaction();
      pinchStart.current = box;
      useProjectStore.getState().beginTransaction('Przekształcenie');
    },
    onChange: ({ factor, turn }) => {
      const from = pinchStart.current?.transform;
      if (!clip || !from) return;
      const raw = from.rotation + turn;
      const nearest = Math.round(raw / 90) * 90;
      setClipValues(clip.id, {
        scaleX: Math.max(MIN_SCALE, from.scaleX * factor),
        scaleY: Math.max(MIN_SCALE, from.scaleY * factor),
        rotation: Math.abs(raw - nearest) < 5 ? nearest : Math.round(raw),
      });
    },
    onEnd: () => useProjectStore.getState().commitTransaction(),
  });

  const pointOf = (event: { clientX: number; clientY: number }, area: Element) => {
    const rect = area.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left - rect.width / 2) / scale,
      y: (event.clientY - rect.top - rect.height / 2) / scale,
    };
  };

  const snapMove = (x: number, y: number, width: number, height: number) => {
    const threshold = SNAP_PIXELS / scale;
    const axis = (value: number, size: number, canvas: number) => {
      const candidates = [
        { value: 0, guide: 0 },
        { value: -canvas / 2 + size / 2, guide: -canvas / 2 },
        { value: canvas / 2 - size / 2, guide: canvas / 2 },
      ];
      const hit = candidates.find((candidate) => Math.abs(candidate.value - value) < threshold);
      return hit ?? { value, guide: null };
    };
    const snappedX = axis(x, width, project.width);
    const snappedY = axis(y, height, project.height);
    setGuides({ x: snappedX.guide, y: snappedY.guide });
    return { x: Math.round(snappedX.value), y: Math.round(snappedY.value) };
  };

  const startDrag = (event: ReactPointerEvent, handle: Handle, target: VisualClip, start: ClipBox) => {
    event.stopPropagation();
    const element = event.currentTarget;
    const area = element.closest('[data-gizmo-area]');
    if (!area) return;
    element.setPointerCapture(event.pointerId);
    const origin = pointOf(event, area);
    const { transform, width, height } = start;
    const angle = (transform.rotation * Math.PI) / 180;
    useProjectStore.getState().beginTransaction('Przekształcenie');

    const onMove = (move: PointerEvent) => {
      if (pinch.active.current) return;
      const point = pointOf(move, area);
      // Entrance animations offset the picture; only the base value is edited.
      const live = findClip(useProjectStore.getState().project, target.id)?.clip;
      if (!live || !isVisualClip(live)) return;
      if (handle === 'move') {
        const next = snapMove(
          transform.x + point.x - origin.x,
          transform.y + point.y - origin.y,
          Math.abs(width * transform.scaleX),
          Math.abs(height * transform.scaleY),
        );
        setClipValues(target.id, next);
        return;
      }
      if (handle === 'rotate') {
        const turn =
          Math.atan2(point.y - transform.y, point.x - transform.x) -
          Math.atan2(origin.y - transform.y, origin.x - transform.x);
        let rotation = transform.rotation + (turn * 180) / Math.PI;
        rotation = ((((rotation + 180) % 360) + 360) % 360) - 180;
        const nearest = Math.round(rotation / 45) * 45;
        if (Math.abs(nearest - rotation) < 3) rotation = nearest;
        setClipValues(target.id, { rotation: Math.round(rotation * 10) / 10 });
        return;
      }
      const toLocal = (p: { x: number; y: number }) => {
        const dx = p.x - transform.x;
        const dy = p.y - transform.y;
        return {
          x: dx * Math.cos(angle) + dy * Math.sin(angle),
          y: -dx * Math.sin(angle) + dy * Math.cos(angle),
        };
      };
      const from = toLocal(origin);
      const to = toLocal(point);
      const isCorner = handle.length === 2;
      if (isCorner && !move.shiftKey) {
        const factor = Math.hypot(to.x, to.y) / Math.max(1, Math.hypot(from.x, from.y));
        setClipValues(target.id, {
          scaleX: Math.max(MIN_SCALE, transform.scaleX * factor),
          scaleY: Math.max(MIN_SCALE, transform.scaleY * factor),
        });
        return;
      }
      const values: { scaleX?: number; scaleY?: number } = {};
      if (handle !== 'n' && handle !== 's') {
        values.scaleX = Math.max(MIN_SCALE, transform.scaleX * Math.abs(to.x / (from.x || 1)));
      }
      if (handle !== 'e' && handle !== 'w') {
        values.scaleY = Math.max(MIN_SCALE, transform.scaleY * Math.abs(to.y / (from.y || 1)));
      }
      setClipValues(target.id, values);
    };
    const onEnd = () => {
      element.removeEventListener('pointermove', onMove as EventListener);
      element.removeEventListener('lostpointercapture', onEnd);
      setGuides({ x: null, y: null });
      if (!pinch.active.current) useProjectStore.getState().commitTransaction();
    };
    element.addEventListener('pointermove', onMove as EventListener);
    element.addEventListener('lostpointercapture', onEnd);
  };

  const onAreaDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const point = pointOf(event, event.currentTarget);
    const ui = useEditorUIStore.getState();
    if (pickClipId) {
      const target = findClip(project, pickClipId)?.clip;
      const asset =
        target && 'assetId' in target
          ? project.mediaAssets.find((candidate) => candidate.id === target.assetId)
          : undefined;
      if (target && asset && isVisualClip(target)) {
        const geometry = clipBox(project, target, playhead);
        let { u, v } = toBoxPoint(geometry, point.x, point.y);
        if (geometry.transform.flipX) u = 1 - u;
        if (geometry.transform.flipY) v = 1 - v;
        const color =
          u >= 0 && u <= 1 && v >= 0 && v <= 1
            ? playbackEngine.pickSourceColor(target, asset, u, v)
            : null;
        if (color) {
          useProjectStore.getState().updateClip(pickClipId, (draft) => {
            if ('chromaKey' in draft && draft.chromaKey) draft.chromaKey.color = color;
          });
          ui.setColorPickClip(null);
        } else ui.notify('Wskaż punkt na obrazie klipu.');
      }
      return;
    }
    const locked = new Set(project.tracks.filter((track) => track.locked).map((track) => track.id));
    const hit = sceneClips(sceneAt(project, playhead))
      .reverse()
      .find((candidate) => {
        if (locked.has(candidate.trackId)) return false;
        const { u, v } = toBoxPoint(clipBox(project, candidate, playhead), point.x, point.y);
        return u >= 0 && u <= 1 && v >= 0 && v <= 1;
      });
    if (!hit) {
      ui.clearSelection();
      return;
    }
    ui.selectClips([hit.id]);
    if (!isPlaying) startDrag(event, 'move', hit, clipBox(project, hit, playhead));
  };

  const width = box ? box.width * box.transform.scaleX * scale : 0;
  const height = box ? box.height * box.transform.scaleY * scale : 0;

  // Below a clip that fills the canvas there is no room for the handle.
  const rotateInside =
    box !== null && box.transform.y * scale + height / 2 + 48 > (project.height * scale) / 2;

  return (
    <div
      data-gizmo-area
      {...pinch.handlers}
      className={`absolute inset-0 touch-none ${pickClipId ? 'cursor-crosshair' : ''}`}
      onPointerDown={onAreaDown}
    >
      {guides.x !== null && (
        <div
          className="pointer-events-none absolute inset-y-0 w-px bg-accent-mint"
          style={{ left: `${(guides.x / project.width + 0.5) * 100}%` }}
        />
      )}
      {guides.y !== null && (
        <div
          className="pointer-events-none absolute inset-x-0 h-px bg-accent-mint"
          style={{ top: `${(guides.y / project.height + 0.5) * 100}%` }}
        />
      )}
      {clip && box && !pickClipId && (
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 border border-accent"
          style={{
            width,
            height,
            marginLeft: -width / 2,
            marginTop: -height / 2,
            transform: `translate(${box.transform.x * scale}px, ${box.transform.y * scale}px) rotate(${box.transform.rotation}deg)`,
          }}
        >
          {HANDLES.map((handle) => (
            <div
              key={handle.id}
              data-handle={handle.id}
              className="pointer-events-auto absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
              style={{ left: `${handle.x * 100}%`, top: `${handle.y * 100}%`, cursor: handle.cursor }}
              onPointerDown={(event) => startDrag(event, handle.id, clip, box)}
            >
              <span
                className={`bg-white shadow ${handle.id.length === 2 ? 'h-2.5 w-2.5 rounded-full' : 'h-1.5 w-1.5 rounded-sm'}`}
              />
            </div>
          ))}
          <div
            className={`pointer-events-auto absolute left-1/2 top-full flex h-7 w-7 -translate-x-1/2 cursor-grab items-center justify-center rounded-full bg-white text-app shadow ${rotateInside ? '-mt-12' : 'mt-4'}`}
            onPointerDown={(event) => startDrag(event, 'rotate', clip, box)}
          >
            <RotateCw className="h-3.5 w-3.5" />
          </div>
        </div>
      )}
    </div>
  );
}
