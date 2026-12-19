import { FlipHorizontal2, FlipVertical2, Pipette, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { analyzeShake } from '@/engine/importMedia';
import { FILTER_PRESETS, valueAt } from '@/engine/scene';
import { keyframeAt, setClipValues, setKeyframeEasing } from '@/store/clipProperties';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type {
  AdjustmentClip,
  BlendMode,
  ClipBackground,
  ColorProperty,
  Easing,
  ImageClip,
  InOutAnimationType,
  KeyframeableProperty,
  LoopAnimationType,
  MaskShape,
  VideoClip,
  VisualClip,
} from '@/types/editor';
import { createColorAdjustments, createTransform } from '@/utils/factories';
import { ColorPicker } from '../ui/ColorPicker';
import { Choice, ColorField, NumberField, Section, Toggle } from '../ui/Field';
import { KeyframeControls, PropertyField, useLocalTime } from './PropertyField';
import { updateClip } from './update';

const BLEND_MODES: readonly { value: BlendMode; label: string }[] = [
  { value: 'normal', label: 'Normalny' },
  { value: 'multiply', label: 'Mnożenie' },
  { value: 'screen', label: 'Ekran' },
  { value: 'overlay', label: 'Nakładka' },
  { value: 'darken', label: 'Ciemniejszy' },
  { value: 'lighten', label: 'Jaśniejszy' },
];

const EASINGS: readonly { value: Easing; label: string }[] = [
  { value: 'linear', label: 'Liniowo' },
  { value: 'easeIn', label: 'Łagodny start' },
  { value: 'easeOut', label: 'Łagodny koniec' },
  { value: 'easeInOut', label: 'Łagodnie' },
  { value: 'bezier', label: 'Własna krzywa' },
];

const TRANSFORM_PROPERTIES = ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity'] as const;

function EasingSection({ clip }: { clip: VisualClip }) {
  const time = useLocalTime(clip);
  const properties = Object.keys(clip.keyframes) as KeyframeableProperty[];
  const current = properties
    .map((property) => keyframeAt(clip.keyframes[property], time))
    .find((frame) => frame !== undefined);
  if (!current) return null;
  const controls = current.bezierControls ?? [0.42, 0, 0.58, 1];
  return (
    <Section title="Przejście do następnej klatki kluczowej">
      <Choice
        label="Krzywa"
        value={current.easing}
        options={EASINGS}
        onChange={(easing) =>
          setKeyframeEasing(clip.id, properties, time, easing, easing === 'bezier' ? controls : undefined)
        }
      />
      {current.easing === 'bezier' &&
        (['X1', 'Y1', 'X2', 'Y2'] as const).map((label, index) => (
          <NumberField
            key={label}
            label={label}
            value={controls[index]!}
            min={index % 2 === 0 ? 0 : -1}
            max={index % 2 === 0 ? 1 : 2}
            onChange={(value) => {
              const next: [number, number, number, number] = [...controls];
              next[index] = value;
              setKeyframeEasing(clip.id, properties, time, 'bezier', next);
            }}
          />
        ))}
    </Section>
  );
}

function StabilizationField({ clip }: { clip: VideoClip }) {
  const [progress, setProgress] = useState<number | null>(null);
  const run = async () => {
    setProgress(0);
    try {
      const result = await analyzeShake(clip, setProgress);
      updateClip(clip, 'stabilization', (draft) => {
        draft.stabilization = result;
      });
    } catch (error) {
      useEditorUIStore
        .getState()
        .notify(error instanceof Error ? error.message : 'Stabilizacja nie powiodła się.');
    } finally {
      setProgress(null);
    }
  };
  if (progress !== null) {
    return <p className="text-zinc-400">Analizuję ruch kamery… {Math.round(progress * 100)}%</p>;
  }
  return (
    <button
      type="button"
      className="button"
      aria-pressed={clip.stabilization !== null}
      onClick={() => {
        if (clip.stabilization) {
          updateClip(clip, 'stabilization', (draft) => {
            draft.stabilization = null;
          });
        } else void run();
      }}
    >
      {clip.stabilization ? 'Stabilizacja włączona' : 'Stabilizuj obraz'}
    </button>
  );
}

function BackgroundSection({ clip }: { clip: VideoClip | ImageClip }) {
  const { background } = clip;
  const set = (next: ClipBackground) =>
    updateClip(clip, 'background', (draft) => {
      draft.background = next;
    });
  return (
    <Section title="Tło kadru">
      <Choice
        label="Rodzaj"
        value={background.type}
        options={[
          { value: 'none', label: 'Brak' },
          { value: 'color', label: 'Kolor' },
          { value: 'blur', label: 'Rozmyty obraz' },
          { value: 'gradient', label: 'Gradient' },
        ]}
        onChange={(type) => {
          if (type === 'none') set({ type });
          if (type === 'color') set({ type, color: '#FFFFFF' });
          if (type === 'blur') set({ type, amount: 0.5 });
          if (type === 'gradient') set({ type, from: '#00D2FF', to: '#FF4D6A', angle: 45 });
        }}
      />
      {background.type === 'color' && (
        <ColorField label="Kolor" value={background.color} onChange={(color) => set({ ...background, color })} />
      )}
      {background.type === 'blur' && (
        <NumberField label="Rozmycie" unit="%" scale={100} min={0} max={1} value={background.amount} onChange={(amount) => set({ ...background, amount })} />
      )}
      {background.type === 'gradient' && (
        <>
          <ColorField label="Od" value={background.from} onChange={(from) => set({ ...background, from })} />
          <ColorField label="Do" value={background.to} onChange={(to) => set({ ...background, to })} />
          <NumberField label="Kąt" unit="°" step={1} min={0} max={360} value={background.angle} onChange={(angle) => set({ ...background, angle })} />
        </>
      )}
    </Section>
  );
}

export function TransformSections({ clip }: { clip: VisualClip }) {
  const width = useProjectStore((state) => state.project.width);
  const height = useProjectStore((state) => state.project.height);
  const [uniform, setUniform] = useState(
    Math.abs(clip.transform.scaleX - clip.transform.scaleY) < 1e-3,
  );
  const { transform } = clip;
  return (
    <>
      <Section
        title="Przekształcenie"
        action={
          <span className="flex items-center">
            <KeyframeControls clip={clip} properties={TRANSFORM_PROPERTIES} label="całe przekształcenie" />
            <button
              type="button"
              className="icon-button !h-7 !w-7"
              aria-label="Resetuj przekształcenie"
              onClick={() =>
                updateClip(clip, 'transform', (draft) => {
                  draft.transform = createTransform();
                  for (const property of TRANSFORM_PROPERTIES) delete draft.keyframes[property];
                })
              }
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </span>
        }
      >
        {uniform ? (
          <UniformScale clip={clip} />
        ) : (
          <>
            <PropertyField clip={clip} property="scaleX" label="Szerokość" unit="%" scale={100} min={0.02} max={5} />
            <PropertyField clip={clip} property="scaleY" label="Wysokość" unit="%" scale={100} min={0.02} max={5} />
          </>
        )}
        <Toggle label="Zachowaj proporcje" checked={uniform} onChange={setUniform} />
        <PropertyField clip={clip} property="x" label="Pozycja X" unit="px" step={1} min={-width} max={width} />
        <PropertyField clip={clip} property="y" label="Pozycja Y" unit="px" step={1} min={-height} max={height} />
        <PropertyField clip={clip} property="rotation" label="Obrót" unit="°" step={0.5} min={-360} max={360} />
        <PropertyField clip={clip} property="opacity" label="Krycie" unit="%" scale={100} min={0} max={1} />
        <div className="flex gap-2">
          {(['flipX', 'flipY'] as const).map((axis) => (
            <button
              key={axis}
              type="button"
              className="button flex-1"
              aria-pressed={transform[axis]}
              onClick={() =>
                updateClip(clip, axis, (draft) => {
                  draft.transform[axis] = !draft.transform[axis];
                })
              }
            >
              {axis === 'flipX' ? <FlipVertical2 className="h-4 w-4" /> : <FlipHorizontal2 className="h-4 w-4" />}
              {axis === 'flipX' ? 'W poziomie' : 'W pionie'}
            </button>
          ))}
        </div>
        <Choice
          label="Mieszanie"
          value={transform.blendMode}
          options={BLEND_MODES}
          onChange={(blendMode) =>
            updateClip(clip, 'blendMode', (draft) => {
              draft.transform.blendMode = blendMode;
            })
          }
        />
      </Section>
      <EasingSection clip={clip} />
      {(clip.type === 'video' || clip.type === 'image') && (
        <>
          <Section title="Kadrowanie">
            {(
              [
                ['left', 'Z lewej', 'right'],
                ['right', 'Z prawej', 'left'],
                ['top', 'Z góry', 'bottom'],
                ['bottom', 'Z dołu', 'top'],
              ] as const
            ).map(([side, label, opposite]) => (
              <NumberField
                key={side}
                label={label}
                unit="%"
                scale={100}
                min={0}
                max={0.95}
                value={transform.crop[side]}
                onChange={(value) =>
                  updateClip(clip, `crop:${side}`, (draft) => {
                    draft.transform.crop[side] = Math.min(value, 0.98 - draft.transform.crop[opposite]);
                  })
                }
              />
            ))}
          </Section>
          <BackgroundSection clip={clip} />
        </>
      )}
      {clip.type === 'video' && (
        <Section title="Stabilizacja">
          <StabilizationField clip={clip} />
        </Section>
      )}
    </>
  );
}

function UniformScale({ clip }: { clip: VisualClip }) {
  const time = useLocalTime(clip);
  const scaleX = valueAt(clip, 'scaleX', time);
  const ratio = valueAt(clip, 'scaleY', time) / scaleX;
  return (
    <NumberField
      label="Skala"
      unit="%"
      scale={100}
      min={0.02}
      max={5}
      value={scaleX}
      onChange={(value) => setClipValues(clip.id, { scaleX: value, scaleY: value * ratio })}
      action={<KeyframeControls clip={clip} properties={['scaleX', 'scaleY']} label="Skala" />}
    />
  );
}

const COLOR_FIELDS: readonly { property: ColorProperty; label: string; min: number }[] = [
  { property: 'brightness', label: 'Jasność', min: -1 },
  { property: 'contrast', label: 'Kontrast', min: -1 },
  { property: 'saturation', label: 'Nasycenie', min: -1 },
  { property: 'exposure', label: 'Ekspozycja', min: -1 },
  { property: 'temperature', label: 'Temperatura', min: -1 },
  { property: 'tint', label: 'Odcień', min: -1 },
  { property: 'highlights', label: 'Światła', min: -1 },
  { property: 'shadows', label: 'Cienie', min: -1 },
  { property: 'vibrance', label: 'Jaskrawość', min: -1 },
  { property: 'sharpness', label: 'Ostrość', min: 0 },
  { property: 'vignette', label: 'Winieta', min: 0 },
  { property: 'grain', label: 'Ziarno', min: 0 },
];

export function ColorSections({ clip }: { clip: VisualClip | AdjustmentClip }) {
  const { filter } = clip;
  return (
    <>
      {clip.type === 'adjustment' && (
        <Section title="Warstwa korekcji">
          <PropertyField clip={clip} property="opacity" label="Siła" unit="%" scale={100} min={0} max={1} />
        </Section>
      )}
      {filter && (
        <Section
          title={`Filtr: ${FILTER_PRESETS[filter.preset].label}`}
          action={
            <button
              type="button"
              className="text-xs text-zinc-400 hover:text-white"
              onClick={() =>
                updateClip(clip, 'filter', (draft) => {
                  draft.filter = null;
                })
              }
            >
              Usuń filtr
            </button>
          }
        >
          <NumberField
            label="Intensywność"
            unit="%"
            scale={100}
            min={0}
            max={1}
            value={filter.intensity}
            onChange={(intensity) =>
              updateClip(clip, 'filter', (draft) => {
                if (draft.filter) draft.filter.intensity = intensity;
              })
            }
          />
        </Section>
      )}
      <Section
        title="Kolor"
        action={
          <button
            type="button"
            className="icon-button !h-7 !w-7"
            aria-label="Resetuj kolor"
            onClick={() =>
              updateClip(clip, 'color', (draft) => {
                draft.colorAdjustments = createColorAdjustments();
                for (const { property } of COLOR_FIELDS) delete draft.keyframes[property];
              })
            }
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        }
      >
        {COLOR_FIELDS.map(({ property, label, min }) => (
          <PropertyField key={property} clip={clip} property={property} label={label} scale={100} min={min} max={1} />
        ))}
      </Section>
    </>
  );
}

const MASKS: readonly { value: MaskShape; label: string }[] = [
  { value: 'linear', label: 'Liniowa' },
  { value: 'mirror', label: 'Lustro' },
  { value: 'circle', label: 'Koło' },
  { value: 'rectangle', label: 'Prostokąt' },
  { value: 'heart', label: 'Serce' },
  { value: 'star', label: 'Gwiazda' },
];

export function MaskSection({ clip }: { clip: VisualClip }) {
  const { mask } = clip;
  return (
    <Section title="Maska">
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          className="tile"
          aria-pressed={!mask}
          onClick={() =>
            updateClip(clip, 'mask', (draft) => {
              draft.mask = null;
            })
          }
        >
          Brak
        </button>
        {MASKS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            className="tile"
            aria-pressed={mask?.shape === value}
            onClick={() =>
              updateClip(clip, 'mask', (draft) => {
                draft.mask = draft.mask
                  ? { ...draft.mask, shape: value }
                  : { shape: value, x: 0, y: 0, width: 0.6, height: 0.6, rotation: 0, inverted: false, feather: 0.05 };
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      {mask && (
        <>
          <PropertyField clip={clip} property="maskX" label="Maska: pozycja X" unit="%" scale={100} min={-1} max={1} />
          <PropertyField clip={clip} property="maskY" label="Maska: pozycja Y" unit="%" scale={100} min={-1} max={1} />
          {mask.shape !== 'linear' && mask.shape !== 'mirror' && (
            <PropertyField clip={clip} property="maskWidth" label="Maska: szerokość" unit="%" scale={100} min={0.01} max={2} />
          )}
          {mask.shape !== 'linear' && (
            <PropertyField clip={clip} property="maskHeight" label="Maska: wysokość" unit="%" scale={100} min={0.01} max={2} />
          )}
          <PropertyField clip={clip} property="maskRotation" label="Maska: obrót" unit="°" step={1} min={-180} max={180} />
          <PropertyField clip={clip} property="maskFeather" label="Miękka krawędź" unit="%" scale={100} min={0} max={1} />
          <Toggle
            label="Odwróć maskę"
            checked={mask.inverted}
            onChange={(inverted) =>
              updateClip(clip, 'mask', (draft) => {
                if (draft.mask) draft.mask.inverted = inverted;
              })
            }
          />
        </>
      )}
    </Section>
  );
}

export function CutoutSection({ clip }: { clip: VideoClip | ImageClip }) {
  const picking = useEditorUIStore((state) => state.colorPickClipId === clip.id);
  const { setColorPickClip } = useEditorUIStore.getState();
  const { chromaKey } = clip;
  return (
    <Section title="Kluczowanie koloru">
      <Toggle
        label="Wytnij tło jednego koloru"
        checked={chromaKey !== null}
        onChange={(enabled) => {
          updateClip(clip, 'chromaKey', (draft) => {
            draft.chromaKey = enabled
              ? { color: '#00ff00', strength: 0.4, edgeFeather: 0.15, spillSuppression: 0.5 }
              : null;
          });
          setColorPickClip(enabled ? clip.id : null);
        }}
      />
      {chromaKey && (
        <>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="button flex-1"
              aria-pressed={picking}
              onClick={() => setColorPickClip(picking ? null : clip.id)}
            >
              <Pipette className="h-4 w-4" />
              {picking ? 'Wskaż kolor w podglądzie' : 'Pobierz kolor z obrazu'}
            </button>
            <ColorPicker
              label="Kolor do wycięcia"
              value={chromaKey.color}
              onChange={(color) =>
                updateClip(clip, 'chromaColor', (draft) => {
                  if (draft.chromaKey) draft.chromaKey.color = color;
                })
              }
            />
          </div>
          {(
            [
              ['strength', 'Siła'],
              ['edgeFeather', 'Miękkość krawędzi'],
              ['spillSuppression', 'Usuwanie poświaty'],
            ] as const
          ).map(([key, label]) => (
            <NumberField
              key={key}
              label={label}
              unit="%"
              scale={100}
              min={0}
              max={1}
              value={chromaKey[key]}
              onChange={(value) =>
                updateClip(clip, `chroma:${key}`, (draft) => {
                  if (draft.chromaKey) draft.chromaKey[key] = value;
                })
              }
            />
          ))}
        </>
      )}
    </Section>
  );
}

const IN_OUT: readonly { value: InOutAnimationType; label: string }[] = [
  { value: 'fade', label: 'Przenikanie' },
  { value: 'slideLeft', label: 'W lewo' },
  { value: 'slideRight', label: 'W prawo' },
  { value: 'slideUp', label: 'W górę' },
  { value: 'slideDown', label: 'W dół' },
  { value: 'zoomIn', label: 'Przybliżenie' },
  { value: 'zoomOut', label: 'Oddalenie' },
  { value: 'spin', label: 'Obrót' },
  { value: 'bounce', label: 'Odbicie' },
];

const LOOPS: readonly { value: LoopAnimationType; label: string }[] = [
  { value: 'pulse', label: 'Puls' },
  { value: 'float', label: 'Unoszenie' },
  { value: 'swing', label: 'Kołysanie' },
  { value: 'spin', label: 'Obrót' },
  { value: 'shake', label: 'Drżenie' },
  { value: 'blink', label: 'Miganie' },
];

export function AnimationSections({ clip }: { clip: VisualClip }) {
  const none = { value: 'none' as const, label: 'Brak' };
  const entrances =
    clip.type === 'text' ? [...IN_OUT, { value: 'typewriter' as const, label: 'Maszyna do pisania' }] : IN_OUT;
  const longest = Math.max(0.2, Math.min(5, clip.duration));
  return (
    <>
      {(['in', 'out'] as const).map((side) => {
        const animation = clip.animations[side];
        return (
          <Section key={side} title={side === 'in' ? 'Wejście' : 'Wyjście'}>
            <Choice
              label="Animacja"
              value={animation?.type ?? 'none'}
              options={[none, ...entrances]}
              onChange={(type) =>
                updateClip(clip, `animation:${side}`, (draft) => {
                  draft.animations[side] =
                    type === 'none' ? null : { type, duration: animation?.duration ?? Math.min(0.6, longest) };
                })
              }
            />
            {animation && (
              <NumberField
                label="Czas"
                unit="s"
                step={0.05}
                min={0.1}
                max={longest}
                value={animation.duration}
                onChange={(duration) =>
                  updateClip(clip, `animation:${side}:duration`, (draft) => {
                    const target = draft.animations[side];
                    if (target) target.duration = duration;
                  })
                }
              />
            )}
          </Section>
        );
      })}
      <Section title="Pętla">
        <Choice
          label="Animacja"
          value={clip.animations.loop?.type ?? 'none'}
          options={[none, ...LOOPS]}
          onChange={(type) =>
            updateClip(clip, 'animation:loop', (draft) => {
              draft.animations.loop =
                type === 'none' ? null : { type, duration: clip.animations.loop?.duration ?? 1.5 };
            })
          }
        />
        {clip.animations.loop && (
          <NumberField
            label="Czas cyklu"
            unit="s"
            step={0.05}
            min={0.2}
            max={6}
            value={clip.animations.loop.duration}
            onChange={(duration) =>
              updateClip(clip, 'animation:loop:duration', (draft) => {
                if (draft.animations.loop) draft.animations.loop.duration = duration;
              })
            }
          />
        )}
      </Section>
    </>
  );
}
