/** One-tap edits built from the basic store actions. Each is a single undo step. */
import { naturalSize } from '@/engine/CanvasRenderer';
import { importTrack, trackOfAsset, type MusicTrack } from '@/engine/musicLibrary';
import { isVisualClip } from '@/engine/scene';
import { detectBeats, findSilences, type Span } from '@/engine/soundAnalysis';
import type { Clip, Id, Keyframe, MediaAsset, TransitionType, VisualClip } from '@/types/editor';
import { clipEnd, findClip, findFreeOffset, isTimedClip, sourceTimeAt } from '@/utils/clips';
import { createAudioClip, createClipFromAsset, createId } from '@/utils/factories';
import { snapToFrame } from '@/utils/time';
import { useEditorUIStore } from './useEditorUIStore';
import { useProjectStore } from './useProjectStore';

const ui = () => useEditorUIStore.getState();
const store = () => useProjectStore.getState();
const assetOf = (clip: Clip): MediaAsset | undefined =>
  'assetId' in clip
    ? store().project.mediaAssets.find((asset) => asset.id === clip.assetId)
    : undefined;

function inTransaction<Result>(label: string, run: () => Result): Result {
  store().beginTransaction(label);
  try {
    return run();
  } finally {
    store().commitTransaction();
  }
}

/** Library tracks have a known tempo; other music is analysed. */
function beatsOf(asset: MediaAsset): number[] {
  const track = trackOfAsset(asset);
  if (track) {
    const period = 60 / track.bpm;
    return Array.from({ length: Math.floor(asset.duration / period) }, (_, index) => index * period);
  }
  return asset.waveformPeaks ? detectBeats(asset.waveformPeaks, asset.duration) : [];
}

/** Timeline position of a source time, or null when the clip does not show it. */
function timelineTime(clip: Clip, sourceTime: number): number | null {
  if (!isTimedClip(clip)) return null;
  let low = 0;
  let high = clip.duration;
  const first = sourceTimeAt(clip, 0);
  const last = sourceTimeAt(clip, clip.duration);
  if (sourceTime < Math.min(first, last) || sourceTime > Math.max(first, last)) return null;
  for (let i = 0; i < 40; i += 1) {
    const middle = (low + high) / 2;
    if (sourceTimeAt(clip, middle) < sourceTime === last > first) low = middle;
    else high = middle;
  }
  return clip.startTime + low;
}

/** Puts a marker on every second beat, which clips then snap to. */
export function markBeats(clipId: Id): void {
  const clip = findClip(store().project, clipId)?.clip;
  const asset = clip && assetOf(clip);
  const times =
    clip && asset
      ? beatsOf(asset)
          .filter((_, index) => index % 2 === 0)
          .flatMap((beat) => timelineTime(clip, beat) ?? [])
      : [];
  if (times.length === 0) {
    ui().notify('Nie słychać tu wyraźnego, równego rytmu.');
    return;
  }
  inTransaction('Znaczniki rytmu', () => {
    const taken = store().project.markers.map((marker) => marker.time);
    for (const time of times) {
      if (!taken.some((other) => Math.abs(other - time) < 0.05)) store().addMarker(time);
    }
  });
  ui().notify(`Dodano znaczniki rytmu: ${times.length}. Klipy będą się do nich przyciągać.`);
}

