import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditorUIStore } from '@/store/useEditorUIStore';
import { GROUP_WINDOW_MS, HISTORY_LIMIT, useHistoryStore } from '@/store/useHistoryStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { Clip, MediaAsset, TimedClip } from '@/types/editor';
import { clipEnd, findClip, isTimedClip, sourceTimeAt } from '@/utils/clips';
import { createTextClip } from '@/utils/factories';

const store = () => useProjectStore.getState();
const history = () => useHistoryStore.getState();

const clip = (id: string): Clip => {
  const location = findClip(store().project, id);
  if (!location) throw new Error(`No clip ${id}`);
  return location.clip;
};
const timed = (id: string): TimedClip => {
  const found = clip(id);
  if (!isTimedClip(found)) throw new Error(`Clip ${id} has no source`);
  return found;
};
const track = (type: string) => store().project.tracks.find((item) => item.type === type)!;

const asset = (id: string, duration = 10): MediaAsset => ({
  id,
  name: `${id}.mp4`,
  type: 'video',
  objectUrl: null,
  duration,
  width: 1920,
  height: 1080,
  fps: 30,
  hasAudio: true,
  fileSize: 1,
  mimeType: 'video/mp4',
  thumbnails: [],
  waveformPeaks: null,
  createdAt: 0,
});

const add = (start: number, duration = 10): string => {
  const id = `asset-${start}-${duration}`;
  store().addAssets([asset(id, duration)]);
  return store().addClipFromAsset(id, start)!;
};

beforeEach(() => {
  vi.useRealTimers();
  store().newProject();
});

describe('history', () => {
  it('undoes and redoes to the same content', () => {
    const before = store().project;
    const id = add(0);
    const after = store().project;
    store().undo();
    store().undo();
    expect(store().project).toBe(before);
    store().redo();
    store().redo();
    expect(store().project.tracks).toEqual(after.tracks);
    expect(clip(id).duration).toBe(10);
  });

  it('groups rapid changes and separates them after a pause', () => {
    vi.useFakeTimers();
    const rename = (name: string) => store().updateProject({ name }, { groupKey: 'name' });
    rename('A');
    rename('AB');
    rename('ABC');
    expect(history().past).toHaveLength(1);
    vi.advanceTimersByTime(GROUP_WINDOW_MS + 1);
    rename('ABCD');
    expect(history().past).toHaveLength(2);
    store().undo();
    expect(store().project.name).toBe('ABC');
    store().undo();
    expect(store().project.name).toBe('Nowy projekt');
  });

  it('does not merge into a group after undo', () => {
    store().updateProject({ name: 'A' }, { groupKey: 'name' });
    store().undo();
    store().updateProject({ name: 'B' }, { groupKey: 'name' });
    store().undo();
    expect(store().project.name).toBe('Nowy projekt');
  });

  it('keeps at most the configured number of steps', () => {
    for (let i = 0; i < HISTORY_LIMIT + 20; i += 1) store().updateProject({ name: `P${i}` });
    expect(history().past).toHaveLength(HISTORY_LIMIT);
  });

  it('ignores edits that change nothing', () => {
    expect(store().updateProject({ name: store().project.name })).toBe(false);
    expect(history().past).toHaveLength(0);
  });

  it('records a gesture as one step and can cancel it', () => {
    const id = add(0);
    const steps = history().past.length;
    const drag = (time: number) =>
      store().moveClips([{ clipId: id, trackId: clip(id).trackId, startTime: time }]);

    store().beginTransaction('Przesunięcie');
    for (const time of [1, 2, 3]) drag(time);
    store().commitTransaction();
    expect(history().past).toHaveLength(steps + 1);

    store().beginTransaction('Przesunięcie');
    drag(8);
    store().cancelTransaction();
    expect(clip(id).startTime).toBe(3);

    store().undo();
    expect(clip(id).startTime).toBe(0);
  });

  it('keeps background results through undo and redo', () => {
    store().addAssets([asset('a')]);
    store().undo();
    const peaks = new Float32Array([0.5, 1]);
    store().updateAsset('a', { waveformPeaks: peaks });
    store().redo();
    expect(store().project.mediaAssets[0]?.waveformPeaks).toBe(peaks);
  });

  it('does not create a step when only background work ran during a gesture', () => {
    store().addAssets([asset('a')]);
    const steps = history().past.length;
    store().beginTransaction('Przesunięcie');
    store().updateAsset('a', { fps: 25 });
    store().commitTransaction();
    expect(history().past).toHaveLength(steps);
  });
});

