import { castDraft, produce, type Draft } from 'immer';
import { create } from 'zustand';
import type {
  AudioClip,
  Clip,
  Id,
  MediaAsset,
  Project,
  SpeedPoint,
  TextStyle,
  TimelineMarker,
  Track,
  TrackType,
  Transition,
} from '@/types/editor';
import type { Caption } from '@/engine/SrtParser';
import {
  alignClipsToGrid,
  clampToFrameInRange,
  clipEnd,
  findClip,
  findFreeOffset,
  hasOverlaps,
  isTimedClip,
  splitClip,
  TIME_EPSILON,
  trimClip,
  trimRange,
  type ClipEdge,
  type ClipLocation,
} from '@/utils/clips';
import { MAX_SPEED, MIN_SPEED, playedDuration } from '@/utils/curves';
import {
  createClipFromAsset,
  createId,
  createMarker,
  createProject,
  createTextClip,
  createTrack,
  defaultTrackTypeFor,
  isTrackCompatible,
  TRACK_LABELS,
  type ProjectOptions,
} from '@/utils/factories';
import { clamp, frameDuration, snapToFrame, snapToFrameFloor } from '@/utils/time';
import { useHistoryStore } from './useHistoryStore';

export interface EditOptions {
  /** Consecutive edits with the same key collapse into one undo step. */
  groupKey?: string;
}

export interface LinkOptions {
  /** Also apply the operation to linked partners. Default: true. */
  linked?: boolean;
}

export interface ClipMove {
  clipId: Id;
  trackId: Id;
  startTime: number;
}

type TrackPatch = Partial<Pick<Track, 'name' | 'muted' | 'visible' | 'locked' | 'height'>>;
type MarkerPatch = Partial<Pick<TimelineMarker, 'time' | 'label' | 'color'>>;
type SpeedPatch = { speed: number } | { speedCurve: SpeedPoint[] };

/**
 * Editing actions return what they created or whether they applied. An edit that
 * would break a timeline rule (overlap, locked or incompatible track) is rejected
 * whole: the project and the history stay untouched.
 */
interface ProjectState {
  project: Project;

  newProject: (options?: ProjectOptions) => void;
  loadProject: (project: Project) => void;
  updateProject: (patch: ProjectOptions, options?: EditOptions) => boolean;

  undo: () => void;
  redo: () => void;
  /** Everything until commit becomes one undo step, e.g. a drag or a slider gesture. */
  beginTransaction: (label: string) => void;
  commitTransaction: () => void;
  cancelTransaction: () => void;

  addAssets: (assets: MediaAsset[]) => boolean;
  /** For results of background work (thumbnails, peaks, relinking). Not undoable. */
  updateAsset: (assetId: Id, patch: Partial<Omit<MediaAsset, 'id'>>) => void;
  /** Also removes every clip that uses the asset. */
  removeAsset: (assetId: Id) => boolean;

  addTrack: (type: TrackType) => Id;
  updateTrack: (trackId: Id, patch: TrackPatch, options?: EditOptions) => boolean;
  moveTrack: (trackId: Id, toOrder: number) => boolean;
  removeTrack: (trackId: Id) => boolean;

  /**
   * Adds a clip at its start time, or in the first gap after it. Without `trackId`
   * the topmost suitable track is used, and created if there is none.
   */
  addClip: (clip: Clip, trackId?: Id) => Id | null;
  addClipFromAsset: (assetId: Id, startTime: number, trackId?: Id) => Id | null;
  /** For inspector properties. Use the dedicated actions to change position or timing. */
  updateClip: (clipId: Id, recipe: (clip: Draft<Clip>) => void, options?: EditOptions) => boolean;
  moveClips: (moves: ClipMove[], options?: LinkOptions) => boolean;
  /** Moves an edge towards `time` as far as source, neighbours and one-frame minimum allow. */
  trimClipEdge: (clipId: Id, edge: ClipEdge, time: number, options?: LinkOptions) => boolean;
  /** Returns ids of the new right-hand parts. */
  splitClips: (clipIds: Id[], time: number, options?: LinkOptions) => Id[];
  removeClips: (clipIds: Id[], options?: LinkOptions & { ripple?: boolean }) => boolean;
  duplicateClips: (clipIds: Id[], options?: LinkOptions) => Id[];
  /** Later clips move right on all unlocked tracks if the clip needs more room. */
  setClipSpeed: (clipId: Id, patch: SpeedPatch, options?: LinkOptions & EditOptions) => boolean;
  /** Moves a video clip's sound to a linked clip on an audio track. */
  detachAudio: (clipId: Id) => Id | null;
  unlinkClip: (clipId: Id) => boolean;
  reverseClip: (clipId: Id, options?: LinkOptions) => boolean;
  /** Transition over the cut before the clip; null removes it. */
  setTransition: (clipId: Id, transition: Transition | null, options?: EditOptions) => boolean;
  /** Inserts copies so that the earliest one starts at `time`, or in the first gap after it. */
  pasteClips: (clips: Clip[], time: number) => Id[];
  /** Puts captions on a new text track. Returns how many were added. */
  addCaptions: (captions: Caption[], style: TextStyle) => number;
  /** Splits a clip and holds a still picture for `duration`; later clips on the track move right. */
  insertStill: (clipId: Id, time: number, asset: MediaAsset, duration: number) => Id | null;

