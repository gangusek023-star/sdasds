import { Slider as Primitive } from 'radix-ui';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
}

export function Slider({ label, value, min, max, step, onChange, onStart, onEnd }: SliderProps) {
  return (
    <Primitive.Root
      className="relative flex h-7 w-full touch-none items-center"
      value={[Math.min(max, Math.max(min, value))]}
      min={min}
      max={max}
      step={step}
      onPointerDown={onStart}
      onPointerCancel={onEnd}
      onLostPointerCapture={onEnd}
      onValueChange={([next]) => next !== undefined && onChange(next)}
    >
      <Primitive.Track className="relative h-1 grow rounded-full bg-line">
        <Primitive.Range className="absolute h-full rounded-full bg-accent" />
      </Primitive.Track>
      <Primitive.Thumb
        aria-label={label}
        className="block h-4 w-4 rounded-full bg-white shadow outline-none focus-visible:ring-2 focus-visible:ring-accent"
      />
    </Primitive.Root>
  );
}