describe('clips', () => {
  it('places a new clip in the first free gap and tracks the duration', () => {
    const first = add(0);
    const second = add(4, 2);
    expect(clip(second).startTime).toBe(clipEnd(clip(first)));
    expect(store().project.duration).toBe(12);
  });

  it('rejects overlaps, incompatible and locked tracks', () => {
    const first = add(0);
    const second = add(10, 5);
    const snapshot = store().project;
    const videoId = clip(first).trackId;
    const move = (trackId: string, startTime: number) =>
      store().moveClips([{ clipId: second, trackId, startTime }]);
    expect(move(videoId, 3)).toBe(false);
    expect(move(track('audio').id, 0)).toBe(false);
    expect(store().project).toBe(snapshot);

    store().updateTrack(videoId, { locked: true });
    expect(move(videoId, 20)).toBe(false);
    expect(store().removeClips([first])).toBe(false);
    expect(store().splitClips([first], 5)).toEqual([]);
  });

  it('moves between tracks', () => {
    const id = add(0);
    const overlay = store().addTrack('overlay');
    expect(store().moveClips([{ clipId: id, trackId: overlay, startTime: 2 }])).toBe(true);
    expect(findClip(store().project, id)?.track.id).toBe(overlay);
    expect(clip(id)).toMatchObject({ trackId: overlay, startTime: 2 });
  });

  it('creates a track when a clip has nowhere to go', () => {
    const id = store().addClip(createTextClip('Tytuł', 1));
    expect(findClip(store().project, id!)?.track.type).toBe('text');
  });

  it('limits trimming by source, neighbour and one frame', () => {
    const first = add(0);
    const second = add(10);
    store().trimClipEdge(first, 'end', 4);
    expect(timed(first)).toMatchObject({ duration: 4, sourceStart: 0, sourceDuration: 4 });
    store().trimClipEdge(second, 'start', 12);
    expect(timed(second)).toMatchObject({ startTime: 12, sourceStart: 2, sourceDuration: 8 });
    store().trimClipEdge(second, 'start', 0);
    expect(timed(second)).toMatchObject({ startTime: 10, sourceStart: 0 });
    store().trimClipEdge(first, 'end', 99);
    expect(clip(first).duration).toBe(10);
    store().trimClipEdge(first, 'end', -5);
    expect(clip(first).duration).toBeCloseTo(1 / 30, 9);
    expect(store().trimClipEdge(first, 'end', -5)).toBe(false);
  });

  it.each([
    ['plain', false, []],
    ['reversed', true, []],
    ['ramped', false, [0.5, 4]],
    ['ramped and reversed', true, [0.5, 4]],
  ])('split keeps every source moment in place: %s', (_name, reversed, speeds) => {
    const id = add(0);
    store().updateClip(id, (draft) => {
      if (draft.type === 'video') {
        draft.reversed = reversed;
        draft.fadeIn = 1;
        draft.fadeOut = 1;
        draft.keyframes.opacity = [
          { id: 'k0', time: 0, value: 0, easing: 'easeInOut' },
          { id: 'k1', time: 3, value: 1, easing: 'linear' },
        ];
      }
    });
    if (speeds.length > 0) {
      store().setClipSpeed(id, {
        speedCurve: speeds.map((speed, index) => ({
          id: String(index),
          sourceTime: index * 10,
          speed,
          bezierControls: [0.4, 0, 0.6, 1],
        })),
      });
    }
    const original = timed(id);
    const [rightId] = store().splitClips([id], 2);
    const left = timed(id);
    const right = timed(rightId!);
    expect(left.duration + right.duration).toBeCloseTo(original.duration, 9);
    for (let time = 0; time < original.duration; time += 0.21) {
      const part = time < 2 ? left : right;
      expect(sourceTimeAt(part, time - part.startTime)).toBeCloseTo(sourceTimeAt(original, time), 6);
    }
    expect([left.fadeIn, left.fadeOut, right.fadeIn, right.fadeOut]).toEqual([1, 0, 0, 1]);
    expect(right.keyframes.opacity?.map((frame) => frame.time)).toEqual([-2, 1]);
  });

  it('does not split at or outside the edges', () => {
    const id = add(0);
    for (const time of [0, 10, 15]) expect(store().splitClips([id], time)).toEqual([]);
  });

  it('closes gaps on ripple delete', () => {
    const ids = [add(0, 3), add(3, 4), add(7, 5)] as const;
    store().removeClips([ids[1]], { ripple: true });
    expect(clip(ids[2]).startTime).toBe(3);
    expect(store().project.duration).toBe(8);
  });

  it('pushes later clips when slowing down', () => {
    const first = add(0);
    const second = add(10);
    store().setClipSpeed(first, { speed: 0.5 });
    expect(clip(first).duration).toBe(20);
    expect(clip(second).startTime).toBe(20);
    store().setClipSpeed(first, { speed: 500 });
    expect(timed(first).speed).toBe(10);
  });

  it('keeps touching clips touching when fps changes', () => {
    const id = add(0);
    const [middle] = store().splitClips([id], 101 / 30);
    const [last] = store().splitClips([middle!], 102 / 30);
    store().updateProject({ fps: 24 });
    const [a, b, c] = [clip(id), clip(middle!), clip(last!)];
    expect(b.startTime).toBeCloseTo(clipEnd(a), 9);
    expect(c.startTime).toBeCloseTo(clipEnd(b), 9);
    for (const item of [a, b, c]) {
      expect((item.startTime * 24) % 1).toBeCloseTo(0, 6);
      expect(item.duration * 24).toBeGreaterThanOrEqual(1 - 1e-6);
    }
  });

  it('removes clips together with their asset and restores both', () => {
    const id = add(0);
    store().removeAsset('asset-0-10');
    expect(findClip(store().project, id)).toBeNull();
    store().undo();
    expect(clip(id)).toBeDefined();
    expect(store().project.mediaAssets).toHaveLength(1);
  });
});

