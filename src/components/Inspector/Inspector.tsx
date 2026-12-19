import { Trash2 } from 'lucide-react';
import { EFFECT_LABELS, TRANSITION_LABELS } from '@/components/AssetPanel/catalog';
import { useSelectedClip } from '@/hooks/useSelection';
import { useEditorUIStore, type InspectorTab } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { Clip, EffectClip, ShapeClip, VisualClip } from '@/types/editor';
import { isVisualClip } from '@/engine/scene';
import { ColorField, NumberField, Section, Toggle } from '../ui/Field';
import { AudioSections } from './AudioSections';
import { ProjectSettings } from './ProjectSettings';
import { SpeedSection } from './SpeedSection';
import { TextSections } from './TextSections';
import { updateClip } from './update';
import {
  AnimationSections,
  ColorSections,
  CutoutSection,
  MaskSection,
  TransformSections,
} from './VisualSections';

const TAB_LABELS: Record<InspectorTab, string> = {
  content: 'Treść',
  basic: 'Podstawowe',
  speed: 'Prędkość',
  color: 'Kolor',
  mask: 'Maska',
  cutout: 'Wycinanie',
  animation: 'Animacja',
  audio: 'Audio',
  effects: 'Efekty',
};

function tabsFor(clip: Clip): readonly [InspectorTab, ...InspectorTab[]] {
  switch (clip.type) {
    case 'video':
      return ['basic', 'speed', 'audio', 'color', 'mask', 'cutout', 'animation', 'effects'];
    case 'image':
      return ['basic', 'color', 'mask', 'cutout', 'animation', 'effects'];
    case 'audio':
      return ['audio', 'speed'];
    case 'text':
      return ['content', 'basic', 'animation', 'mask', 'effects'];
    case 'shape':
      return ['content', 'basic', 'animation', 'color', 'mask', 'effects'];
    case 'effect':
      return ['effects'];
    case 'adjustment':
      return ['color'];
  }
}

