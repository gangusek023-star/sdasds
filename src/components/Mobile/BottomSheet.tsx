import { Check } from 'lucide-react';
import { useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { followPointer } from '@/hooks/usePointerDrag';
import { clamp } from '@/utils/time';

interface BottomSheetProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

const DEFAULT_HEIGHT = 0.5;
const MAX_HEIGHT = 0.86;
/** Released below this share of the screen, the sheet closes. */
const CLOSE_BELOW = 0.3;

/** Panel over the timeline. Drag the top edge to resize it, or down to close it. */
export function BottomSheet({ title, onClose, children }: BottomSheetProps) {
  const [height, setHeight] = useState(DEFAULT_HEIGHT);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (event: ReactPointerEvent) => {
    const startY = event.clientY;
    let current = height;
    setDragging(true);
    followPointer(event, {
      onMove: (move) => {
        current = clamp(height + (startY - move.clientY) / window.innerHeight, 0.1, MAX_HEIGHT);
        setHeight(current);
      },
      onEnd: () => {
        setDragging(false);
        if (current < CLOSE_BELOW) onClose();
      },
    });
  };

  return (
    <div
      data-testid="sheet"
      className={`sheet absolute inset-x-0 bottom-0 z-40 flex flex-col rounded-t-2xl border-t border-line bg-panel shadow-[0_-12px_32px_rgba(0,0,0,0.55)] landscape:left-1/2 landscape:!h-full landscape:rounded-none ${dragging ? '' : 'transition-[height]'}`}
      style={{ height: `${height * 100}dvh` }}
    >
      <div className="flex shrink-0 touch-none flex-col" onPointerDown={onPointerDown}>
        <span className="mx-auto mt-2 h-1 w-10 rounded-full bg-zinc-600" />
        <div className="flex items-center justify-between pl-4 pr-1.5">
          <h2 className="text-base font-semibold text-white">{title}</h2>
          <button
            type="button"
            className="flex h-11 w-11 items-center justify-center text-accent"
            aria-label="Zamknij panel"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={onClose}
          >
            <Check className="h-6 w-6" />
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