  addMarker: (time: number, label?: string) => Id;
  updateMarker: (markerId: Id, patch: MarkerPatch, options?: EditOptions) => boolean;
  removeMarker: (markerId: Id) => boolean;
}

/**
 * Newest version of every asset seen in this session. Background results must
 * survive undo: restoring a snapshot taken before thumbnails were ready would
 * otherwise bring back an asset without them.
 */
const latestAssets = new Map<Id, MediaAsset>();

const withLatestAssets = (project: Project): Project => {
  const mediaAssets = project.mediaAssets.map((asset) => latestAssets.get(asset.id) ?? asset);
  const unchanged = mediaAssets.every((asset, index) => asset === project.mediaAssets[index]);
  return unchanged ? project : { ...project, mediaAssets };
};

const draftTrack = (draft: Draft<Project>, trackId: Id): Draft<Track> | undefined =>
  draft.tracks.find((track) => track.id === trackId);

function replaceClip(draft: Draft<Project>, clip: Clip): void {
  const track = draftTrack(draft, clip.trackId);
  const index = track?.clips.findIndex((candidate) => candidate.id === clip.id) ?? -1;
  if (track && index >= 0) track.clips[index] = castDraft(clip);
}

function removeFromTracks(draft: Draft<Project>, ids: ReadonlySet<Id>): void {
  for (const track of draft.tracks) {
    if (track.clips.some((clip) => ids.has(clip.id))) {
      track.clips = track.clips.filter((clip) => !ids.has(clip.id));
    }
    for (const clip of track.clips) {
      if (clip.linkedClipId && ids.has(clip.linkedClipId)) clip.linkedClipId = null;
    }
  }
}

/** Visual tracks go on top, audio goes to the bottom of the stack. */
function insertTrack(draft: Draft<Project>, type: TrackType): Id {
  const numbers = draft.tracks
    .filter((track) => track.type === type)
    .map((track) => Number(/(\d+)$/.exec(track.name)?.[1] ?? 0));
  const track = createTrack(type, `${TRACK_LABELS[type]} ${Math.max(0, ...numbers) + 1}`);
  if (type === 'audio') draft.tracks.unshift(track);
  else draft.tracks.push(track);
  return track.id;
}

/** Restores derived fields and reports whether the timeline rules still hold. */
function normalize(draft: Draft<Project>): boolean {
  let duration = 0;
  for (const [index, track] of draft.tracks.entries()) {
    if (track.order !== index) track.order = index;
    const sorted = track.clips.every((clip, i) => {
      const previous = track.clips[i - 1];
      return !previous || previous.startTime <= clip.startTime;
    });
    if (!sorted) track.clips.sort((a, b) => a.startTime - b.startTime);
    if (hasOverlaps(track.clips)) return false;
    if (track.clips.some((clip) => clip.startTime < 0 || !isTrackCompatible(track.type, clip))) {
      return false;
    }
    const last = track.clips.at(-1);
    if (last) duration = Math.max(duration, clipEnd(last));
  }
  if (draft.duration !== duration) draft.duration = duration;
  return true;
}

