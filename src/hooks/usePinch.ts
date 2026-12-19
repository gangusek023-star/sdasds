import { useRef, type PointerEvent as ReactPointerEvent } from 'react';

interface Pinch {
  /** Distance between the fingers relative to the start. */
  factor: number;
  /** Degrees turned since the start. */
  turn: number;
}

interface PinchHandlers {
  onStart: () => void;
  onChange: (pinch: Pinch) => void;
  onEnd: () => void;
}

/** Two-finger gesture. `active` is true from the second finger down until all are up. */
export function usePinch({ onStart, onChange, onEnd }: PinchHandlers) {
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ distance: number; angle: number } | null>(null);
  const active = useRef(false);

  const measure = () => {
    const [a, b] = [...pointers.current.values()];
    if (!a || !b) return null;
    return {
      distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
    };
  };
  const onPointerDownCapture = (event: ReactPointerEvent) => {
    if (event.pointerType !== 'touch') return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size !== 2) return;
    event.stopPropagation();
    start.current = measure();
    active.current = true;
    onStart();
  };
  const onPointerMoveCapture = (event: ReactPointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = measure();
    if (!start.current || !now) return;
    const turn = ((now.angle - start.current.angle + 540) % 360) - 180;
    onChange({ factor: now.distance / start.current.distance, turn });
  };
  const release = (event: ReactPointerEvent) => {
    pointers.current.delete(event.pointerId);
    if (start.current) {
      start.current = null;
      onEnd();
    }
    if (pointers.current.size === 0) active.current = false;
  };
  return {
    active,
    handlers: {
      onPointerDownCapture,
      onPointerMoveCapture,
      onPointerUpCapture: release,
      onPointerCancelCapture: release,
    },
  };
}
