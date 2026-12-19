import { Popover } from 'radix-ui';
import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import { followPointer } from '@/hooks/usePointerDrag';
import { useProjectStore } from '@/store/useProjectStore';
import { clamp } from '@/utils/time';
import { Slider } from './Slider';

interface Hsv {
  h: number;
  s: number;
  v: number;
}

const SWATCHES = [
  '#ffffff', '#a1a1aa', '#000000', '#ff4d6a', '#ff7a00', '#ffc400',
  '#ffe600', '#22c55e', '#00e5c3', '#00d2ff', '#3b82f6', '#a855f7',
];

function toHsv(hex: string): Hsv {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  let h = 0;
  if (range > 0) {
    if (max === r) h = ((g - b) / range + 6) % 6;
    else if (max === g) h = (b - r) / range + 2;
    else h = (r - g) / range + 4;
  }
  return { h: h * 60, s: max === 0 ? 0 : range / max, v: max };
}

function toHex({ h, s, v }: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    const value = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

interface ColorPickerProps {
  label: string;
  value: string;
  onChange: (color: string) => void;
}

/** Own picker, because the native colour input does not open in an Android WebView. */
export function ColorPicker({ label, value, onChange }: ColorPickerProps) {
  // Kept apart from `value`: grey and black would otherwise forget the chosen hue.
  const [hsv, setHsv] = useState<Hsv>(() => toHsv(value));
  const [text, setText] = useState(value);
  const { beginTransaction, commitTransaction } = useProjectStore.getState();

  const apply = (next: Hsv) => {
    setHsv(next);
    const hex = toHex(next);
    setText(hex);
    onChange(hex);
  };
  const reset = (hex: string) => {
    setHsv(toHsv(hex));
    setText(hex);
  };

  const onAreaDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const pick = (point: { clientX: number; clientY: number }) =>
      apply({
        h: hsv.h,
        s: clamp((point.clientX - rect.left) / rect.width, 0, 1),
        v: 1 - clamp((point.clientY - rect.top) / rect.height, 0, 1),
      });
    beginTransaction(label);
    pick(event);
    followPointer(event, { onMove: pick, onEnd: commitTransaction });
  };

  return (
    <Popover.Root onOpenChange={(open) => open && reset(value)}>
      <Popover.Trigger
        aria-label={label}
        className="h-8 w-14 rounded border border-line outline-none focus-visible:ring-2 focus-visible:ring-accent"
        style={{ background: value }}
      />
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          collisionPadding={8}
          className="z-[70] flex w-64 flex-col gap-3 rounded-lg border border-line bg-panel p-3 shadow-2xl outline-none"
        >
          <div
            className="relative h-36 cursor-crosshair touch-none rounded-md"
            style={{
              background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`,
            }}
            onPointerDown={onAreaDown}
          >
            <span
              className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
              style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: toHex(hsv) }}
            />
          </div>
          <div
            className="rounded-full px-1"
            style={{ background: 'linear-gradient(to right, red, yellow, lime, aqua, blue, magenta, red)' }}
          >
            <Slider
              label={`${label}: barwa`}
              value={hsv.h}
              min={0}
              max={359}
              step={1}
              onStart={() => beginTransaction(label)}
              onEnd={commitTransaction}
              onChange={(h) => apply({ ...hsv, h })}
            />
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {SWATCHES.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={color}
                className="h-7 rounded border border-line outline-none focus-visible:ring-2 focus-visible:ring-accent"
                style={{ background: color }}
                onClick={() => {
                  reset(color);
                  onChange(color);
                }}
              />
            ))}
          </div>
          <input
            aria-label={`${label}: kod koloru`}
            className="field tabular-nums"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              if (/^#[0-9a-f]{6}$/i.test(event.target.value)) {
                setHsv(toHsv(event.target.value));
                onChange(event.target.value.toLowerCase());
              }
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
