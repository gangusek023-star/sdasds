import { useEditorUIStore } from '@/store/useEditorUIStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { Clip } from '@/types/editor';
import { findClip } from '@/utils/clips';

/** The only selected clip, or null for none or many. */
export function useSelectedClip(): Clip | null {
  const id = useEditorUIStore((state) =>
    state.selectedClipIds.length === 1 ? state.selectedClipIds[0] : undefined,
  );
  return useProjectStore((state) => (id ? (findClip(state.project, id)?.clip ?? null) : null));
}