export const useProjectStore = create<ProjectState>()((set, get) => {
  const history = () => useHistoryStore.getState();

  const edit = (
    label: string,
    recipe: (draft: Draft<Project>) => void,
    options: EditOptions = {},
  ): boolean => {
    const before = get().project;
    let valid = true;
    const changed = produce(before, (draft) => {
      recipe(draft);
      valid = normalize(draft);
    });
    if (!valid || changed === before) return false;
    history().record(before, label, options.groupKey);
    set({ project: { ...changed, updatedAt: Date.now() } });
    return true;
  };

  const restore = (snapshot: Project | null): void => {
    if (snapshot) set({ project: withLatestAssets(snapshot) });
  };

  const open = (project: Project): void => {
    latestAssets.clear();
    for (const asset of project.mediaAssets) latestAssets.set(asset.id, asset);
    history().clear();
    set({ project });
  };

  /** Requested clips plus linked partners, without duplicates or clips on locked tracks. */
  const locate = (clipIds: Id[], { linked = true }: LinkOptions = {}): ClipLocation[] => {
    const { project } = get();
    const ids = new Set(clipIds);
    if (linked) {
      for (const id of clipIds) {
        const partnerId = findClip(project, id)?.clip.linkedClipId;
        if (partnerId) ids.add(partnerId);
      }
    }
    return [...ids]
      .map((id) => findClip(project, id))
      .filter((location): location is ClipLocation => location !== null && !location.track.locked);
  };

  return {
    project: createProject(),

    newProject: (options) => open(createProject(options)),
    loadProject: open,

    updateProject: (patch, options) =>
      edit(
        'Ustawienia projektu',
        (draft) => {
          const { fps, tracks, markers } = get().project;
          Object.assign(draft, patch);
          if (draft.fps === fps) return;
          for (const [index, track] of tracks.entries()) {
            const target = draft.tracks[index];
            if (target) target.clips = castDraft(alignClipsToGrid(track.clips, draft.fps));
          }
          for (const [index, marker] of markers.entries()) {
            const target = draft.markers[index];
            if (target) target.time = snapToFrame(marker.time, draft.fps);
          }
        },
        options,
      ),

    undo: () => {
      // Undo during a gesture takes back the gesture, not the step before it.
      history().commit();
      restore(history().undo(get().project));
    },
    redo: () => {
      history().commit();
      restore(history().redo(get().project));
    },
    beginTransaction: (label) => history().begin(get().project, label),
    commitTransaction: () => history().commit(),
    cancelTransaction: () => restore(history().cancel()),

    addAssets: (assets) => {
      for (const asset of assets) latestAssets.set(asset.id, asset);
      return edit('Import mediów', (draft) => void draft.mediaAssets.push(...castDraft(assets)));
    },

    updateAsset: (assetId, patch) => {
      const asset = latestAssets.get(assetId);
      if (!asset) return;
      latestAssets.set(assetId, { ...asset, ...patch });
      set(({ project }) => ({ project: withLatestAssets(project) }));
    },

    removeAsset: (assetId) =>
      edit('Usunięcie pliku', (draft) => {
        draft.mediaAssets = draft.mediaAssets.filter((asset) => asset.id !== assetId);
        const orphans = draft.tracks
          .flatMap((track) => track.clips)
          .filter((clip) => 'assetId' in clip && clip.assetId === assetId)
          .map((clip) => clip.id);
        if (orphans.length > 0) removeFromTracks(draft, new Set(orphans));
      }),

    addTrack: (type) => {
      let trackId = '';
      edit('Nowa ścieżka', (draft) => {
        trackId = insertTrack(draft, type);
      });
      return trackId;
    },

    updateTrack: (trackId, patch, options) =>
      edit(
        'Ustawienia ścieżki',
        (draft) => {
          const track = draftTrack(draft, trackId);
          if (track) Object.assign(track, patch);
        },
        options,
      ),

    moveTrack: (trackId, toOrder) =>
      edit('Kolejność ścieżek', (draft) => {
        const from = draft.tracks.findIndex((track) => track.id === trackId);
        const to = clamp(Math.round(toOrder), 0, draft.tracks.length - 1);
        if (from < 0 || from === to) return;
        const [track] = draft.tracks.splice(from, 1);
        if (track) draft.tracks.splice(to, 0, track);
      }),

    removeTrack: (trackId) => {
      const { tracks } = get().project;
      const track = tracks.find((candidate) => candidate.id === trackId);
      if (!track || track.locked) return false;
      const isLastVideo =
        track.type === 'video' && tracks.filter((other) => other.type === 'video').length === 1;
      if (isLastVideo) return false;
      return edit('Usunięcie ścieżki', (draft) => {
        removeFromTracks(draft, new Set(track.clips.map((clip) => clip.id)));
        draft.tracks = draft.tracks.filter((candidate) => candidate.id !== trackId);
      });
    },

    addClip: (clip, trackId) => {
      const { project } = get();
      const target = trackId
        ? project.tracks.find((track) => track.id === trackId)
        : project.tracks.findLast(
            (track) => !track.locked && track.type === defaultTrackTypeFor(clip.type),
          );
      if (trackId && (!target || target.locked || !isTrackCompatible(target.type, clip))) return null;

      const startTime = snapToFrame(Math.max(0, clip.startTime), project.fps);
      const duration = Math.max(
        frameDuration(project.fps),
        snapToFrame(clip.duration, project.fps),
      );
      const placed: Clip = { ...clip, startTime, duration, trackId: target?.id ?? '' };
      const offset = findFreeOffset(project, [placed]);

      const added = edit('Dodanie klipu', (draft) => {
        const id = target?.id ?? insertTrack(draft, defaultTrackTypeFor(clip.type));
        draftTrack(draft, id)?.clips.push(
          castDraft({ ...placed, trackId: id, startTime: startTime + offset }),
        );
      });
      return added ? clip.id : null;
    },

    addClipFromAsset: (assetId, startTime, trackId) => {
      const { project, addClip } = get();
      const asset = project.mediaAssets.find((candidate) => candidate.id === assetId);
      return asset ? addClip(createClipFromAsset(asset, startTime, project.fps), trackId) : null;
    },

    updateClip: (clipId, recipe, options) => {
      const location = findClip(get().project, clipId);
      if (!location || location.track.locked) return false;
      return edit(
        'Właściwości klipu',
        (draft) => {
          const clip = draftTrack(draft, location.track.id)?.clips.find(
            (candidate) => candidate.id === clipId,
          );
          if (clip) recipe(clip);
        },
        options,
      );
    },

    moveClips: (moves, options) => {
      const { project } = get();
      const anchor = moves[0] && findClip(project, moves[0].clipId);
      if (!moves[0] || !anchor) return false;

      // One shared delta keeps the spacing of the group, also at the zero edge.
      const requested = snapToFrame(moves[0].startTime, project.fps) - anchor.clip.startTime;
      const locations = locate(
        moves.map((move) => move.clipId),
        options,
      );
      const isWhole = moves.every((move) => locations.some(({ clip }) => clip.id === move.clipId));
      if (!isWhole) return false;
      const earliest = Math.min(...locations.map(({ clip }) => clip.startTime));
      const delta = Math.max(requested, -earliest);

      const destinations = new Map(moves.map((move) => [move.clipId, move.trackId]));
      const moved = locations.map(({ clip }) => ({
        ...clip,
        trackId: destinations.get(clip.id) ?? clip.trackId,
        startTime: snapToFrame(clip.startTime + delta, project.fps),
      }));
      const canLand = moved.every((clip) => {
        const track = project.tracks.find((candidate) => candidate.id === clip.trackId);
        return track !== undefined && !track.locked;
      });
      if (!canLand) return false;

      return edit('Przesunięcie', (draft) => {
        for (const clip of moved) {
          const source = locations.find((location) => location.clip.id === clip.id);
          if (source?.track.id === clip.trackId) {
            const current = draftTrack(draft, clip.trackId)?.clips.find(({ id }) => id === clip.id);
            if (current) current.startTime = clip.startTime;
          } else if (source) {
            const origin = draftTrack(draft, source.track.id);
            if (origin) origin.clips = origin.clips.filter(({ id }) => id !== clip.id);
            draftTrack(draft, clip.trackId)?.clips.push(castDraft(clip));
          }
        }
      });
    },

    trimClipEdge: (clipId, edge, time, options) => {
      const { project } = get();
      const locations = locate([clipId], options);
      const target = locations.find(({ clip }) => clip.id === clipId);
      if (!target) return false;

      const ranges = locations.map((location) => trimRange(project, location, edge));
      const origin = edge === 'start' ? target.clip.startTime : clipEnd(target.clip);
      const allowed = clampToFrameInRange(
        time,
        origin + Math.max(...ranges.map((range) => range.min)),
        origin + Math.min(...ranges.map((range) => range.max)),
        project.fps,
      );
      if (allowed === null || Math.abs(allowed - origin) < TIME_EPSILON) return false;
      return edit('Przycięcie', (draft) => {
        for (const { clip } of locations) replaceClip(draft, trimClip(clip, edge, allowed - origin));
      });
    },

    splitClips: (clipIds, time, options) => {
      const { project } = get();
      const at = snapToFrame(time, project.fps);
      const pieces = locate(clipIds, options)
        .filter(({ clip }) => at > clip.startTime + TIME_EPSILON && at < clipEnd(clip) - TIME_EPSILON)
        .map(({ clip }) => splitClip(clip, at));

      const rightIdByLeftId = new Map(pieces.map(([left, right]) => [left.id, right.id]));
      for (const [, right] of pieces) {
        right.linkedClipId = (right.linkedClipId && rightIdByLeftId.get(right.linkedClipId)) ?? null;
      }
      const applied = edit('Podział', (draft) => {
        for (const [left, right] of pieces) {
          replaceClip(draft, left);
          draftTrack(draft, right.trackId)?.clips.push(castDraft(right));
        }
      });
      return applied ? pieces.map(([, right]) => right.id) : [];
    },

    removeClips: (clipIds, { ripple = false, ...options } = {}) => {
      const removed = locate(clipIds, options);
      const ids = new Set(removed.map(({ clip }) => clip.id));
      return edit('Usunięcie', (draft) => {
        removeFromTracks(draft, ids);
        if (!ripple) return;
        for (const track of draft.tracks) {
          const gone = removed.filter((location) => location.track.id === track.id);
          if (gone.length === 0) continue;
          for (const clip of track.clips) {
            const gap = gone
              .filter((location) => location.clip.startTime < clip.startTime)
              .reduce((total, location) => total + location.clip.duration, 0);
            if (gap > 0) clip.startTime = snapToFrame(clip.startTime - gap, draft.fps);
          }
        }
      });
    },

    duplicateClips: (clipIds, options) => {
      const { project } = get();
      const originals = locate(clipIds, options).map(({ clip }) => clip);
      if (originals.length === 0) return [];

      const span =
        Math.max(...originals.map(clipEnd)) - Math.min(...originals.map((clip) => clip.startTime));
      const newIds = new Map(originals.map((clip) => [clip.id, createId()]));
      const copies = originals.map(
        (clip): Clip => ({
          ...clip,
          id: newIds.get(clip.id) ?? createId(),
          startTime: clip.startTime + span,
          linkedClipId: (clip.linkedClipId && newIds.get(clip.linkedClipId)) ?? null,
        }),
      );
      const offset = findFreeOffset(project, copies);
      const applied = edit('Duplikowanie', (draft) => {
        for (const copy of copies) {
          const startTime = snapToFrame(copy.startTime + offset, project.fps);
          draftTrack(draft, copy.trackId)?.clips.push(castDraft({ ...copy, startTime }));
        }
      });
      return applied ? copies.map((copy) => copy.id) : [];
    },

    setClipSpeed: (clipId, patch, options = {}) => {
      const { project } = get();
      const locations = locate([clipId], options);
      const target = locations.find(({ clip }) => clip.id === clipId);
      if (!target || !isTimedClip(target.clip)) return false;

      const settings =
        'speed' in patch
          ? { speed: clamp(patch.speed, MIN_SPEED, MAX_SPEED), speedCurve: [] }
          : { speed: target.clip.speed, speedCurve: patch.speedCurve };

      const updates = locations.flatMap(({ clip, track }) => {
        if (!isTimedClip(clip)) return [];
        const sourceEnd = clip.sourceStart + clip.sourceDuration;
        const exact = playedDuration(settings, clip.sourceStart, sourceEnd);
        const duration = Math.max(
          frameDuration(project.fps),
          snapToFrameFloor(exact, project.fps),
        );
        const fadeIn = Math.min(clip.fadeIn, duration);
        const next: Clip = {
          ...clip,
          ...settings,
          duration,
          fadeIn,
          fadeOut: Math.min(clip.fadeOut, duration - fadeIn),
        };
        const following = track.clips.find((other) => other.startTime > clip.startTime);
        const overflow = following ? clipEnd(next) - following.startTime : 0;
        return [{ next, previousEnd: clipEnd(clip), overflow }];
      });

      const push = Math.max(0, ...updates.map((update) => update.overflow));
      const pushFrom = Math.min(...updates.map((update) => update.previousEnd)) - TIME_EPSILON;
      const updatedIds = new Set(updates.map((update) => update.next.id));
      return edit(
        'Prędkość',
        (draft) => {
          for (const { next } of updates) replaceClip(draft, next);
          if (push <= TIME_EPSILON) return;
          for (const track of draft.tracks) {
            if (track.locked) continue;
            for (const clip of track.clips) {
              if (clip.startTime >= pushFrom && !updatedIds.has(clip.id)) {
                clip.startTime = snapToFrame(clip.startTime + push, draft.fps);
              }
            }
          }
        },
        options,
      );
    },

    detachAudio: (clipId) => {
      const { project } = get();
      const location = findClip(project, clipId);
      if (!location || location.track.locked) return null;
      const { clip } = location;
      if (clip.type !== 'video' || clip.linkedClipId) return null;
      const asset = project.mediaAssets.find((candidate) => candidate.id === clip.assetId);
      if (!asset?.hasAudio) return null;

      const { volume, pan } = clip.keyframes;
      const audio: AudioClip = {
        id: createId(),
        type: 'audio',
        trackId: '',
        name: clip.name,
        startTime: clip.startTime,
        duration: clip.duration,
        keyframes: { ...(volume && { volume }), ...(pan && { pan }) },
        linkedClipId: clip.id,
        assetId: clip.assetId,
        sourceStart: clip.sourceStart,
        sourceDuration: clip.sourceDuration,
        speed: clip.speed,
        speedCurve: clip.speedCurve,
        keepPitch: clip.keepPitch,
        reversed: clip.reversed,
        volume: clip.volume,
        muted: clip.muted,
        fadeIn: clip.fadeIn,
        fadeOut: clip.fadeOut,
        pan: clip.pan,
        equalizer: clip.equalizer,
        noiseReduction: clip.noiseReduction,
      };
      // It must stay in sync with the picture, so it takes a track that is free right there.
      const free = project.tracks.findLast(
        (track) =>
          track.type === 'audio' &&
          !track.locked &&
          findFreeOffset(project, [{ ...audio, trackId: track.id }]) === 0,
      );
      const applied = edit('Odłączenie audio', (draft) => {
        const trackId = free?.id ?? insertTrack(draft, 'audio');
        draftTrack(draft, trackId)?.clips.push(castDraft({ ...audio, trackId }));
        replaceClip(draft, { ...clip, muted: true, linkedClipId: audio.id });
      });
      return applied ? audio.id : null;
    },

    unlinkClip: (clipId) =>
      edit('Rozłączenie klipów', (draft) => {
        for (const track of draft.tracks) {
          for (const clip of track.clips) {
            if (clip.linkedClipId && (clip.id === clipId || clip.linkedClipId === clipId)) {
              clip.linkedClipId = null;
            }
          }
        }
      }),

    reverseClip: (clipId, options) => {
      const targets = locate([clipId], options).map(({ clip }) => clip).filter(isTimedClip);
      return edit('Odwrócenie', (draft) => {
        for (const clip of targets) replaceClip(draft, { ...clip, reversed: !clip.reversed });
      });
    },

    setTransition: (clipId, transition, options) =>
      get().updateClip(
        clipId,
        (clip) => {
          if ('transitionIn' in clip) clip.transitionIn = transition;
        },
        options,
      ),

    pasteClips: (clips, time) => {
      const { project } = get();
      const usable = clips.flatMap((clip) => {
        const suits = (track: Track) => !track.locked && isTrackCompatible(track.type, clip);
        const track =
          project.tracks.find((candidate) => candidate.id === clip.trackId && suits(candidate)) ??
          project.tracks.findLast(suits);
        const hasSource =
          !('assetId' in clip) || project.mediaAssets.some((asset) => asset.id === clip.assetId);
        return track && hasSource ? [{ ...clip, trackId: track.id }] : [];
      });
      if (usable.length === 0) return [];
      const shift =
        snapToFrame(time, project.fps) - Math.min(...usable.map((clip) => clip.startTime));
      const newIds = new Map(usable.map((clip) => [clip.id, createId()]));
      const copies = usable.map(
        (clip): Clip => ({
          ...clip,
          id: newIds.get(clip.id) ?? createId(),
          startTime: clip.startTime + shift,
          linkedClipId: (clip.linkedClipId && newIds.get(clip.linkedClipId)) ?? null,
        }),
      );
      const offset = findFreeOffset(project, copies);
      const applied = edit('Wklejenie', (draft) => {
        for (const copy of copies) {
          const startTime = snapToFrame(copy.startTime + offset, project.fps);
          draftTrack(draft, copy.trackId)?.clips.push(castDraft({ ...copy, startTime }));
        }
      });
      return applied ? copies.map((copy) => copy.id) : [];
    },

    addCaptions: (captions, style) => {
      const { project } = get();
      const clips: Clip[] = [];
      let previousEnd = 0;
      for (const caption of captions) {
        const startTime = Math.max(previousEnd, snapToFrame(caption.start, project.fps));
        const end = snapToFrame(caption.end, project.fps);
        if (end - startTime < frameDuration(project.fps) - TIME_EPSILON) continue;
        const clip = createTextClip(caption.text, startTime, end - startTime);
        clip.textStyle = style;
        clip.transform.y = Math.round(project.height * 0.36);
        clips.push(clip);
        previousEnd = end;
      }
      if (clips.length === 0) return 0;
      const applied = edit('Import napisów', (draft) => {
        const trackId = insertTrack(draft, 'text');
        draftTrack(draft, trackId)?.clips.push(
          ...clips.map((clip) => castDraft({ ...clip, trackId })),
        );
      });
      return applied ? clips.length : 0;
    },

    insertStill: (clipId, time, asset, duration) => {
      const { project } = get();
      const location = findClip(project, clipId);
      const at = snapToFrame(time, project.fps);
      if (!location || location.track.locked || location.clip.type !== 'video') return null;
      const { clip, track } = location;
      if (clip.type !== 'video') return null;
      if (at < clip.startTime - TIME_EPSILON || at > clipEnd(clip) + TIME_EPSILON) return null;

      const inside = at > clip.startTime + TIME_EPSILON && at < clipEnd(clip) - TIME_EPSILON;
      const [left, right] = inside ? splitClip(clip, at) : [clip, null];
      const still = createClipFromAsset(asset, at, project.fps);
      if (still.type !== 'image') return null;
      still.trackId = track.id;
      still.duration = snapToFrame(duration, project.fps);
      still.transform = clip.transform;
      still.colorAdjustments = clip.colorAdjustments;
      still.filter = clip.filter;
      still.mask = clip.mask;
      still.chromaKey = clip.chromaKey;
      still.background = clip.background;
      latestAssets.set(asset.id, asset);

      const applied = edit('Stopklatka', (draft) => {
        draft.mediaAssets.push(castDraft(asset));
        const target = draftTrack(draft, track.id);
        if (!target) return;
        for (const other of target.clips) {
          if (other.startTime >= at - TIME_EPSILON) other.startTime += still.duration;
        }
        if (right) {
          replaceClip(draft, left);
          // The sound partner stays whole, so only the left part keeps the link.
          target.clips.push(
            castDraft({ ...right, startTime: at + still.duration, linkedClipId: null }),
          );
        }
        target.clips.push(castDraft(still));
      });
      return applied ? still.id : null;
    },

    addMarker: (time, label) => {
      const marker = createMarker(snapToFrame(Math.max(0, time), get().project.fps), label);
      edit('Nowy marker', (draft) => {
        draft.markers.push(marker);
        draft.markers.sort((a, b) => a.time - b.time);
      });
      return marker.id;
    },

    updateMarker: (markerId, patch, options) =>
      edit(
        'Edycja markera',
        (draft) => {
          const marker = draft.markers.find((candidate) => candidate.id === markerId);
          if (!marker) return;
          Object.assign(marker, patch);
          if (patch.time !== undefined) {
            marker.time = snapToFrame(Math.max(0, patch.time), draft.fps);
            draft.markers.sort((a, b) => a.time - b.time);
          }
        },
        options,
      ),

    removeMarker: (markerId) =>
      edit('Usunięcie markera', (draft) => {
        draft.markers = draft.markers.filter((marker) => marker.id !== markerId);
      }),
  };
});