export function cutSilence(clipId: Id): void {
  const clip = findClip(store().project, clipId)?.clip;
  const asset = clip && assetOf(clip);
  if (!clip || !isTimedClip(clip) || !asset?.waveformPeaks) {
    ui().notify('Dźwięk tego klipu nie jest jeszcze gotowy do analizy.');
    return;
  }
  const { fps } = store().project;
  const pauses = findSilences(asset.waveformPeaks, asset.duration).flatMap((pause): Span[] => {
    const [from, to] = [sourceTimeAt(clip, 0), sourceTimeAt(clip, clip.duration)].sort((a, b) => a - b);
    const a = timelineTime(clip, Math.max(pause.start, from!));
    const b = timelineTime(clip, Math.min(pause.end, to!));
    if (a === null || b === null) return [];
    const start = snapToFrame(Math.min(a, b), fps);
    const end = snapToFrame(Math.max(a, b), fps);
    return end - start >= 0.25 ? [{ start, end }] : [];
  });
  const removed = pauses.reduce((sum, pause) => sum + pause.end - pause.start, 0);
  if (pauses.length === 0 || removed >= clip.duration - 2 / fps) {
    ui().notify('Nie znaleziono ciszy do wycięcia.');
    return;
  }
  inTransaction('Usunięcie ciszy', () => {
    // From the end, so earlier positions stay valid while later parts move.
    for (const pause of pauses.sort((a, b) => b.start - a.start)) {
      const { splitClips, removeClips } = store();
      splitClips([clipId], pause.end);
      const middle = pause.start <= clip.startTime + 1e-6 ? [clipId] : splitClips([clipId], pause.start);
      removeClips(middle, { ripple: true });
    }
  });
  ui().notify(`Wycięto ciszę: ${pauses.length} fragm., razem ${removed.toFixed(1)} s.`);
}

/** Scales the picture so that it covers the canvas, or fits inside it again. */
export function toggleFill(clipId: Id): void {
  const { project, updateClip } = store();
  const clip = findClip(project, clipId)?.clip;
  if (!clip || !isVisualClip(clip)) return;
  const scale = fillScale(clip);
  updateClip(clipId, (draft) => {
    if (!('transform' in draft)) return;
    const next = Math.abs(draft.transform.scaleX - scale) < 0.01 ? 1 : scale;
    Object.assign(draft.transform, { x: 0, y: 0, rotation: 0, scaleX: next, scaleY: next });
    for (const property of ['x', 'y', 'scaleX', 'scaleY', 'rotation'] as const) {
      delete draft.keyframes[property];
    }
  });
}

function fillScale(clip: VisualClip): number {
  const { project } = store();
  const { width, height } = naturalSize(clip, project);
  return Math.max(project.width / width, project.height / height);
}

export function copyLook(clipId: Id): void {
  const clip = findClip(store().project, clipId)?.clip;
  if (clip && isVisualClip(clip)) {
    ui().setCopiedLook(clip);
    ui().notify('Skopiowano wygląd. Zaznacz inny klip i wybierz „Wklej wygląd”.');
  }
}

export function pasteLook(): void {
  const look = ui().copiedLook;
  if (!look) return;
  inTransaction('Wklejenie wyglądu', () => {
    for (const id of ui().selectedClipIds) {
      store().updateClip(id, (draft) => {
        if (!('transform' in draft)) return;
        draft.colorAdjustments = look.colorAdjustments;
        draft.filter = look.filter;
        draft.effects = look.effects.map((effect) => ({ ...effect, id: createId() }));
        draft.animations = look.animations;
        draft.transform.blendMode = look.transform.blendMode;
        draft.transform.opacity = look.transform.opacity;
        if (draft.type === 'text' && look.type === 'text') draft.textStyle = look.textStyle;
      });
    }
  });
}

/**
 * Lays music under the picture from the playhead on. It ends together with the
 * picture, and goes to a new track when the existing ones are busy there.
 */
export function placeMusic(asset: MediaAsset): Id | null {
  const { project, addClip, addTrack } = store();
  const clip = createAudioClip(asset, ui().playhead, project.fps);
  const pictureEnd = Math.max(
    0,
    ...project.tracks.flatMap((track) => track.clips.filter(isVisualClip).map(clipEnd)),
  );
  const room = pictureEnd - clip.startTime;
  if (room > 1 && clip.duration > room) {
    clip.duration = room;
    clip.sourceDuration = room;
    clip.fadeOut = Math.min(1.5, room / 4);
  }
  return inTransaction('Dodanie muzyki', () => {
    const free = project.tracks.findLast(
      (track) =>
        track.type === 'audio' &&
        !track.locked &&
        findFreeOffset(project, [{ ...clip, trackId: track.id }]) === 0,
    );
    return addClip(clip, free?.id ?? addTrack('audio'));
  });
}

