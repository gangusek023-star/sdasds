import { CheckCircle2, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { exportProject, outputSize, videoBitrate } from '@/engine/Exporter';
import { playbackEngine } from '@/engine/PlaybackEngine';
import { saveFile, setKeepAwake, type SavedFile } from '@/platform';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { ExportSettings } from '@/types/editor';
import { clipEnd } from '@/utils/clips';
import { createExportSettings } from '@/utils/factories';
import { formatDuration } from '@/utils/time';
import { Choice, NumberField } from '../ui/Field';
import { Modal } from '../ui/Modal';

type Status =
  | { state: 'idle' }
  | { state: 'running'; progress: number; startedAt: number }
  | { state: 'done'; saved: SavedFile }
  | { state: 'failed'; message: string };

const MAX_LOG_LINES = 400;

const fileName = (name: string, extension: string): string =>
  `${name.replace(/[\\/:*?"<>|\n]+/g, ' ').trim() || 'Film'}.${extension}`;

export function ExportModal({ onClose }: { onClose: () => void }) {
  const project = useProjectStore((state) => state.project);
  const selectedIds = useEditorUIStore((state) => state.selectedClipIds);
  const [settings, setSettings] = useState<ExportSettings>(() => {
    const fps = project.fps >= 50 ? 60 : project.fps <= 25 ? 24 : 30;
    return { ...createExportSettings(), fps };
  });
  const [status, setStatus] = useState<Status>({ state: 'idle' });
  const [log, setLog] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const selected = project.tracks
    .flatMap((track) => track.clips)
    .filter((clip) => selectedIds.includes(clip.id));
  const useSelection = settings.exportRange === 'selection' && selected.length > 0;
  const start = useSelection ? Math.min(...selected.map((clip) => clip.startTime)) : 0;
  const end = useSelection ? Math.max(...selected.map(clipEnd)) : project.duration;
  const size = outputSize(project, settings.resolution);
  const megabytes =
    ((videoBitrate(project, settings) + settings.audioBitrate * 1000) * (end - start)) / 8 / 1e6;

  const run = async () => {
    const abort = new AbortController();
    controller.current = abort;
    setLog([]);
    setStatus({ state: 'running', progress: 0, startedAt: performance.now() });
    playbackEngine.suspend();
    setKeepAwake(true);
    let shown = -1;
    try {
      const blob = await exportProject({
        project,
        settings,
        start,
        end,
        signal: abort.signal,
        onLog: (line) => setLog((lines) => [...lines, line].slice(-MAX_LOG_LINES)),
        onProgress: (progress) => {
          const percent = Math.floor(progress * 100);
          if (percent === shown) return;
          shown = percent;
          setStatus((old) => (old.state === 'running' ? { ...old, progress } : old));
        },
      });
      const saved = await saveFile(blob, fileName(project.name, settings.format));
      setStatus({ state: 'done', saved });
    } catch (error) {
      if (abort.signal.aborted) setStatus({ state: 'idle' });
      else {
        console.error(error);
        setStatus({
          state: 'failed',
          message: error instanceof Error ? error.message : 'Eksport nie powiódł się.',
        });
      }
    } finally {
      controller.current = null;
      setKeepAwake(false);
      playbackEngine.resume();
    }
  };

  const update = (patch: Partial<ExportSettings>) =>
    setSettings((old) => ({ ...old, ...patch }) as ExportSettings);
  const running = status.state === 'running';
  const remaining =
    status.state === 'running' && status.progress > 0.03
      ? ((performance.now() - status.startedAt) / status.progress) * (1 - status.progress) / 1000
      : null;

  return (
    <Modal title="Eksport wideo" onClose={onClose} locked={running}>
      {status.state === 'done' ? (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <CheckCircle2 className="h-12 w-12 text-accent-mint" />
          <p>
            Film zapisany: <strong className="text-white">{status.saved.location}</strong>
          </p>
          <div className="flex gap-2">
            {status.saved.share && (
              <button type="button" className="button-primary" onClick={status.saved.share}>
                <Share2 className="h-4 w-4" /> Udostępnij
              </button>
            )}
            <button type="button" className="button" onClick={onClose}>
              Zamknij
            </button>
          </div>
        </div>
      ) : running ? (
        <div className="flex flex-col gap-4">
          <div
            role="progressbar"
            aria-label="Postęp eksportu"
            aria-valuenow={Math.floor(status.progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 overflow-hidden rounded-full bg-line"
          >
            <div className="h-full bg-accent" style={{ width: `${status.progress * 100}%` }} />
          </div>
          <p className="flex justify-between tabular-nums">
            <span>{Math.floor(status.progress * 100)}%</span>
            <span className="text-zinc-400">
              {remaining === null ? 'Szacuję czas…' : `Pozostało ok. ${formatDuration(Math.max(1, remaining))}`}
            </span>
          </p>
          <p className="text-zinc-400">Nie zamykaj aplikacji do końca eksportu.</p>
          <button type="button" className="button" onClick={() => controller.current?.abort()}>
            Anuluj
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Choice
            label="Format"
            value={settings.format}
            options={[
              { value: 'mp4', label: 'MP4 (H.264)' },
              { value: 'webm', label: 'WebM (VP9)' },
            ]}
            onChange={(format) =>
              update(format === 'mp4' ? { format, codec: 'h264' } : { format, codec: 'vp9' })
            }
          />
          <Choice
            label="Rozdzielczość"
            value={settings.resolution}
            options={[
              { value: '720p', label: '720p' },
              { value: '1080p', label: '1080p' },
              { value: '4k', label: '4K' },
            ]}
            onChange={(resolution) => update({ resolution })}
          />
          <Choice
            label="Klatki na sekundę"
            value={settings.fps}
            options={([24, 30, 60] as const).map((value) => ({ value, label: String(value) }))}
            onChange={(fps) => update({ fps })}
          />
          <Choice
            label="Jakość"
            value={settings.quality}
            options={[
              { value: 'low', label: 'Mały plik' },
              { value: 'medium', label: 'Średnia' },
              { value: 'high', label: 'Wysoka' },
              { value: 'custom', label: 'Własna' },
            ]}
            onChange={(quality) => update({ quality })}
          />
          {settings.quality === 'custom' && (
            <NumberField label="Przepływność (kb/s)" step={100} min={500} max={80000} value={settings.bitrate} onChange={(bitrate) => update({ bitrate })} />
          )}
          <Choice
            label="Dźwięk"
            value={settings.audioBitrate}
            options={([128, 192, 256, 320] as const).map((value) => ({ value, label: `${value} kb/s` }))}
            onChange={(audioBitrate) => update({ audioBitrate })}
          />
          <Choice
            label="Zakres"
            value={useSelection ? 'selection' : 'full'}
            options={[
              { value: 'full', label: 'Cały projekt' },
              ...(selected.length > 0 ? [{ value: 'selection' as const, label: 'Zaznaczone klipy' }] : []),
            ]}
            onChange={(exportRange) => update({ exportRange })}
          />
          <Choice
            label="Koder"
            value={settings.engine}
            options={[
              { value: 'webcodecs', label: 'Sprzętowy (szybki)' },
              { value: 'ffmpeg', label: 'FFmpeg (wolny)' },
            ]}
            onChange={(engine) => update({ engine })}
          />
          <p className="text-zinc-400">
            {size.width}×{size.height}, {formatDuration(end - start)}, ok. {megabytes.toFixed(megabytes < 10 ? 1 : 0)} MB
          </p>
          {status.state === 'failed' && (
            <p role="alert" className="rounded-md border border-playhead/50 bg-playhead/10 p-3">
              {status.message}
            </p>
          )}
          <button type="button" className="button-primary min-h-11" onClick={() => void run()}>
            Eksportuj
          </button>
        </div>
      )}
      {log.length > 0 && (
        <details className="mt-4 text-xs text-zinc-400">
          <summary className="cursor-pointer py-1">Log diagnostyczny</summary>
          <pre data-testid="export-log" className="mt-2 max-h-40 select-text overflow-auto whitespace-pre-wrap rounded bg-app p-2">
            {log.join('\n')}
          </pre>
        </details>
      )}
    </Modal>
  );
}
