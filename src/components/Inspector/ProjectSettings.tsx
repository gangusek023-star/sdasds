import { useProjectStore } from '@/store/useProjectStore';
import { ColorField } from '../ui/Field';
import { formatDuration } from '@/utils/time';

export const ASPECT_RATIOS = [
  { label: '16:9', width: 1920, height: 1080 },
  { label: '9:16', width: 1080, height: 1920 },
  { label: '1:1', width: 1080, height: 1080 },
  { label: '4:5', width: 1080, height: 1350 },
  { label: '21:9', width: 2520, height: 1080 },
] as const;

const FRAME_RATES = [24, 25, 30, 50, 60] as const;

const MIN_SIDE = 64;
const MAX_SIDE = 4096;

export function ProjectSettings() {
  const width = useProjectStore((state) => state.project.width);
  const height = useProjectStore((state) => state.project.height);
  const fps = useProjectStore((state) => state.project.fps);
  const backgroundColor = useProjectStore((state) => state.project.backgroundColor);
  const duration = useProjectStore((state) => state.project.duration);
  const createdAt = useProjectStore((state) => state.project.createdAt);
  const updateProject = useProjectStore((state) => state.updateProject);

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-5">
      <h2 className="text-base font-semibold text-white">Ustawienia projektu</h2>

      <fieldset>
        <legend className="mb-2 text-zinc-400">
          Proporcje ({width} × {height})
        </legend>
        <div className="grid grid-cols-5 gap-1.5">
          {ASPECT_RATIOS.map((ratio) => {
            const active = ratio.width === width && ratio.height === height;
            return (
              <button
                key={ratio.label}
                type="button"
                aria-pressed={active}
                className={`rounded-md border py-1.5 outline-none focus-visible:border-accent ${
                  active ? 'border-accent text-accent' : 'border-line bg-card hover:border-zinc-500'
                }`}
                onClick={() => updateProject({ width: ratio.width, height: ratio.height })}
              >
                {ratio.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        {(['width', 'height'] as const).map((side) => (
          <label key={side} className="block">
            <span className="mb-2 block text-zinc-400">{side === 'width' ? 'Szerokość' : 'Wysokość'}</span>
            <input
              key={side === 'width' ? width : height}
              className="field"
              inputMode="numeric"
              defaultValue={side === 'width' ? width : height}
              onBlur={(event) => {
                const value = Math.round(Number(event.target.value));
                if (value >= MIN_SIDE && value <= MAX_SIDE) updateProject({ [side]: value });
                else event.target.value = String(side === 'width' ? width : height);
              }}
              onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
            />
          </label>
        ))}
      </div>

      <label className="block">
        <span className="mb-2 block text-zinc-400">Klatki na sekundę</span>
        <select
          className="field"
          value={fps}
          onChange={(event) => updateProject({ fps: Number(event.target.value) })}
        >
          {FRAME_RATES.map((rate) => (
            <option key={rate} value={rate}>
              {rate}
            </option>
          ))}
        </select>
      </label>

      <ColorField
        label="Tło"
        value={backgroundColor}
        onChange={(color) => updateProject({ backgroundColor: color }, { groupKey: 'background' })}
      />

      <dl className="grid grid-cols-2 gap-y-1.5 border-t border-line pt-4 text-zinc-400">
        <dt>Długość</dt>
        <dd className="text-right text-zinc-200">{formatDuration(duration)}</dd>
        <dt>Utworzono</dt>
        <dd className="text-right text-zinc-200">{new Date(createdAt).toLocaleDateString('pl-PL')}</dd>
      </dl>
    </div>
  );
}
