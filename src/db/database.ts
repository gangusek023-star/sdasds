import Dexie, { type EntityTable } from 'dexie';
import type { Id, MediaAsset, Project } from '@/types/editor';

type StoredAsset = Omit<MediaAsset, 'objectUrl' | 'thumbnails' | 'waveformPeaks'>;

interface StoredProject extends Omit<Project, 'mediaAssets'> {
  mediaAssets: StoredAsset[];
  cover: Blob | null;
}

interface StoredMedia {
  id: Id;
  projectId: Id;
  blob: Blob;
}

export interface StoredThumbnail {
  time: number;
  width: number;
  height: number;
  blob: Blob;
}

interface StoredDerived {
  id: Id;
  projectId: Id;
  thumbnails: StoredThumbnail[] | null;
  peaks: Float32Array | null;
}

class EditorDatabase extends Dexie {
  projects!: EntityTable<StoredProject, 'id'>;
  media!: EntityTable<StoredMedia, 'id'>;
  derived!: EntityTable<StoredDerived, 'id'>;

  constructor() {
    super('video-editor');
    this.version(1).stores({
      projects: 'id, updatedAt',
      media: 'id, projectId',
      derived: 'id, projectId',
    });
  }
}

const db = new EditorDatabase();

export interface ProjectSummary {
  id: Id;
  name: string;
  duration: number;
  width: number;
  height: number;
  updatedAt: number;
  cover: Blob | null;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const projects = await db.projects.orderBy('updatedAt').reverse().toArray();
  return projects.map(({ id, name, duration, width, height, updatedAt, cover }) => ({
    id,
    name,
    duration,
    width,
    height,
    updatedAt,
    cover,
  }));
}

export async function saveProject(project: Project, cover: Blob | null): Promise<void> {
  const mediaAssets = project.mediaAssets.map(
    ({ objectUrl: _url, thumbnails: _thumbnails, waveformPeaks: _peaks, ...asset }) => asset,
  );
  await db.projects.put({ ...project, mediaAssets, cover });
}

export async function deleteProject(projectId: Id): Promise<void> {
  await db.transaction('rw', db.projects, db.media, db.derived, async () => {
    await db.projects.delete(projectId);
    await db.media.where({ projectId }).delete();
    await db.derived.where({ projectId }).delete();
  });
}

export const saveMediaBlob = (projectId: Id, id: Id, blob: Blob): Promise<unknown> =>
  db.media.put({ id, projectId, blob });

export const loadMediaBlob = async (id: Id): Promise<Blob | null> =>
  (await db.media.get(id))?.blob ?? null;

export async function saveDerived(
  projectId: Id,
  id: Id,
  patch: Partial<Pick<StoredDerived, 'thumbnails' | 'peaks'>>,
): Promise<void> {
  await db.transaction('rw', db.derived, async () => {
    const existing = await db.derived.get(id);
    await db.derived.put({ thumbnails: null, peaks: null, ...existing, id, projectId, ...patch });
  });
}

export interface LoadedProject {
  project: Project;
  /** Source files that are still available. */
  blobs: Map<Id, Blob>;
}

export async function loadProject(projectId: Id): Promise<LoadedProject | null> {
  const stored = await db.projects.get(projectId);
  if (!stored) return null;
  const { cover: _cover, mediaAssets: storedAssets, ...rest } = stored;

  // Files of assets deleted in an earlier session: their undo history is gone, so they can go too.
  const known = new Set(storedAssets.map((asset) => asset.id));
  const ids = await db.media.where({ projectId }).primaryKeys();
  const orphans = ids.filter((id) => !known.has(id));
  await Promise.all([db.media.bulkDelete(orphans), db.derived.bulkDelete(orphans)]);

  const blobs = new Map<Id, Blob>();
  const mediaAssets = await Promise.all(
    storedAssets.map(async (asset): Promise<MediaAsset> => {
      const [blob, derived] = await Promise.all([loadMediaBlob(asset.id), db.derived.get(asset.id)]);
      if (blob) blobs.set(asset.id, blob);
      return {
        ...asset,
        objectUrl: blob ? URL.createObjectURL(blob) : null,
        thumbnails: (derived?.thumbnails ?? []).map(({ blob: image, ...thumbnail }) => ({
          ...thumbnail,
          objectUrl: URL.createObjectURL(image),
        })),
        waveformPeaks: derived?.peaks ?? null,
      };
    }),
  );
  return { project: { ...rest, mediaAssets }, blobs };
}
