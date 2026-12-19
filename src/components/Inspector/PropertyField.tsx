import { ChevronLeft, ChevronRight, Diamond } from 'lucide-react';
import { valueAt } from '@/engine/scene';
import { keyframeAt, keyframeTimes, setClipValues, toggleKeyframe } from '@/store/clipProperties';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import type { Clip, KeyframeableProperty } from '@/types/editor';
import { NumberField, type NumberFieldProps } from '../ui/Field';

/** Playhead inside the clip; re-renders only while the clip is animated. */
export function useLocalTime(clip: Clip): number {
  return useEditorUIStore((state) =>
    Math.min(clip.duration, Math.max(0, state.playhead - clip.startTime)),
  );
}

export function KeyframeControls({ clip, properties, label }: { clip: Clip; properties: readonly KeyframeableProperty[]; label: string }) {
  const time = useLocalTime(clip);
  const { setPlayhead } = useEditorUIStore.getState();
  const times = keyframeTimes(clip, properties);
  const previous = times.findLast((value) => value < time - 0.005);
  const next = times.find((value) => value > time + 0.005);
  const active = properties.some((property) => keyframeAt(clip.keyframes[property], time));
  const go = (target: number | undefined) =>
    target !== undefined && setPlayhead(clip.startTime + target);
  return (
    <span className="flex items-center">
      {times.length > 0 && (
        <button
          type="button"
          className="p-1 text-zinc-400 disabled:opacity-25"
          aria-label={`Poprzednia klatka kluczowa: ${label}`}
          disabled={previous === undefined}
          onClick={() => go(previous)}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
      )}
      <button
        type="button"
        className="rounded p-1.5 outline-none focus-visible:ring-2 focus-visible:ring-accent"
        aria-label={`Klatka kluczowa: ${label}`}
        aria-pressed={active}
        onClick={() => toggleKeyframe(clip.id, properties)}
      >
        <Diamond
          className={`h-3.5 w-3.5 ${active ? 'fill-accent text-accent' : times.length > 0 ? 'text-accent' : 'text-zinc-500'}`}
        />
      </button>
      {times.length > 0 && (
        <button
          type="button"
          className="p-1 text-zinc-400 disabled:opacity-25"
          aria-label={`Następna klatka kluczowa: ${label}`}
          disabled={next === undefined}
          onClick={() => go(next)}
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      )}
    </span>
  );
}

type PropertyFieldProps = Omit<NumberFieldProps, 'value' | 'onChange' | 'action'> & {
  clip: Clip;
  property: KeyframeableProperty;
};

export function PropertyField({ clip, property, ...field }: PropertyFieldProps) {
  const time = useLocalTime(clip);
  return (
    <NumberField
      {...field}
      value={valueAt(clip, property, time)}
      onChange={(value) => setClipValues(clip.id, { [property]: value })}
      action={<KeyframeControls clip={clip} properties={[property]} label={field.label} />}
    />
  );
}
