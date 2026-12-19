import { Plus } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { transitionBefore } from '@/engine/scene';
import { useCenteredPlayhead } from '@/hooks/useCenteredPlayhead';
import { useDragClip } from '@/hooks/useDragClip';
import { useIsDesktop } from '@/hooks/useMediaQuery';
import { followPointer } from '@/hooks/usePointerDrag';
import { useResizeClip } from '@/hooks/useResizeClip';
import { useSnapping } from '@/hooks/useSnapping';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { TimelineMarker } from '@/types/editor';
import { clipEnd } from '@/utils/clips';
import { clamp, snapToFrame } from '@/utils/time';
import { ClipView } from './ClipView';
import { Ruler } from './Ruler';
import { Toolbar } from './Toolbar';
import { TrackHeader } from './TrackHeader';

export const ASSET_DRAG_TYPE = 'application/x-editor-asset';

const RULER_HEIGHT = 26;
/** The visible window is rounded to this, so scrolling rarely re-renders clips. */
const VIEW_STEP = 400;

function Playhead({ scale }: { scale: number }) {
  const playhead = useEditorUIStore((state) => state.playhead);
  return (
    <div
      data-testid="playhead"
      className="pointer-events-none absolute inset-y-0 left-0 z-20 w-0.5 bg-playhead"
      style={{ transform: `translateX(${playhead * scale - 1}px)` }}
    >
      <div className="sticky top-0 -ml-[5px] h-3 w-3 rounded-b-full bg-playhead" />
    </div>
  );
}

function Marker({ marker, scale }: { marker: TimelineMarker; scale: number }) {
  const { updateMarker, removeMarker } = useProjectStore.getState();
  const [editing, setEditing] = useState(false);
  return (
    <div className="absolute inset-y-0 z-10" style={{ left: marker.time * scale }}>
      {editing ? (
        <span className="absolute top-0 flex rounded bg-card shadow-lg">
          <input
            autoFocus
            aria-label="Etykieta markera"
            className="w-28 rounded border border-accent bg-card px-1.5 text-xs outline-none"
            defaultValue={marker.label}
            onPointerDown={(event) => event.stopPropagation()}
            onBlur={(event) => {
              updateMarker(marker.id, { label: event.target.value });
              setEditing(false);
            }}
            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          />
          <button
            type="button"
            className="px-2 text-xs text-playhead"
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              removeMarker(marker.id);
            }}
          >
            Usuń
          </button>
        </span>
      ) : (
        <button
          type="button"
          aria-label={`Marker ${marker.label}`}
          className="absolute top-0 -ml-1.5 flex h-4 items-center gap-1 whitespace-nowrap text-[10px]"
          style={{ color: marker.color }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => useEditorUIStore.getState().setPlayhead(marker.time)}
          onDoubleClick={() => setEditing(true)}
          onContextMenu={(event) => {
            event.preventDefault();
            setEditing(true);
          }}
        >
          <span className="h-2.5 w-2.5 rotate-45 bg-current" />
          {marker.label}
        </button>
      )}
    </div>
  );
}

