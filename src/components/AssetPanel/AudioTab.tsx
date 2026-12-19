import { Mic, Music, Square, Video } from 'lucide-react';
import { useState } from 'react';
import { importFiles } from '@/engine/importMedia';
import { renderSoundEffect, SOUND_EFFECTS } from '@/engine/soundEffects';
import { useVoiceover } from '@/hooks/useVoiceover';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import { createAudioClip } from '@/utils/factories';
import { formatDuration } from '@/utils/time';

export function AudioTab() {
  const assets = useProjectStore((state) => state.project.mediaAssets);
  const [busy, setBusy] = useState(false);
  const voiceover = useVoiceover();
  const audible = assets.filter((asset) => asset.hasAudio);

  const place = (assetId: string) => {
    const { project, addClip } = useProjectStore.getState();
    const ui = useEditorUIStore.getState();
    const asset = project.mediaAssets.find((candidate) => candidate.id === assetId);
    const id = asset && addClip(createAudioClip(asset, ui.playhead, project.fps));
    if (id) ui.selectClips([id]);
  };

  const addEffect = async (effect: (typeof SOUND_EFFECTS)[number]) => {
    setBusy(true);
    try {
      const file = renderSoundEffect(effect);
      const existing = assets.find((asset) => asset.name === file.name);
      const asset = existing ?? (await importFiles([file])).assets[0];
      if (asset) place(asset.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {voiceover.seconds === null ? (
        <button type="button" className="button-primary" onClick={() => void voiceover.start()}>
          <Mic className="h-4 w-4" /> Nagraj lektora
        </button>
      ) : (
        <button
          type="button"
          className="button-primary !bg-playhead !text-white"
          onClick={voiceover.stop}
        >
          <Square className="h-4 w-4 fill-current" /> Zatrzymaj nagrywanie ({formatDuration(voiceover.seconds)})
        </button>
      )}
      <div>
        <h3 className="mb-2 font-medium">Efekty dźwiękowe</h3>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-1.5">
          {SOUND_EFFECTS.map((effect) => (
            <button key={effect.id} type="button" className="tile min-h-14" disabled={busy} onClick={() => void addEffect(effect)}>
              <Music className="h-4 w-4 text-accent-mint" />
              {effect.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <h3 className="mb-2 font-medium">Dźwięk z projektu</h3>
        {audible.length === 0 && (
          <p className="text-zinc-500">Tu pojawi się zaimportowana muzyka i dźwięk z filmów.</p>
        )}
        <ul className="flex flex-col gap-1">
          {audible.map((asset) => (
            <li key={asset.id}>
              <button type="button" className="button w-full !justify-start" onClick={() => place(asset.id)}>
                {asset.type === 'video' ? <Video className="h-4 w-4 shrink-0" /> : <Music className="h-4 w-4 shrink-0" />}
                <span className="truncate">{asset.name}</span>
                <span className="ml-auto text-xs tabular-nums text-zinc-500">{formatDuration(asset.duration)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
