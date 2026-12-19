import { formatDuration } from '@/utils/time';

const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
const MIN_LABEL_GAP = 70;

interface RulerProps {
  scale: number;
  fps: number;
  viewStart: number;
  viewEnd: number;
}

export function Ruler({ scale, fps, viewStart, viewEnd }: RulerProps) {
  const steps = [1 / fps, 5 / fps, 10 / fps, ...STEPS];
  const step = steps.find((candidate) => candidate * scale >= MIN_LABEL_GAP) ?? 3600;
  const ticks = [];
  for (let index = Math.max(0, Math.floor(viewStart / scale / step)); index * step * scale < viewEnd; index += 1) {
    const time = index * step;
    const frames = Math.round(time * fps) % Math.round(fps);
    const label = step < 0.5 && frames !== 0 ? `${frames}f` : formatDuration(Math.floor(time + 1e-6));
    ticks.push(
      <div
        key={index}
        className="pointer-events-none absolute bottom-0 border-l border-zinc-600 pl-1 text-[10px] leading-4 text-zinc-500"
        style={{ left: time * scale, height: 18 }}
      >
        {step === 0.5 && index % 2 === 1 ? '' : label}
      </div>,
    );
  }
  return <>{ticks}</>;
}
