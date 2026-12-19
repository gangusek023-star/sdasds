import { useCallback, useEffect, useRef, useState } from 'react';
import { saveProject } from '@/db/database';
import { playbackEngine } from '@/engine/PlaybackEngine';
import { useProjectStore } from '@/store/useProjectStore';
import type { Project } from '@/types/editor';

export type SaveStatus = 'saved' | 'saving' | 'error';

const DELAY_MS = 700;

/** Saves after edits settle, when the page is hidden, and on demand. */
export function useAutosave(): { status: SaveStatus; saveNow: () => Promise<void> } {
  const [status, setStatus] = useState<SaveStatus>('saved');
  const saved = useRef<Project | null>(null);

  const saveNow = useCallback(async () => {
    const { project } = useProjectStore.getState();
    if (saved.current === project) return;
    try {
      await saveProject(project, await playbackEngine.capture('image/jpeg', 480));
      saved.current = project;
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    saved.current = useProjectStore.getState().project;
    const unsubscribe = useProjectStore.subscribe(({ project }, previous) => {
      if (project === previous.project) return;
      setStatus('saving');
      clearTimeout(timer);
      timer = setTimeout(() => void saveNow(), DELAY_MS);
    });
    const onHide = () => {
      if (document.hidden) void saveNow();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      clearTimeout(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [saveNow]);

  return { status, saveNow };
}
