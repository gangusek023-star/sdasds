import type { PointerEvent as ReactPointerEvent } from 'react';

interface DragHandlers {
  onMove: (event: PointerEvent) => void;
  onEnd: (cancelled: boolean) => void;
}

/** Follows one pointer until it is released, also outside the element. */
export function followPointer(event: ReactPointerEvent, { onMove, onEnd }: DragHandlers): void {
  const { pointerId } = event;
  const move = (next: PointerEvent) => {
    if (next.pointerId === pointerId) onMove(next);
  };
  const finish = (next: PointerEvent) => {
    if (next.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    onEnd(next.type === 'pointercancel');
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
}
