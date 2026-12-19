import { useCallback, useEffect, useRef, useState } from 'react';
import { musicUrl, type MusicTrack } from '@/engine/musicLibrary';
import { useEditorUIStore } from '@/store/useEditorUIStore';

/** Plays one library track at a time, outside the project. */
export function useMusicPreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const stop = useCallback(() => {
    audio.current?.pause();
    audio.current = null;
    setPlayingId(null);
  }, []);
  useEffect(() => stop, [stop]);

  const toggle = (track: MusicTrack) => {
    const wasPlaying = playingId === track.id;
    stop();
    if (wasPlaying) return;
    useEditorUIStore.getState().pause();
    const element = new Audio(musicUrl(track));
    element.onended = stop;
    audio.current = element;
    setPlayingId(track.id);
    element.play().catch(() => {
      if (audio.current === element) stop();
    });
  };
  return { playingId, toggle, stop };
}
