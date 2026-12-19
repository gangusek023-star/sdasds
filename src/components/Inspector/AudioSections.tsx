import { Unlink } from 'lucide-react';
import { detachAudio } from '@/store/timelineCommands';
import type { Equalizer, TimedClip } from '@/types/editor';
import { NumberField, Section, Toggle } from '../ui/Field';
import { PropertyField } from './PropertyField';
import { updateClip } from './update';

const BANDS: readonly { key: keyof Equalizer; label: string }[] = [
  { key: 'low', label: 'Basy (100 Hz)' },
  { key: 'lowMid', label: 'Niskie środki (350 Hz)' },
  { key: 'mid', label: 'Środek (1,2 kHz)' },
  { key: 'highMid', label: 'Wysokie środki (4 kHz)' },
  { key: 'high', label: 'Wysokie (10 kHz)' },
];

export function AudioSections({ clip }: { clip: TimedClip }) {
  const { noiseReduction } = clip;
  const setNoise = (patch: Partial<typeof noiseReduction>) =>
    updateClip(clip, `noise:${Object.keys(patch).join()}`, (draft) => {
      Object.assign(draft.noiseReduction, patch);
    });
  return (
    <>
      <Section title="Dźwięk">
        <PropertyField clip={clip} property="volume" label="Głośność" unit="%" scale={100} min={0} max={2} />
        <PropertyField clip={clip} property="pan" label="Balans L/P" scale={100} min={-1} max={1} />
        {(
          [
            ['fadeIn', 'Narastanie', 'fadeOut'],
            ['fadeOut', 'Wyciszanie', 'fadeIn'],
          ] as const
        ).map(([key, label, other]) => (
          <NumberField
            key={key}
            label={label}
            unit="s"
            step={0.05}
            min={0}
            max={Math.min(10, clip.duration)}
            value={clip[key]}
            onChange={(value) =>
              updateClip(clip, key, (draft) => {
                draft[key] = Math.min(value, draft.duration - draft[other]);
              })
            }
          />
        ))}
        <Toggle
          label="Wycisz klip"
          checked={clip.muted}
          onChange={(muted) =>
            updateClip(clip, 'muted', (draft) => {
              draft.muted = muted;
            })
          }
        />
        {clip.type === 'video' && !clip.linkedClipId && (
          <button type="button" className="button" onClick={() => detachAudio(clip.id)}>
            <Unlink className="h-4 w-4" /> Odłącz audio od wideo
          </button>
        )}
      </Section>
      <Section title="Redukcja szumów">
        <Toggle label="Włączona" checked={noiseReduction.enabled} onChange={(enabled) => setNoise({ enabled })} />
        {noiseReduction.enabled && (
          <>
            <NumberField label="Utnij poniżej" unit="Hz" step={5} min={20} max={500} value={noiseReduction.highPassHz} onChange={(highPassHz) => setNoise({ highPassHz })} />
            <NumberField label="Utnij powyżej" unit="Hz" step={100} min={2000} max={20000} value={noiseReduction.lowPassHz} onChange={(lowPassHz) => setNoise({ lowPassHz })} />
            <NumberField label="Próg bramki" unit="dB" step={1} min={-80} max={-20} value={noiseReduction.gateThresholdDb} onChange={(gateThresholdDb) => setNoise({ gateThresholdDb })} />
          </>
        )}
      </Section>
      <Section title="Korektor">
        {BANDS.map(({ key, label }) => (
          <NumberField
            key={key}
            label={label}
            unit="dB"
            step={0.5}
            min={-12}
            max={12}
            value={clip.equalizer[key]}
            onChange={(value) =>
              updateClip(clip, `eq:${key}`, (draft) => {
                draft.equalizer[key] = value;
              })
            }
          />
        ))}
      </Section>
    </>
  );
}
