import { useEffect, useRef, useState } from 'react';
import { importFiles } from '@/engine/importMedia';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';

const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

function describeError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') {
      return 'Brak zgody na mikrofon. Włącz ją w ustawieniach aplikacji lub przeglądarki.';
    }
    if (error.name === 'NotFoundError') return 'Nie znaleziono mikrofonu.';
    if (error.name === 'NotReadableError') return 'Mikrofon jest zajęty przez inną aplikację.';
  }
  return 'Nie udało się rozpocząć nagrywania.';
}

/** Records the microphone and puts the take on the timeline where recording began. */
export function useVoiceover() {
  const recorder = useRef<MediaRecorder | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const isRecording = seconds !== null;

  useEffect(() => {
    if (!isRecording) return;
    const started = performance.now();
    const timer = setInterval(() => setSeconds((performance.now() - started) / 1000), 200);
    return () => clearInterval(timer);
  }, [isRecording]);

  useEffect(
    () => () => {
      if (recorder.current?.state === 'recording') recorder.current.stop();
    },
    [],
  );

  const start = async () => {
    const { notify, playhead, play, pause } = useEditorUIStore.getState();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      const active = new MediaRecorder(stream, mimeType ? { mimeType } : {});
      const chunks: Blob[] = [];
      active.ondataavailable = (event) => chunks.push(event.data);
      active.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        recorder.current = null;
        setSeconds(null);
        pause();
        const type = (active.mimeType || 'audio/webm').split(';')[0] ?? 'audio/webm';
        const stamp = new Date().toLocaleTimeString('pl-PL').replaceAll(':', '-');
        const file = new File(chunks, `Nagranie ${stamp}.${type.split('/')[1]}`, { type });
        const { assets, errors } = await importFiles([file]);
        if (errors[0]) notify(errors[0]);
        for (const asset of assets) {
          const id = useProjectStore.getState().addClipFromAsset(asset.id, playhead);
          if (id) useEditorUIStore.getState().selectClips([id]);
        }
      };
      recorder.current = active;
      active.start();
      setSeconds(0);
      // The picture runs along, so the narration can follow it.
      if (playhead < useProjectStore.getState().project.duration) play();
    } catch (error) {
      notify(describeError(error));
    }
  };

  return { seconds, start, stop: () => recorder.current?.stop() };
}
