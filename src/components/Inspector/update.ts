import type { Draft } from 'immer';
import { useProjectStore } from '@/store/useProjectStore';
import type { Clip, ClipType, Id } from '@/types/editor';

type ClipOf<Type extends ClipType> = Extract<Clip, { type: Type }>;

/** Edits a clip of a known type; rapid edits of the same field share one undo step. */
export function updateClip<Type extends ClipType>(
  clip: { id: Id; type: Type },
  field: string,
  recipe: (draft: Draft<ClipOf<Type>>) => void,
): void {
  useProjectStore.getState().updateClip(
    clip.id,
    (draft) => {
      if (draft.type === clip.type) recipe(draft as Draft<ClipOf<Type>>);
    },
    { groupKey: `${clip.id}:${field}` },
  );
}
