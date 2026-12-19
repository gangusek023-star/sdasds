import { useEffect, useState } from 'react';
import { getPreviews, type PreviewKey } from '@/engine/presetPreviews';
import { FILTER_PRESETS, isVisualClip } from '@/engine/scene';
import { useSelectedClip } from '@/hooks/useSelection';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { EffectType, FilterPreset, TransitionType } from '@/types/editor';
import { clipEnd, TIME_EPSILON } from '@/utils/clips';
import {
  createAdjustmentClip,
  createEffect,
  createEffectClip,
  createId,
  createShapeClip,
} from '@/utils/factories';
import { EFFECT_LABELS, EMOJI, SHAPE_PRESETS, TRANSITION_LABELS, type ShapePreset } from './catalog';

const grid = 'grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2';

function usePreviews(): Map<PreviewKey, string> | null {
  const [previews, setPreviews] = useState<Map<PreviewKey, string> | null>(null);
  useEffect(() => {
    // Drawn after the panel is on screen, so opening the tab stays instant.
    const timer = setTimeout(() => setPreviews(getPreviews()), 30);
    return () => clearTimeout(timer);
  }, []);
  return previews;
}

function PreviewTile({ label, image, pressed, onClick }: { label: string; image: string | undefined; pressed?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="tile !p-0 !pb-1.5" aria-pressed={pressed} onClick={onClick}>
      <span className="block aspect-video w-full bg-line">
        {image && <img src={image} alt="" draggable={false} className="h-full w-full object-cover" />}
      </span>
      {label}
    </button>
  );
}

function addShape(preset: Omit<ShapePreset, 'label'> & { label: string }): void {
  const ui = useEditorUIStore.getState();
  const clip = createShapeClip(
    preset.label,
    {
      source: preset.source,
      width: preset.width,
      height: preset.height,
      fill: preset.fill,
      stroke: '#000000',
      strokeWidth: 0,
    },
    ui.playhead,
  );
  const id = useProjectStore.getState().addClip(clip);
  if (id) ui.selectClips([id]);
}

