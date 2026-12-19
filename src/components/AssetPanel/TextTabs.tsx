import { Download, Plus, Upload } from 'lucide-react';
import { useRef } from 'react';
import { formatCaptions, parseCaptions } from '@/engine/SrtParser';
import { saveFile } from '@/platform';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { TextClip } from '@/types/editor';
import { clipEnd, findClip } from '@/utils/clips';
import { createTextClip } from '@/utils/factories';
import { formatTimecode } from '@/utils/time';
import { TEXT_PRESETS, type TextPreset } from './catalog';

const ENTRANCE_SECONDS = 0.6;

function addPreset(preset: TextPreset): void {
  const { project, addClip } = useProjectStore.getState();
  const ui = useEditorUIStore.getState();
  const clip = createTextClip(preset.text, ui.playhead);
  clip.textStyle = preset.style;
  clip.transform.y = Math.round((preset.offset ?? 0) * project.height);
  if (preset.entrance) clip.animations.in = { type: preset.entrance, duration: ENTRANCE_SECONDS };
  const id = addClip(clip);
  if (!id) return;
  ui.selectClips([id]);
  ui.setInspectorTab('content');
  ui.setSheet('inspector');
  // At its first moment an animated text is still invisible.
  const placed = findClip(useProjectStore.getState().project, id)?.clip;
  if (placed && preset.entrance) ui.setPlayhead(placed.startTime + ENTRANCE_SECONDS);
}

export function TextTab() {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
      {TEXT_PRESETS.map((preset) => (
        <button key={preset.label} type="button" className="tile min-h-20 bg-zinc-800" onClick={() => addPreset(preset)}>
          <span
            className="max-w-full truncate px-1 py-1 text-xl leading-tight"
            style={{
              fontFamily: `"${preset.style.fontFamily}"`,
              fontWeight: preset.style.fontWeight,
              fontStyle: preset.style.italic ? 'italic' : undefined,
              textTransform: preset.style.uppercase ? 'uppercase' : undefined,
              color: preset.style.color,
              background: preset.style.background.enabled ? preset.style.background.color : undefined,
              textShadow: preset.style.shadow.enabled ? `0 0 10px ${preset.style.shadow.color}` : undefined,
              WebkitTextStroke: preset.style.stroke.enabled ? `1px ${preset.style.stroke.color}` : undefined,
            }}
          >
            {preset.text}
          </span>
          <span className="text-zinc-400">{preset.label}</span>
        </button>
      ))}
    </div>
  );
}

const CAPTION_PRESET = TEXT_PRESETS.find((preset) => preset.label === 'Napisy') ?? TEXT_PRESETS[0]!;

export function CaptionsTab() {
  const input = useRef<HTMLInputElement>(null);
  const tracks = useProjectStore((state) => state.project.tracks);
  const fps = useProjectStore((state) => state.project.fps);
  const { notify, selectClips, setPlayhead } = useEditorUIStore.getState();
  const captions = tracks
    .flatMap((track) => track.clips)
    .filter((clip): clip is TextClip => clip.type === 'text')
    .sort((a, b) => a.startTime - b.startTime);

  const importFile = async (file: File) => {
    const parsed = parseCaptions(await file.text());
    const added = useProjectStore.getState().addCaptions(parsed, CAPTION_PRESET.style);
    notify(added > 0 ? `Dodano napisy: ${added}.` : 'W tym pliku nie ma napisów w formacie SRT ani VTT.');
  };
  const exportFile = async (format: 'srt' | 'vtt') => {
    const text = formatCaptions(
      captions.map((clip) => ({ start: clip.startTime, end: clipEnd(clip), text: clip.text })),
      format,
    );
    const name = `${useProjectStore.getState().project.name}.${format}`;
    try {
      const saved = await saveFile(new Blob([text], { type: format === 'srt' ? 'application/x-subrip' : 'text/vtt' }), name);
      notify(`Zapisano napisy: ${saved.location}.`);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Nie udało się zapisać napisów.');
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="button" onClick={() => addPreset(CAPTION_PRESET)}>
          <Plus className="h-4 w-4" /> Dodaj napis
        </button>
        <button type="button" className="button" onClick={() => input.current?.click()}>
          <Upload className="h-4 w-4" /> SRT / VTT
        </button>
        {(['srt', 'vtt'] as const).map((format) => (
          <button key={format} type="button" className="button" disabled={captions.length === 0} onClick={() => void exportFile(format)}>
            <Download className="h-4 w-4" /> .{format}
          </button>
        ))}
      </div>
      <input
        ref={input}
        data-testid="captions-input"
        type="file"
        accept=".srt,.vtt,text/vtt,application/x-subrip,text/plain,application/octet-stream"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void importFile(file);
        }}
      />
      <ul className="flex flex-col gap-1.5">
        {captions.map((clip) => (
          <li key={clip.id} className="rounded-md border border-line bg-card p-2">
            <button
              type="button"
              className="text-xs tabular-nums text-accent"
              onClick={() => {
                setPlayhead(clip.startTime);
                selectClips([clip.id]);
              }}
            >
              {formatTimecode(clip.startTime, fps)} → {formatTimecode(clipEnd(clip), fps)}
            </button>
            <textarea
              aria-label={`Napis od ${formatTimecode(clip.startTime, fps)}`}
              rows={clip.text.split('\n').length}
              className="mt-1 w-full resize-none bg-transparent outline-none"
              value={clip.text}
              onChange={(event) =>
                useProjectStore.getState().updateClip(
                  clip.id,
                  (draft) => {
                    if (draft.type === 'text') draft.text = event.target.value;
                  },
                  { groupKey: `${clip.id}:content` },
                )
              }
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
