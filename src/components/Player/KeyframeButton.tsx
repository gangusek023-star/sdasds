import { DiamondMinus, DiamondPlus } from 'lucide-react';
import { isVisualClip } from '@/engine/scene';
import { useSelectedClip } from '@/hooks/useSelection';
import { keyframeAt, toggleKeyframe } from '@/store/clipProperties';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import type { Clip, KeyframeableProperty } from '@/types/editor';
import { clipEnd, isTimedClip, TIME_EPSILON } from '@/utils/clips';

/** What one tap records: the whole placement of a picture, or the level of a sound. */
function mainProperties(clip: Clip): KeyframeableProperty[] {
  if (isVisualClip(clip)) return ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity'];
  if (isTimedClip(clip)) return ['volume'];
  return clip.type === 'adjustment' ? ['opacity'] : [];
}

/** Adds a keyframe at the playhead, or removes the one that is there. */
export function KeyframeButton() {
  const clip = useSelectedClip();
  const time = useEditorUIStore((state) => (clip ? state.playhead - clip.startTime : 0));
  const inside =
    clip !== null && time >= -TIME_EPSILON && time <= clipEnd(clip) - clip.startTime + TIME_EPSILON;

  const here = clip
    ? (Object.keys(clip.keyframes) as KeyframeableProperty[]).filter((property) =>
        keyframeAt(clip.keyframes[property], time),
      )
    : [];
  const exists = inside && here.length > 0;
  const properties = exists ? here : clip ? mainProperties(clip) : [];
  const label = exists ? 'Usuń klatkę kluczową' : 'Dodaj klatkę kluczową';
  const Icon = exists ? DiamondMinus : DiamondPlus;

  return (
    <button
      type="button"
      className={`icon-button ${exists ? '!text-accent' : '!text-white'}`}
      aria-label={label}
      title={label}
      disabled={!inside || properties.length === 0}
      onClick={() => {
        if (!clip) return;
        useEditorUIStore.getState().pause();
        toggleKeyframe(clip.id, properties);
      }}
    >
      <Icon className="h-5 w-5" />
    </button>
  );
}