export function StickersTab() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="mb-2 font-medium">Kształty</h3>
        <div className={grid}>
          {SHAPE_PRESETS.map((preset) => (
            <button key={preset.label} type="button" className="tile min-h-16" onClick={() => addShape(preset)}>
              <ShapeIcon preset={preset} />
              {preset.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <h3 className="mb-2 font-medium">Emoji</h3>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1">
          {EMOJI.map((character) => (
            <button
              key={character}
              type="button"
              className="tile aspect-square !p-0 text-2xl"
              aria-label={`Emoji ${character}`}
              onClick={() =>
                addShape({
                  label: character,
                  source: { kind: 'emoji', character },
                  width: 320,
                  height: 320,
                  fill: '#FFFFFF',
                })
              }
            >
              {character}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ShapeIcon({ preset }: { preset: ShapePreset }) {
  const { source, fill } = preset;
  return (
    <svg viewBox="-2 -2 104 104" className="h-7 w-7" aria-hidden>
      {source.kind === 'rectangle' && <rect y={20} width={100} height={60} rx={source.borderRadius / 4} fill={fill} />}
      {source.kind === 'circle' && <circle cx={50} cy={50} r={46} fill={fill} />}
      {source.kind === 'arrow' && <path d="M0 36H58V16L100 50L58 84V64H0Z" fill={fill} />}
      {source.kind === 'frame' && <rect x={4} y={18} width={92} height={64} fill="none" stroke={fill} strokeWidth={8} />}
      {source.kind === 'path' && <path d={source.path} fill={fill} />}
    </svg>
  );
}

export function EffectsTab() {
  const previews = usePreviews();
  const clip = useSelectedClip();
  const target = clip && isVisualClip(clip) ? clip : null;
  const apply = (type: EffectType) => {
    const store = useProjectStore.getState();
    const ui = useEditorUIStore.getState();
    if (target) {
      store.updateClip(target.id, (draft) => {
        if ('effects' in draft) draft.effects.push(createEffect(type));
      });
      ui.setInspectorTab('effects');
      return;
    }
    const id = store.addClip(createEffectClip(EFFECT_LABELS[type], type, ui.playhead));
    if (id) ui.selectClips([id]);
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-zinc-500">
        {target ? 'Efekt trafi na zaznaczony klip.' : 'Efekt trafi na osobną ścieżkę i obejmie cały obraz.'}
      </p>
      <div className={grid}>
        {(Object.entries(EFFECT_LABELS) as [EffectType, string][]).map(([type, label]) => (
          <PreviewTile key={type} label={label} image={previews?.get(`effect:${type}`)} onClick={() => apply(type)} />
        ))}
      </div>
    </div>
  );
}

export function FiltersTab() {
  const previews = usePreviews();
  const clip = useSelectedClip();
  const target = clip && 'filter' in clip ? clip : null;
  const apply = (preset: FilterPreset | null) => {
    const store = useProjectStore.getState();
    const ui = useEditorUIStore.getState();
    ui.setInspectorTab('color');
    if (target) {
      store.updateClip(target.id, (draft) => {
        if ('filter' in draft) draft.filter = preset && { preset, intensity: 0.8 };
      });
      return;
    }
    const layer = createAdjustmentClip(ui.playhead);
    if (preset) {
      layer.filter = { preset, intensity: 0.8 };
      layer.name = FILTER_PRESETS[preset].label;
    }
    const id = store.addClip(layer);
    if (id) ui.selectClips([id]);
  };
  return (
    <div className="flex flex-col gap-3">
      <button type="button" className="button" onClick={() => apply(null)}>
        {target ? 'Usuń filtr z klipu' : 'Dodaj pustą warstwę korekcji'}
      </button>
      <p className="text-xs text-zinc-500">
        {target ? 'Filtr trafi na zaznaczony klip.' : 'Filtr utworzy warstwę korekcji nad całym obrazem.'}
      </p>
      <div className={grid}>
        {(Object.keys(FILTER_PRESETS) as FilterPreset[]).map((preset) => (
          <PreviewTile
            key={preset}
            label={FILTER_PRESETS[preset].label}
            image={previews?.get(`filter:${preset}`)}
            pressed={target?.filter?.preset === preset}
            onClick={() => apply(preset)}
          />
        ))}
      </div>
    </div>
  );
}

/** The cut to decorate: at the selected clip, otherwise the one nearest to the playhead. */
function findCut(selectedId: string | undefined): string | null {
  const { tracks } = useProjectStore.getState().project;
  const { playhead } = useEditorUIStore.getState();
  const cuts = tracks
    .filter((track) => !track.locked)
    .flatMap((track) =>
      track.clips.flatMap((clip, index) => {
        const previous = track.clips[index - 1];
        const touches =
          previous && isVisualClip(clip) && Math.abs(clipEnd(previous) - clip.startTime) < TIME_EPSILON;
        return touches ? [{ id: clip.id, previousId: previous.id, time: clip.startTime }] : [];
      }),
    );
  const own =
    cuts.find((cut) => cut.id === selectedId) ?? cuts.find((cut) => cut.previousId === selectedId);
  const nearest = cuts.sort((a, b) => Math.abs(a.time - playhead) - Math.abs(b.time - playhead))[0];
  return (own ?? nearest)?.id ?? null;
}

export function TransitionsTab() {
  const previews = usePreviews();
  const clip = useSelectedClip();
  const apply = (type: TransitionType | null) => {
    const ui = useEditorUIStore.getState();
    const id = findCut(clip?.id);
    if (!id) {
      ui.notify('Przejście potrzebuje dwóch klipów, które się stykają. Podziel klip lub dosuń do niego następny.');
      return;
    }
    useProjectStore.getState().setTransition(id, type && { id: createId(), type, duration: 0.8 });
    ui.selectClips([id]);
    ui.setInspectorTab('basic');
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-zinc-500">Przejście trafi na cięcie przy zaznaczonym klipie lub najbliższe znacznikowi.</p>
      <button type="button" className="button" onClick={() => apply(null)}>
        Brak przejścia
      </button>
      <div className={grid}>
        {(Object.entries(TRANSITION_LABELS) as [TransitionType, string][]).map(([type, label]) => (
          <PreviewTile
            key={type}
            label={label}
            image={previews?.get(`transition:${type}`)}
            pressed={clip !== null && 'transitionIn' in clip && clip.transitionIn?.type === type}
            onClick={() => apply(type)}
          />
        ))}
      </div>
    </div>
  );
}
