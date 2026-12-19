import {
  ChevronFirst,
  ChevronLast,
  Frame,
  Maximize,
  Pause,
  Play,
  StepBack,
  StepForward,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { playbackEngine } from '@/engine/PlaybackEngine';
import { useIsDesktop } from '@/hooks/useMediaQuery';
import { stepFrames } from '@/store/timelineCommands';
import { useEditorUIStore, type PreviewQuality, type PreviewZoom } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import { formatTimecode } from '@/utils/time';
import { ASPECT_RATIOS } from '../Inspector/ProjectSettings';
import { Gizmo } from './Gizmo';
import { KeyframeButton } from './KeyframeButton';

function Timecode() {
  const fps = useProjectStore((state) => state.project.fps);
  const duration = useProjectStore((state) => state.project.duration);
  const current = useEditorUIStore((state) => formatTimecode(state.playhead, fps));
  return (
    <span className="whitespace-nowrap text-xs tabular-nums text-zinc-400" data-testid="timecode">
      <span className="text-white">{current}</span> / {formatTimecode(duration, fps)}
    </span>
  );
}

function LevelMeter() {
  const bar = useRef<HTMLDivElement>(null);
  const isPlaying = useEditorUIStore((state) => state.isPlaying);
  useEffect(() => {
    if (!isPlaying) {
      if (bar.current) bar.current.style.transform = 'scaleX(0)';
      return;
    }
    let shown = 0;
    let request = requestAnimationFrame(function update() {
      shown = Math.max(playbackEngine.level(), shown * 0.92);
      if (bar.current) bar.current.style.transform = `scaleX(${shown})`;
      request = requestAnimationFrame(update);
    });
    return () => cancelAnimationFrame(request);
  }, [isPlaying]);
  return (
    <div className="h-1 w-14 overflow-hidden rounded-full bg-line" aria-hidden>
      <div ref={bar} className="h-full origin-left bg-accent-mint" style={{ transform: 'scaleX(0)' }} />
    </div>
  );
}

const selectClass =
  'h-8 rounded-md border border-line bg-card px-1.5 text-xs outline-none focus-visible:border-accent';

export function Player() {
  const isDesktop = useIsDesktop();
  const width = useProjectStore((state) => state.project.width);
  const height = useProjectStore((state) => state.project.height);
  const isPlaying = useEditorUIStore((state) => state.isPlaying);
  const zoom = useEditorUIStore((state) => state.previewZoom);
  const quality = useEditorUIStore((state) => state.previewQuality);
  const ui = useEditorUIStore.getState();
  const root = useRef<HTMLElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState({ width: 0, height: 0 });
  const [safeZones, setSafeZones] = useState(false);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setAvailable({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    stage.current?.prepend(playbackEngine.canvas);
    playbackEngine.requestRender();
  }, []);

  const margin = isDesktop ? 24 : 12;
  const fit = Math.max(
    0.01,
    Math.min((available.width - margin) / width, (available.height - margin) / height),
  );
  const scale = zoom === 'fit' ? fit : zoom;
  const ratio = ASPECT_RATIOS.find((item) => item.width === width && item.height === height);

  return (
    <section ref={root} className="flex min-h-0 min-w-0 flex-1 flex-col bg-app" aria-label="Podgląd">
      <div
        ref={viewport}
        className="flex min-h-0 flex-1 overflow-auto"
        style={{ touchAction: zoom === 'fit' ? 'none' : undefined }}
      >
        <div
          ref={stage}
          data-testid="stage"
          className="relative m-auto shrink-0 bg-black"
          style={{ width: width * scale, height: height * scale }}
        >
          {safeZones && (
            <div className="pointer-events-none absolute inset-[5%] border border-dashed border-white/50">
              <div className="absolute inset-[5.5%] border border-dashed border-white/30" />
              <div className="absolute inset-y-0 left-1/2 w-px bg-white/25" />
              <div className="absolute inset-x-0 top-1/2 h-px bg-white/25" />
            </div>
          )}
          <Gizmo scale={scale} />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 border-t border-line bg-panel px-2 py-1">
        <Timecode />
        <div className="mx-auto flex items-center">
          {isDesktop && (
            <button type="button" className="icon-button" aria-label="Początek" onClick={() => ui.setPlayhead(0)}>
              <ChevronFirst className="h-4 w-4" />
            </button>
          )}
          <button type="button" className="icon-button" aria-label="Poprzednia klatka" onClick={() => stepFrames(-1)}>
            <StepBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="icon-button !text-white"
            aria-label={isPlaying ? 'Pauza' : 'Odtwórz'}
            onClick={() => (isPlaying ? ui.pause() : ui.play())}
          >
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          </button>
          <button type="button" className="icon-button" aria-label="Następna klatka" onClick={() => stepFrames(1)}>
            <StepForward className="h-4 w-4" />
          </button>
          {isDesktop && (
            <button
              type="button"
              className="icon-button"
              aria-label="Koniec"
              onClick={() => ui.setPlayhead(useProjectStore.getState().project.duration)}
            >
              <ChevronLast className="h-4 w-4" />
            </button>
          )}
        </div>
        {isDesktop && (
          <>
            <LevelMeter />
            <select
              aria-label="Zoom podglądu"
              className={selectClass}
              value={zoom}
              onChange={({ target }) =>
                ui.setPreviewZoom((target.value === 'fit' ? 'fit' : Number(target.value)) as PreviewZoom)
              }
            >
              <option value="fit">Dopasuj</option>
              <option value={0.5}>50%</option>
              <option value={1}>100%</option>
              <option value={2}>200%</option>
            </select>
            <select
              aria-label="Jakość podglądu"
              className={selectClass}
              value={quality}
              onChange={({ target }) => ui.setPreviewQuality(Number(target.value) as PreviewQuality)}
            >
              <option value={1}>Pełna</option>
              <option value={0.5}>1/2</option>
              <option value={0.25}>1/4</option>
            </select>
          </>
        )}
        <KeyframeButton />
        {/* On a phone the same choice is under Format. */}
        {isDesktop && (
        <select
          aria-label="Proporcje"
          className={selectClass}
          value={ratio?.label ?? 'custom'}
          onChange={({ target }) => {
            const next = ASPECT_RATIOS.find((item) => item.label === target.value);
            if (next) useProjectStore.getState().updateProject({ width: next.width, height: next.height });
          }}
        >
          {ASPECT_RATIOS.map((item) => (
            <option key={item.label}>{item.label}</option>
          ))}
          {!ratio && <option value="custom">Własne</option>}
        </select>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label="Linie pomocnicze"
          aria-pressed={safeZones}
          onClick={() => setSafeZones(!safeZones)}
        >
          <Frame className="h-4 w-4" />
        </button>
        {isDesktop && (
          <button
            type="button"
            className="icon-button"
            aria-label="Pełny ekran"
            onClick={() =>
              void (document.fullscreenElement
                ? document.exitFullscreen()
                : root.current?.requestFullscreen())
            }
          >
            <Maximize className="h-4 w-4" />
          </button>
        )}
      </div>
    </section>
  );
}