// ---------------------------------------------------------------------------
// Automatic montage
// ---------------------------------------------------------------------------

export interface MontageOptions {
  track: MusicTrack;
  /** Target length in seconds. */
  length: number;
  beatsPerClip: 2 | 4 | 8;
}

const CUT_TRANSITIONS: readonly TransitionType[] = ['zoomIn', 'crossDissolve', 'slideLeft', 'blurDissolve'];

const ramp = (from: number, to: number, duration: number): Keyframe[] => [
  { id: createId(), time: 0, value: from, easing: 'linear' },
  { id: createId(), time: duration, value: to, easing: 'linear' },
];

/** Replaces the timeline with the project's pictures and videos cut to the beat of a track. */
export async function createMontage({ track, length, beatsPerClip }: MontageOptions): Promise<void> {
  const visuals = store()
    .project.mediaAssets.filter((asset) => asset.type !== 'audio' && asset.objectUrl)
    .sort((a, b) => a.createdAt - b.createdAt);
  if (visuals.length === 0) throw new Error('Najpierw dodaj zdjęcia lub filmy.');
  const music = await importTrack(track);

  inTransaction('Automontaż', () => {
    const { project, removeClips, updateTrack, addClip } = store();
    for (const item of project.tracks) if (item.locked) updateTrack(item.id, { locked: false });
    removeClips(project.tracks.flatMap((item) => item.clips.map((clip) => clip.id)));
    const { fps } = project;
    const target = project.tracks.find((item) => item.type === 'video');
    if (!target) return;

    const slot = (60 / track.bpm) * beatsPerClip;
    const slots = Math.max(1, Math.floor(Math.min(length, music.duration) / slot + 1e-6));
    const uses = new Map<Id, number>();
    let end = 0;
    for (let index = 0; index < slots; index += 1) {
      const asset = visuals[index % visuals.length]!;
      const use = uses.get(asset.id) ?? 0;
      uses.set(asset.id, use + 1);
      const start = snapToFrame(index * slot, fps);
      const duration = snapToFrame((index + 1) * slot, fps) - start;
      const clip = createClipFromAsset(asset, start, fps);
      if (clip.type === 'audio') continue;
      clip.duration = duration;
      const scale = fillScale(clip);
      clip.transform = { ...clip.transform, scaleX: scale, scaleY: scale };
      if (clip.type === 'video') {
        clip.muted = true;
        // Short footage is slowed down to fill its slot; long footage moves on with every use.
        const available = Math.min(asset.duration, duration);
        clip.speed = Math.max(0.1, available / duration);
        clip.sourceDuration = available;
        const room = Math.max(0, asset.duration - available);
        clip.sourceStart = room > 0 ? (room * 0.1 + use * duration * 1.6) % room : 0;
      } else {
        const zoom: [number, number] = index % 2 === 0 ? [scale, scale * 1.14] : [scale * 1.14, scale];
        clip.keyframes = { scaleX: ramp(...zoom, duration), scaleY: ramp(...zoom, duration) };
      }
      if (index % 4 === 0 && index > 0) {
        const type = CUT_TRANSITIONS[(index / 4 - 1) % CUT_TRANSITIONS.length]!;
        clip.transitionIn = { id: createId(), type, duration: Math.min(0.4, slot / 2) };
      }
      addClip(clip, target.id);
      end = start + duration;
    }

    const sound = createAudioClip(music, 0, fps);
    sound.duration = Math.min(sound.duration, end);
    sound.sourceDuration = sound.duration;
    sound.fadeOut = Math.min(1.5, end / 4);
    addClip(sound);
  });
  ui().clearSelection();
  ui().setPlayhead(0);
}
