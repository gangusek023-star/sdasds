import { useState, type ReactNode } from 'react';
import { useProjectStore } from '@/store/useProjectStore';
import { clamp } from '@/utils/time';
import { ColorPicker } from './ColorPicker';
import { Slider } from './Slider';

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-3 last:border-0">
      <div className="mb-1 flex min-h-7 items-center justify-between">
        <h3 className="font-medium text-zinc-100">{title}</h3>
        {action}
      </div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

export interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Shown number = value × scale, e.g. 100 for percentages. */
  scale?: number;
  unit?: string;
  action?: ReactNode;
  onChange: (value: number) => void;
}

/** Slider with an editable number. A whole slider gesture is one undo step. */
export function NumberField({
  label,
  value,
  min,
  max,
  step = 0.01,
  scale = 1,
  unit = '',
  action,
  onChange,
}: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const digits = Math.max(0, Math.ceil(-Math.log10(step * scale) - 1e-9));
  const commit = () => {
    const parsed = Number((draft ?? '').replace(',', '.'));
    if (draft !== null && draft.trim() !== '' && Number.isFinite(parsed)) {
      onChange(clamp(parsed / scale, min, max));
    }
    setDraft(null);
  };
  const { beginTransaction, commitTransaction } = useProjectStore.getState();
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-zinc-400">{label}</span>
        <span className="flex items-center gap-1">
          <input
            aria-label={`${label}, wartość`}
            inputMode="decimal"
            className="w-14 rounded border border-transparent bg-transparent px-1 text-right tabular-nums outline-none hover:border-line focus-visible:border-accent"
            value={draft ?? (value * scale).toFixed(digits)}
            onFocus={(event) => {
              setDraft((value * scale).toFixed(digits));
              event.target.select();
            }}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
          {unit && <span className="w-4 text-xs text-zinc-500">{unit}</span>}
          {action}
        </span>
      </div>
      <Slider
        label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        onStart={() => beginTransaction(label)}
        onEnd={commitTransaction}
        onChange={onChange}
      />
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-8 cursor-pointer items-center justify-between gap-3">
      <span className="text-zinc-400">{label}</span>
      <input
        type="checkbox"
        className="h-5 w-5 accent-[#00D2FF]"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <span className="text-zinc-400">{label}</span>
      <ColorPicker label={label} value={value} onChange={onChange} />
    </div>
  );
}

export function Choice<Value extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
}) {
  return (
    <label className="flex min-h-8 items-center justify-between gap-3">
      <span className="shrink-0 text-zinc-400">{label}</span>
      <select
        className="field !w-40"
        value={value}
        onChange={(event) => {
          const option = options.find((candidate) => String(candidate.value) === event.target.value);
          if (option) onChange(option.value);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
