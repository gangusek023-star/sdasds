import { AlignCenter, AlignLeft, AlignRight, Bold, CaseUpper, Italic, Underline } from 'lucide-react';
import { useProjectStore } from '@/store/useProjectStore';
import type { TextClip, TextStyle } from '@/types/editor';
import { FONTS } from '@/utils/fonts';
import { Choice, ColorField, NumberField, Section, Toggle } from '../ui/Field';
import { updateClip } from './update';

type Nested = 'stroke' | 'shadow' | 'background';

export function TextSections({ clip }: { clip: TextClip }) {
  const { textStyle: style } = clip;
  const set = (patch: Partial<TextStyle>) =>
    updateClip(clip, `text:${Object.keys(patch).join()}`, (draft) => {
      Object.assign(draft.textStyle, patch);
    });
  const setNested = <Key extends Nested>(key: Key, patch: Partial<TextStyle[Key]>) =>
    updateClip(clip, `text:${key}:${Object.keys(patch).join()}`, (draft) => {
      Object.assign(draft.textStyle[key], patch);
    });
  const applyToTrack = () => {
    const store = useProjectStore.getState();
    const track = store.project.tracks.find((candidate) => candidate.id === clip.trackId);
    store.beginTransaction('Styl napisów');
    for (const other of track?.clips ?? []) {
      store.updateClip(other.id, (draft) => {
        if (draft.type !== 'text') return;
        draft.textStyle = style;
        draft.transform.x = clip.transform.x;
        draft.transform.y = clip.transform.y;
      });
    }
    store.commitTransaction();
  };

  return (
    <>
      <Section title="Treść">
        <textarea
          aria-label="Treść tekstu"
          className="field min-h-20 resize-y"
          value={clip.text}
          onChange={(event) =>
            updateClip(clip, 'content', (draft) => {
              draft.text = event.target.value;
            })
          }
        />
        <button type="button" className="button" onClick={applyToTrack}>
          Użyj tego stylu na całej ścieżce
        </button>
      </Section>
      <Section title="Czcionka">
        <Choice
          label="Krój"
          value={style.fontFamily}
          options={FONTS.map(({ family, label }) => ({ value: family, label }))}
          onChange={(fontFamily) => set({ fontFamily })}
        />
        <NumberField label="Rozmiar" unit="px" step={1} min={8} max={500} value={style.fontSize} onChange={(fontSize) => set({ fontSize })} />
        <NumberField label="Grubość" step={100} min={100} max={900} value={style.fontWeight} onChange={(fontWeight) => set({ fontWeight })} />
        <div className="flex flex-wrap gap-1">
          {(
            [
              ['Pogrubienie', Bold, style.fontWeight >= 700, () => set({ fontWeight: style.fontWeight >= 700 ? 400 : 700 })],
              ['Kursywa', Italic, style.italic, () => set({ italic: !style.italic })],
              ['Podkreślenie', Underline, style.underline, () => set({ underline: !style.underline })],
              ['Wielkie litery', CaseUpper, style.uppercase, () => set({ uppercase: !style.uppercase })],
              ['Do lewej', AlignLeft, style.align === 'left', () => set({ align: 'left' })],
              ['Do środka', AlignCenter, style.align === 'center', () => set({ align: 'center' })],
              ['Do prawej', AlignRight, style.align === 'right', () => set({ align: 'right' })],
            ] as const
          ).map(([label, Icon, active, onClick]) => (
            <button key={label} type="button" className="icon-button" aria-label={label} title={label} aria-pressed={active} onClick={onClick}>
              <Icon className="h-4 w-4" />
            </button>
          ))}
        </div>
        <NumberField label="Odstęp liter" unit="px" step={0.5} min={-20} max={80} value={style.letterSpacing} onChange={(letterSpacing) => set({ letterSpacing })} />
        <NumberField label="Odstęp linii" step={0.05} min={0.6} max={3} value={style.lineHeight} onChange={(lineHeight) => set({ lineHeight })} />
        <ColorField label="Kolor" value={style.color} onChange={(color) => set({ color })} />
      </Section>
      <Section title="Obrys">
        <Toggle label="Włączony" checked={style.stroke.enabled} onChange={(enabled) => setNested('stroke', { enabled })} />
        {style.stroke.enabled && (
          <>
            <ColorField label="Kolor obrysu" value={style.stroke.color} onChange={(color) => setNested('stroke', { color })} />
            <NumberField label="Grubość obrysu" unit="px" step={0.5} min={0} max={40} value={style.stroke.width} onChange={(width) => setNested('stroke', { width })} />
          </>
        )}
      </Section>
      <Section title="Cień">
        <Toggle label="Włączony" checked={style.shadow.enabled} onChange={(enabled) => setNested('shadow', { enabled })} />
        {style.shadow.enabled && (
          <>
            <ColorField label="Kolor cienia" value={style.shadow.color} onChange={(color) => setNested('shadow', { color })} />
            <NumberField label="Rozmycie cienia" unit="px" step={1} min={0} max={80} value={style.shadow.blur} onChange={(blur) => setNested('shadow', { blur })} />
            <NumberField label="Przesunięcie X" unit="px" step={1} min={-80} max={80} value={style.shadow.offsetX} onChange={(offsetX) => setNested('shadow', { offsetX })} />
            <NumberField label="Przesunięcie Y" unit="px" step={1} min={-80} max={80} value={style.shadow.offsetY} onChange={(offsetY) => setNested('shadow', { offsetY })} />
            <NumberField label="Krycie cienia" unit="%" scale={100} min={0} max={1} value={style.shadow.opacity} onChange={(opacity) => setNested('shadow', { opacity })} />
          </>
        )}
      </Section>
      <Section title="Tło tekstu">
        <Toggle label="Włączone" checked={style.background.enabled} onChange={(enabled) => setNested('background', { enabled })} />
        {style.background.enabled && (
          <>
            <ColorField label="Kolor tła" value={style.background.color} onChange={(color) => setNested('background', { color })} />
            <NumberField label="Margines" unit="px" step={1} min={0} max={120} value={style.background.padding} onChange={(padding) => setNested('background', { padding })} />
            <NumberField label="Zaokrąglenie" unit="px" step={1} min={0} max={120} value={style.background.borderRadius} onChange={(borderRadius) => setNested('background', { borderRadius })} />
            <NumberField label="Krycie tła" unit="%" scale={100} min={0} max={1} value={style.background.opacity} onChange={(opacity) => setNested('background', { opacity })} />
          </>
        )}
      </Section>
    </>
  );
}
