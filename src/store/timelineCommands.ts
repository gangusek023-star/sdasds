/** Editing commands shared by the toolbar, the context menu and keyboard shortcuts. */
import { saveDerived, saveMediaBlob } from '@/db/database';
import { clampedSourceTime } from '@/engine/scene';
import { createVideoElement, seekTo, setMediaBlob } from '@/engine/mediaFiles';
import type { Clip, Id, MediaAsset } from '@/types/editor';
import { clipEnd, findClip } from '@/utils/clips';
import { createId } from '@/utils/factories';
import { useEditorUIStore } from './useEditorUIStore';
import { useProjectStore } from './useProjectStore';

const ui = () => useEditorUIStore.getState();
const store = () => useProjectStore.getState();
const linkOptions = () => ({ linked: ui().linkedSelection });

/** Selected clips, or every clip under the playhead when none is selected. */
export function splitAtPlayhead(): void {
  const { selectedClipIds, playhead } = ui();
  const ids =
    selectedClipIds.length > 0
      ? selectedClipIds
      : store().project.tracks.flatMap((track) => track.clips.map((clip) => clip.id));
  const created = store().splitClips(ids, playhead, linkOptions());
  if (created.length === 0) ui().notify('Ustaw znacznik czasu wewnątrz klipu, aby go podzielić.');
  else if (selectedClipIds.length > 0) ui().selectClips(created.slice(0, 1));
}

export const deleteSelection = (ripple = false): void => {
  store().removeClips(ui().selectedClipIds, { ...linkOptions(), ripple });
};

export function duplicateSelection(): void {
  const copies = store().duplicateClips(ui().selectedClipIds, linkOptions());
  if (copies.length > 0) ui().selectClips(copies);
}

export function copySelection(): void {
  const { project } = store();
  const ids = new Set(ui().selectedClipIds);
  if (ui().linkedSelection) {
    for (const id of [...ids]) {
      const partner = findClip(project, id)?.clip.linkedClipId;
      if (partner) ids.add(partner);
    }
  }
  const clips = [...ids].flatMap((id): Clip[] => {
    const clip = findClip(project, id)?.clip;
    return clip ? [clip] : [];
  });
  if (clips.length > 0) ui().setClipboard(clips);
}

export function pasteAtPlayhead(): void {
  const pasted = store().pasteClips(ui().clipboard, ui().playhead);
  if (pasted.length > 0) ui().selectClips(pasted);
}

export function detachAudio(clipId: Id): void {
  if (!store().detachAudio(clipId)) ui().notify('Ten klip nie ma dźwięku do odłączenia.');
}

export function stepFrames(count: number): void {
  ui().pause();
  const { project } = store();
  const frame = Math.round(ui().playhead * project.fps) + count;
  ui().setPlayhead(Math.min(project.duration, Math.max(0, frame) / project.fps));
}

const STILL_SECONDS = 3;

export async function freezeFrame(clipId: Id): Promise<void> {
  const { project } = store();
  const clip = findClip(project, clipId)?.clip;
  const source =
    clip?.type === 'video' && project.mediaAssets.find((asset) => asset.id === clip.assetId);
  const time = ui().playhead;
  if (!clip || !source || !source.objectUrl || time < clip.startTime || time > clipEnd(clip)) {
    ui().notify('Ustaw znacznik czasu na klipie wideo, z którego ma powstać stopklatka.');
    return;
  }
  const video = await createVideoElement(source.objectUrl);
  await seekTo(video, clampedSourceTime(clip, source, time) + 0.001);
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d')?.drawImage(video, 0, 0);
  video.removeAttribute('src');
  video.load();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    ui().notify('Nie udało się pobrać klatki.');
    return;
  }
  const objectUrl = URL.createObjectURL(blob);
  const asset: MediaAsset = {
    id: createId(),
    name: `Stopklatka ${source.name}`,
    type: 'image',
    objectUrl,
    duration: 0,
    width: canvas.width,
    height: canvas.height,
    fps: null,
    hasAudio: false,
    fileSize: blob.size,
    mimeType: 'image/png',
    thumbnails: [{ time: 0, width: canvas.width, height: canvas.height, objectUrl }],
    waveformPeaks: null,
    createdAt: Date.now(),
  };
  setMediaBlob(asset.id, blob);
  const still = store().insertStill(clipId, time, asset, STILL_SECONDS);
  if (!still) {
    ui().notify('Nie udało się wstawić stopklatki na tej ścieżce.');
    return;
  }
  ui().selectClips([still]);
  await saveMediaBlob(project.id, asset.id, blob);
  await saveDerived(project.id, asset.id, {
    thumbnails: [{ time: 0, width: canvas.width, height: canvas.height, blob }],
  });
}