export function Timeline() {
  const isDesktop = useIsDesktop();
  const project = useProjectStore((state) => state.project);
  const scale = useEditorUIStore((state) => state.timelineScale);
  const selectedIds = useEditorUIStore((state) => state.selectedClipIds);
  const tool = useEditorUIStore((state) => state.tool);
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ start: 0, width: 800, full: 0 });
  const [lasso, setLasso] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  /** The click that ends a lasso must not move the playhead. */
  const lassoUsed = useRef(false);
  const headerWidth = isDesktop ? 176 : 40;
  const centered = !isDesktop;
  /** Room before time zero, so that it can reach the middle of the screen. */
  const lead = centered ? Math.max(0, view.full / 2 - headerWidth) : 0;
  const onCenteredScroll = useCenteredPlayhead(scroller, centered, view.full);
  const snap = useSnapping();

  const getScroller = useCallback(() => scroller.current, []);
  const startDrag = useDragClip(getScroller);
  const startTrim = useResizeClip();
  const dragRef = useRef(startDrag);
  const trimRef = useRef(startTrim);
  dragRef.current = startDrag;
  trimRef.current = startTrim;
  // Stable callbacks keep memoized clips from re-rendering.
  const onDrag = useCallback<typeof startDrag>((event, clip) => dragRef.current(event, clip), []);
  const onTrim = useCallback<typeof startTrim>((event, clip, edge) => trimRef.current(event, clip, edge), []);

  const updateView = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    const offset = centered ? element.scrollLeft - element.clientWidth / 2 : element.scrollLeft;
    const start = Math.floor(offset / VIEW_STEP) * VIEW_STEP;
    const width = Math.ceil(element.clientWidth / VIEW_STEP) * VIEW_STEP;
    const full = element.clientWidth;
    setView((old) =>
      old.start === start && old.width === width && old.full === full ? old : { start, width, full },
    );
  }, [centered]);

  useLayoutEffect(() => {
    updateView();
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(updateView);
    observer.observe(element);
    return () => observer.disconnect();
  }, [updateView]);

  const zoomAround = useCallback((nextScale: number, clientX: number) => {
    const element = scroller.current;
    if (!element) return;
    if (centered) {
      useEditorUIStore.getState().setTimelineScale(nextScale);
      return;
    }
    const header = element.querySelector('[data-headers]')?.clientWidth ?? 0;
    const offset = clientX - element.getBoundingClientRect().left - header;
    const time = (element.scrollLeft + offset) / useEditorUIStore.getState().timelineScale;
    useEditorUIStore.getState().setTimelineScale(nextScale);
    requestAnimationFrame(() => {
      element.scrollLeft = time * useEditorUIStore.getState().timelineScale - offset;
    });
  }, [centered]);

  // React attaches wheel and touch listeners as passive, which cannot stop page zoom.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        zoomAround(useEditorUIStore.getState().timelineScale * Math.exp(-event.deltaY * 0.002), event.clientX);
      } else if (event.shiftKey && event.deltaX === 0) {
        event.preventDefault();
        element.scrollLeft += event.deltaY;
      }
    };
    let pinch: { distance: number; scale: number } | null = null;
    const distanceOf = (touches: TouchList) =>
      Math.hypot(touches[0]!.clientX - touches[1]!.clientX, touches[0]!.clientY - touches[1]!.clientY);
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      useProjectStore.getState().cancelTransaction();
      pinch = { distance: distanceOf(event.touches), scale: useEditorUIStore.getState().timelineScale };
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return;
      event.preventDefault();
      const center = (event.touches[0]!.clientX + event.touches[1]!.clientX) / 2;
      zoomAround((pinch.scale * distanceOf(event.touches)) / Math.max(1, pinch.distance), center);
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) pinch = null;
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('touchstart', onTouchStart, { passive: true });
    element.addEventListener('touchmove', onTouchMove, { passive: false });
    element.addEventListener('touchend', onTouchEnd);
    return () => {
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('touchstart', onTouchStart);
      element.removeEventListener('touchmove', onTouchMove);
      element.removeEventListener('touchend', onTouchEnd);
    };
  }, [zoomAround]);

  // Keeps the playhead in view during playback.
  useEffect(
    () =>
      useEditorUIStore.subscribe((state) => {
        const element = scroller.current;
        if (!element || !state.isPlaying || centered) return;
        const x = state.playhead * state.timelineScale;
        const visible = element.clientWidth - headerWidth;
        if (x < element.scrollLeft || x > element.scrollLeft + visible - 24) {
          element.scrollLeft = Math.max(0, x - 40);
        }
      }),
    [headerWidth, centered],
  );

  const contentWidth = centered
    ? lead + project.duration * scale + view.full / 2
    : Math.max(view.width, (project.duration + 10) * scale + 200);
  const rows = useMemo(() => project.tracks.toReversed(), [project.tracks]);
  const viewStart = Math.max(0, view.start - VIEW_STEP);
  const viewEnd = view.start + view.width + VIEW_STEP * 2;
  const selection = useMemo(() => new Set(selectedIds), [selectedIds]);

  const timeAt = (clientX: number): number => {
    const lanes = scroller.current?.querySelector('[data-lanes]');
    if (!lanes) return 0;
    return Math.max(0, (clientX - lanes.getBoundingClientRect().left) / useEditorUIStore.getState().timelineScale);
  };

  const scrub = (event: ReactPointerEvent) => {
    if (event.button !== 0 || centered) return;
    const ui = useEditorUIStore.getState();
    ui.pause();
    const seek = (clientX: number) => {
      const { project: current } = useProjectStore.getState();
      ui.setPlayhead(clamp(snapToFrame(timeAt(clientX), current.fps), 0, current.duration));
    };
    seek(event.clientX);
    followPointer(event, { onMove: (move) => seek(move.clientX), onEnd: () => undefined });
  };

  const onLaneDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.pointerType === 'touch') return;
    const area = event.currentTarget.getBoundingClientRect();
    const origin = { x: event.clientX - area.left, y: event.clientY - area.top };
    let moved = false;
    lassoUsed.current = false;
    followPointer(event, {
      onMove: (move) => {
        const lanes = scroller.current?.querySelector('[data-lanes]')?.getBoundingClientRect();
        if (!lanes) return;
        const x = move.clientX - lanes.left;
        const y = move.clientY - lanes.top;
        if (!moved && Math.hypot(x - origin.x, y - origin.y) < 4) return;
        moved = true;
        lassoUsed.current = true;
        const box = {
          left: Math.min(x, origin.x),
          top: Math.min(y, origin.y),
          width: Math.abs(x - origin.x),
          height: Math.abs(y - origin.y),
        };
        setLasso(box);
        let top = 0;
        const hits: string[] = [];
        for (const track of rows) {
          const overlapsRow = top < box.top + box.height && top + track.height > box.top;
          top += track.height;
          if (!overlapsRow || track.locked) continue;
          for (const clip of track.clips) {
            const overlaps =
              clip.startTime * scale < box.left + box.width && clipEnd(clip) * scale > box.left;
            if (overlaps) hits.push(clip.id);
          }
        }
        useEditorUIStore.getState().selectClips(hits);
      },
      onEnd: () => {
        setLasso(null);
        if (moved) return;
        useEditorUIStore.getState().clearSelection();
      },
    });
  };

  const onLaneClick = (event: React.MouseEvent) => {
    if (centered) {
      useEditorUIStore.getState().clearSelection();
      return;
    }
    const { duration, fps } = useProjectStore.getState().project;
    if (lassoUsed.current) return;
    useEditorUIStore.getState().setPlayhead(clamp(snapToFrame(timeAt(event.clientX), fps), 0, duration));
  };

  const fitToView = () => {
    const element = scroller.current;
    if (!element || project.duration === 0) return;
    useEditorUIStore.getState().setTimelineScale((element.clientWidth - headerWidth - 40) / project.duration);
    element.scrollLeft = 0;
  };

  const onDrop = (event: React.DragEvent) => {
    const assetId = event.dataTransfer.getData(ASSET_DRAG_TYPE);
    if (!assetId) return;
    event.preventDefault();
    event.stopPropagation();
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-track-id]') : null;
    const time = timeAt(event.clientX);
    const at = time + snap([time], new Set());
    const { addClipFromAsset } = useProjectStore.getState();
    const id = addClipFromAsset(assetId, at, row?.dataset.trackId) ?? addClipFromAsset(assetId, at);
    if (id) useEditorUIStore.getState().selectClips([id]);
  };

  return (
    <section className="flex h-full min-h-0 flex-col bg-app" aria-label="Oś czasu">
      <Toolbar onFit={fitToView} />
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        data-testid="timeline-scroller"
        className={`relative min-h-0 flex-1 overflow-auto ${centered ? 'no-scrollbar' : ''}`}
        onScroll={() => {
          updateView();
          onCenteredScroll();
        }}
        onPointerDown={() => centered && useEditorUIStore.getState().pause()}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes(ASSET_DRAG_TYPE)) event.preventDefault();
        }}
        onDrop={onDrop}
      >
        <div className="relative flex min-h-full" style={{ width: contentWidth + headerWidth }}>
          <div
            data-headers
            className="sticky left-0 z-30 shrink-0 border-r border-line bg-panel"
            style={{ width: headerWidth }}
          >
            <div className="sticky top-0 z-10 border-b border-line bg-panel" style={{ height: RULER_HEIGHT }} />
            {rows.map((track) => (
              <TrackHeader key={track.id} track={track} compact={!isDesktop} />
            ))}
          </div>
          <div className="relative grow" style={{ marginLeft: lead }}>
            <div
              data-testid="ruler"
              className={`sticky top-0 z-[15] border-b border-line bg-panel ${centered ? '' : 'cursor-pointer touch-none'}`}
              style={{ height: RULER_HEIGHT }}
              onPointerDown={scrub}
            >
              <Ruler scale={scale} fps={project.fps} viewStart={viewStart} viewEnd={viewEnd} />
              {project.markers.map((marker) => (
                <Marker key={marker.id} marker={marker} scale={scale} />
              ))}
            </div>
            <div
              data-lanes
              className={`relative ${tool === 'blade' ? 'cursor-crosshair' : ''}`}
              onPointerDown={onLaneDown}
              onClick={onLaneClick}
            >
              {rows.map((track) => (
                <div
                  key={track.id}
                  data-track-id={track.id}
                  className={`relative border-b border-line/60 ${track.visible ? '' : 'opacity-40'}`}
                  style={{ height: track.height }}
                >
                  {track.clips.map((clip, index) => {
                    const isVisible = clip.startTime * scale < viewEnd && clipEnd(clip) * scale > viewStart;
                    if (!isVisible && !selection.has(clip.id)) return null;
                    const transition = transitionBefore(track.clips, index);
                    return (
                      <ClipView
                        key={clip.id}
                        clip={clip}
                        scale={scale}
                        height={track.height}
                        selected={selection.has(clip.id)}
                        locked={track.locked}
                        viewStart={viewStart}
                        viewEnd={viewEnd}
                        transitionHalf={transition ? transition.end - clip.startTime : 0}
                        onDrag={onDrag}
                        onTrim={onTrim}
                      />
                    );
                  })}
                </div>
              ))}
              {project.duration === 0 && isDesktop && (
                <p className="pointer-events-none absolute inset-0 flex items-center pl-6 text-zinc-500">
                  Dodaj media, a pojawią się tutaj.
                </p>
              )}
              {lasso && <div className="absolute z-20 border border-accent bg-accent/10" style={lasso} />}
            </div>
            {!centered && <Playhead scale={scale} />}
          </div>
        </div>
      </div>
      {centered && (
        <div
          data-testid="playhead"
          className="pointer-events-none absolute inset-y-0 left-1/2 z-20 -ml-px w-0.5 rounded-full bg-white shadow-[0_0_6px_rgba(0,0,0,0.8)]"
        />
      )}
      {centered && (
        <button
          type="button"
          aria-label="Dodaj media"
          className={`absolute z-30 flex items-center justify-center gap-2 rounded-xl bg-white font-semibold text-app shadow-lg ${
            project.duration === 0 ? 'inset-x-12 top-1/2 h-14 -translate-y-1/2 text-base' : 'bottom-2 right-2 h-11 w-11'
          }`}
          onClick={() => {
            const ui = useEditorUIStore.getState();
            ui.setAssetTab('media');
            ui.setSheet('assets');
          }}
        >
          <Plus className="h-6 w-6" />
          {project.duration === 0 && 'Dodaj filmy i zdjęcia'}
        </button>
      )}
      </div>
    </section>
  );
}
