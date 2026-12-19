import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { SpeedPoint, TimedClip } from '@/types/editor';
import { cubicBezier, lerp, MAX_SPEED, MIN_SPEED } from '@/utils/curves';
import { createId } from '@/utils/factories';
import { clamp } from '@/utils/time';
import { NumberField, Section, Toggle } from '../ui/Field';
import { updateClip } from './update';

const PRESETS: readonly { label: string; points: readonly (readonly [position: number, speed: number])[] }[] = [
  { label: 'Montaż', points: [[0, 1], [0.2, 3], [0.4, 0.6], [0.6, 3], [0.8, 0.6], [1, 1]] },
  { label: 'Bohater', points: [[0, 3], [0.35, 3], [0.5, 0.4], [0.65, 0.4], [0.85, 3], [1, 3]] },
  { label: 'Pocisk', points: [[0, 4], [0.3, 4], [0.42, 0.25], [0.6, 0.25], [0.72, 4], [1, 4]] },
  { label: 'Skok', points: [[0, 1], [0.4, 1], [0.48, 6], [0.56, 6], [0.64, 1], [1, 1]] },
];

const EASE: SpeedPoint['bezierControls'] = [0.42, 0, 0.58, 1];
const WIDTH = 260;
const HEIGHT = 110;
const LOG_RANGE = Math.log(MAX_SPEED / MIN_SPEED);

const speedToY = (speed: number) => HEIGHT * (1 - Math.log(speed / MIN_SPEED) / LOG_RANGE);
const yToSpeed = (y: number) => MIN_SPEED * Math.exp((1 - clamp(y / HEIGHT, 0, 1)) * LOG_RANGE);

function CurveEditor({ clip, onChange }: { clip: TimedClip; onChange: (curve: SpeedPoint[]) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const { speedCurve: points, sourceStart, sourceDuration } = clip;
  const toX = (time: number) => ((time - sourceStart) / sourceDuration) * WIDTH;

  const path = points
    .slice(1)
    .flatMap((to, index) => {
      const from = points[index]!;
      return Array.from({ length: 17 }, (_, i) => {
        const t = i / 16;
        const speed = lerp(from.speed, to.speed, cubicBezier(t, from.bezierControls));
        return `${toX(lerp(from.sourceTime, to.sourceTime, t))},${speedToY(clamp(speed, MIN_SPEED, MAX_SPEED))}`;
      });
    })
    .join(' ');

  const position = (event: { clientX: number; clientY: number }) => {
    const rect = svg.current?.getBoundingClientRect();
    if (!rect) return { time: sourceStart, speed: 1 };
    const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    return {
      time: sourceStart + x * sourceDuration,
      speed: yToSpeed(((event.clientY - rect.top) / rect.height) * HEIGHT),
    };
  };

  const drag = (event: ReactPointerEvent<SVGCircleElement>, id: string) => {
    event.stopPropagation();
    const element = event.currentTarget;
    element.setPointerCapture(event.pointerId);
    useProjectStore.getState().beginTransaction('Krzywa prędkości');
    const index = points.findIndex((point) => point.id === id);
    const gap = sourceDuration * 0.02;
    const move = (next: PointerEvent) => {
      const { time, speed } = position(next);
      const low = index === 0 ? points[0]!.sourceTime : points[index - 1]!.sourceTime + gap;
      const high = index === points.length - 1 ? points[index]!.sourceTime : points[index + 1]!.sourceTime - gap;
      onChange(
        points.map((point) =>
          point.id === id ? { ...point, speed, sourceTime: clamp(time, low, Math.max(low, high)) } : point,
        ),
      );
    };
    const end = () => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('lostpointercapture', end);
      useProjectStore.getState().commitTransaction();
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('lostpointercapture', end);
  };

  return (
    <>
      <svg
        ref={svg}
        viewBox={`-8 -8 ${WIDTH + 16} ${HEIGHT + 16}`}
        className="w-full touch-none rounded-md border border-line bg-card"
        role="group"
        aria-label="Krzywa prędkości"
        onDoubleClick={(event) => {
          const { time, speed } = position(event);
          onChange(
            [...points, { id: createId(), sourceTime: time, speed, bezierControls: EASE }].sort(
              (a, b) => a.sourceTime - b.sourceTime,
            ),
          );
        }}
      >
        {[0.1, 1, 10].map((speed) => (
          <g key={speed}>
            <line x1={0} x2={WIDTH} y1={speedToY(speed)} y2={speedToY(speed)} stroke="#3a3a48" strokeDasharray="3 3" />
            <text x={2} y={speedToY(speed) + (speed === 10 ? 10 : -3)} fill="#71717a" fontSize={9}>
              {speed}×
            </text>
          </g>
        ))}
        <polyline points={path} fill="none" stroke="#00D2FF" strokeWidth={2} />
        {points.map((point, index) => (
          <circle
            key={point.id}
            cx={toX(point.sourceTime)}
            cy={speedToY(point.speed)}
            r={7}
            fill="#fff"
            stroke="#00D2FF"
            strokeWidth={2}
            className="cursor-grab"
            onPointerDown={(event) => drag(event, point.id)}
            onDoubleClick={(event) => {
              event.stopPropagation();
              if (index > 0 && index < points.length - 1) {
                onChange(points.filter((candidate) => candidate.id !== point.id));
              }
            }}
          />
        ))}
      </svg>
      <p className="text-xs text-zinc-500">Dotknij dwukrotnie, aby dodać lub usunąć punkt.</p>
    </>
  );
}

export function SpeedSection({ clip }: { clip: TimedClip }) {
  const linked = useEditorUIStore((state) => state.linkedSelection);
  const options = { linked, groupKey: `speed:${clip.id}` };
  const { setClipSpeed, reverseClip } = useProjectStore.getState();
  const setCurve = (speedCurve: SpeedPoint[]) => setClipSpeed(clip.id, { speedCurve }, options);
  return (
    <>
      <Section title="Prędkość">
        {clip.speedCurve.length === 0 && (
          <NumberField
            label="Prędkość"
            unit="×"
            step={0.05}
            min={MIN_SPEED}
            max={MAX_SPEED}
            value={clip.speed}
            onChange={(speed) => setClipSpeed(clip.id, { speed }, options)}
          />
        )}
        <p className="text-xs text-zinc-500">Długość klipu: {clip.duration.toFixed(2)} s</p>
        <Toggle
          label="Zachowaj wysokość dźwięku"
          checked={clip.keepPitch}
          onChange={(keepPitch) =>
            updateClip(clip, 'keepPitch', (draft) => {
              draft.keepPitch = keepPitch;
            })
          }
        />
        <Toggle label="Odtwarzaj od tyłu" checked={clip.reversed} onChange={() => reverseClip(clip.id, { linked })} />
      </Section>
      <Section title="Krzywa prędkości">
        <div className="grid grid-cols-5 gap-1.5">
          <button type="button" className="tile" aria-pressed={clip.speedCurve.length === 0} onClick={() => setCurve([])}>
            Brak
          </button>
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="tile"
              onClick={() =>
                setCurve(
                  preset.points.map(([position, speed]) => ({
                    id: createId(),
                    sourceTime: clip.sourceStart + position * clip.sourceDuration,
                    speed,
                    bezierControls: EASE,
                  })),
                )
              }
            >
              {preset.label}
            </button>
          ))}
        </div>
        {clip.speedCurve.length > 0 && <CurveEditor clip={clip} onChange={setCurve} />}
      </Section>
    </>
  );
}