function EffectsSection({ clip }: { clip: VisualClip | EffectClip }) {
  return (
    <>
      {clip.effects.length === 0 && (
        <p className="p-4 text-zinc-500">Brak efektów. Dodaj je z zakładki Efekty, gdy ten klip jest zaznaczony.</p>
      )}
      {clip.effects.map((effect) => (
        <Section
          key={effect.id}
          title={EFFECT_LABELS[effect.type]}
          action={
            clip.type !== 'effect' && (
              <button
                type="button"
                className="icon-button !h-7 !w-7"
                aria-label={`Usuń efekt ${EFFECT_LABELS[effect.type]}`}
                onClick={() =>
                  updateClip(clip, 'effects', (draft) => {
                    draft.effects = draft.effects.filter((item) => item.id !== effect.id);
                  })
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )
          }
        >
          <Toggle
            label="Włączony"
            checked={effect.enabled}
            onChange={(enabled) =>
              updateClip(clip, `effect:${effect.id}`, (draft) => {
                const target = draft.effects.find((item) => item.id === effect.id);
                if (target) target.enabled = enabled;
              })
            }
          />
          {(
            [
              ['intensity', 'Intensywność', 0, 1],
              ['speed', 'Tempo', 0.1, 3],
            ] as const
          ).map(([key, label, min, max]) => (
            <NumberField
              key={key}
              label={label}
              unit="%"
              scale={100}
              min={min}
              max={max}
              value={effect[key]}
              onChange={(value) =>
                updateClip(clip, `effect:${effect.id}:${key}`, (draft) => {
                  const target = draft.effects.find((item) => item.id === effect.id);
                  if (target) target[key] = value;
                })
              }
            />
          ))}
        </Section>
      ))}
    </>
  );
}

function ShapeSection({ clip }: { clip: ShapeClip }) {
  const { shape } = clip;
  const set = (patch: Partial<ShapeClip['shape']>) =>
    updateClip(clip, `shape:${Object.keys(patch).join()}`, (draft) => {
      Object.assign(draft.shape, patch);
    });
  const isEmoji = shape.source.kind === 'emoji';
  return (
    <Section title="Kształt">
      <NumberField label="Szerokość" unit="px" step={1} min={10} max={3000} value={shape.width} onChange={(width) => set({ width })} />
      <NumberField label="Wysokość" unit="px" step={1} min={10} max={3000} value={shape.height} onChange={(height) => set({ height })} />
      {!isEmoji && (
        <>
          <ColorField label="Wypełnienie" value={shape.fill} onChange={(fill) => set({ fill })} />
          <ColorField label="Obrys" value={shape.stroke} onChange={(stroke) => set({ stroke })} />
          <NumberField label="Grubość obrysu" unit="px" step={1} min={0} max={80} value={shape.strokeWidth} onChange={(strokeWidth) => set({ strokeWidth })} />
        </>
      )}
      {shape.source.kind === 'rectangle' && (
        <NumberField
          label="Zaokrąglenie"
          unit="px"
          step={1}
          min={0}
          max={Math.min(shape.width, shape.height) / 2}
          value={shape.source.borderRadius}
          onChange={(borderRadius) => set({ source: { kind: 'rectangle', borderRadius } })}
        />
      )}
      {shape.source.kind === 'frame' && (
        <NumberField label="Grubość ramki" unit="px" step={1} min={1} max={400} value={shape.source.thickness} onChange={(thickness) => set({ source: { kind: 'frame', thickness } })} />
      )}
    </Section>
  );
}

function TransitionSection({ clip }: { clip: VisualClip }) {
  const { transitionIn } = clip;
  if (!transitionIn) return null;
  const { setTransition } = useProjectStore.getState();
  return (
    <Section
      title={`Przejście: ${TRANSITION_LABELS[transitionIn.type]}`}
      action={
        <button type="button" className="text-xs text-zinc-400 hover:text-white" onClick={() => setTransition(clip.id, null)}>
          Usuń
        </button>
      }
    >
      <NumberField
        label="Czas przejścia"
        unit="s"
        step={0.1}
        min={0.1}
        max={4}
        value={transitionIn.duration}
        onChange={(duration) =>
          setTransition(clip.id, { ...transitionIn, duration }, { groupKey: `transition:${clip.id}` })
        }
      />
    </Section>
  );
}

function TabContent({ clip, tab }: { clip: Clip; tab: InspectorTab }) {
  if (tab === 'content' && clip.type === 'text') return <TextSections clip={clip} />;
  if (tab === 'content' && clip.type === 'shape') return <ShapeSection clip={clip} />;
  if (tab === 'speed' && (clip.type === 'video' || clip.type === 'audio')) return <SpeedSection clip={clip} />;
  if (tab === 'audio' && (clip.type === 'video' || clip.type === 'audio')) return <AudioSections clip={clip} />;
  if (tab === 'cutout' && (clip.type === 'video' || clip.type === 'image')) return <CutoutSection clip={clip} />;
  if (tab === 'color' && clip.type === 'adjustment') return <ColorSections clip={clip} />;
  if (tab === 'effects' && clip.type === 'effect') return <EffectsSection clip={clip} />;
  if (!isVisualClip(clip)) return null;
  if (tab === 'color') return <ColorSections clip={clip} />;
  if (tab === 'mask') return <MaskSection clip={clip} />;
  if (tab === 'animation') return <AnimationSections clip={clip} />;
  if (tab === 'effects') return <EffectsSection clip={clip} />;
  return (
    <>
      <TransitionSection clip={clip} />
      <TransformSections clip={clip} />
    </>
  );
}

export function Inspector() {
  const clip = useSelectedClip();
  const count = useEditorUIStore((state) => state.selectedClipIds.length);
  const requested = useEditorUIStore((state) => state.inspectorTab);
  const { setInspectorTab } = useEditorUIStore.getState();

  if (count > 1) {
    return <p className="p-5 text-zinc-400">Zaznaczone klipy: {count}. Wybierz jeden, aby zmienić jego właściwości.</p>;
  }
  if (!clip) return <ProjectSettings />;
  const tabs = tabsFor(clip);
  const active = tabs.includes(requested) ? requested : tabs[0];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="tablist" aria-label="Właściwości klipu" className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b border-line px-2 py-1.5">
        {tabs.map((tab) => (
          <button
            key={tab}
            ref={tab === active ? (element) => element?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) : undefined}
            type="button"
            role="tab"
            aria-selected={tab === active}
            className={`whitespace-nowrap rounded-md px-2.5 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              tab === active ? 'bg-card text-accent' : 'text-zinc-400 hover:text-white'
            }`}
            onClick={() => setInspectorTab(tab)}
          >
            {TAB_LABELS[tab]}
          </button>
        ))}
      </div>
      <div key={clip.id} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" role="tabpanel">
        <TabContent clip={clip} tab={active} />
      </div>
    </div>
  );
}