describe('linked clips', () => {
  it('detaches audio and edits both parts together', () => {
    const video = add(0);
    const audio = store().detachAudio(video)!;
    expect(timed(video).muted).toBe(true);
    expect(timed(audio).muted).toBe(false);
    expect(store().detachAudio(video)).toBeNull();

    store().moveClips([{ clipId: video, trackId: clip(video).trackId, startTime: 2 }]);
    expect(clip(audio).startTime).toBe(2);
    store().trimClipEdge(audio, 'end', 8);
    expect(clip(video).duration).toBe(6);

    const right = store().splitClips([video], 5);
    expect(right).toHaveLength(2);
    expect(clip(right[0]!).linkedClipId).toBe(right[1]);
    expect(clip(right[1]!).linkedClipId).toBe(right[0]);
    expect(clip(video).linkedClipId).toBe(audio);
  });

  it('copies the link on duplicate and clears it on a single delete', () => {
    const video = add(0);
    const audio = store().detachAudio(video)!;
    const copies = store().duplicateClips([video]);
    expect(copies).toHaveLength(2);
    expect(clip(copies[0]!).linkedClipId).toBe(copies[1]);
    expect(clip(copies[0]!).startTime).toBe(10);
    store().removeClips([audio], { linked: false });
    expect(clip(video).linkedClipId).toBeNull();
  });
});

describe('tracks and selection', () => {
  it('keeps order equal to index and protects the last video track', () => {
    store().addTrack('audio');
    store().addTrack('text');
    expect(store().project.tracks.map((item) => item.type)).toEqual([
      'audio',
      'audio',
      'video',
      'text',
    ]);
    store().moveTrack(track('text').id, 0);
    expect(store().project.tracks.map((item) => item.order)).toEqual([0, 1, 2, 3]);
    expect(track('text').order).toBe(0);
    expect(store().removeTrack(track('video').id)).toBe(false);
  });

  it('drops vanished clips from the selection', () => {
    const id = add(0);
    useEditorUIStore.getState().selectClips([id]);
    store().undo();
    expect(useEditorUIStore.getState().selectedClipIds).toEqual([]);
  });

  it('sorts and snaps markers', () => {
    store().addMarker(5, 'B');
    store().addMarker(1.01, 'A');
    expect(store().project.markers.map((marker) => marker.label)).toEqual(['A', 'B']);
    expect(store().project.markers[0]?.time).toBe(1);
  });
});
