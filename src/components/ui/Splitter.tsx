import type { PointerEvent as ReactPointerEvent } from 'react';
import { followPointer } from '@/hooks/usePointerDrag';
import { clamp } from '@/utils/time';

interface SplitterProps {
  label: string;
  axis: 'x' | 'y';
  value: number;
  min: number;
  max: number;
  /** -1 when the panel grows as the pointer moves left or up. */
  direction: 1 | -1;
  onChange: (value: number) => void;
}

export function Splitter({ label, axis, value, min, max, direction, onChange }: SplitterProps) {
  const read = (event: { clientX: number; clientY: number }) => (axis === 'x' ? event.clientX : event.clientY);
  const onPointerDown = (event: ReactPointerEvent) => {
    event.preventDefault();
    const start = read(event);
    followPointer(event, {
      onMove: (move) => onChange(clamp(value + (read(move) - start) * direction, min, max)),
      onEnd: () => undefined,
    });
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      className={`shrink-0 touch-none bg-line outline-none transition-colors hover:bg-accent focus-visible:bg-accent ${
        axis === 'x' ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize'
      }`}
      onPointerDown={onPointerDown}
    />
  );
}
