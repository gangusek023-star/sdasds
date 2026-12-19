import { create } from 'zustand';
import type { Clip, Id, VisualClip } from '@/types/editor';
import { clamp } from '@/utils/time';
import { useProjectStore } from './useProjectStore';

export type AssetTab =
  | 'media'
  | 'audio'
  | 'text'
  | 'captions'
  | 'stickers'
  | 'effects'
  | 'transitions'
  | 'filters';
export type InspectorTab =
  | 'content'
  | 'basic'
  | 'speed'
  | 'color'
  | 'mask'
  | 'cutout'
  | 'animation'
  | 'audio'
  | 'effects';
export type TimelineTool = 'select' | 'blade';
export type ModalName = 'export' | 'shortcuts' | 'montage';
/** Panel that slides over the timeline on a phone. */
export type Sheet = 'assets' | 'inspector' | null;
export type PreviewZoom = 'fit' | 0.5 | 1 | 2;
export type PreviewQuality = 1 | 0.5 | 0.25;

/** Timeline scale in CSS pixels per second. */
export const MIN_TIMELINE_SCALE = 2;
export const MAX_TIMELINE_SCALE = 1200;

/** View state: never saved with the project and never part of undo. */
interface EditorUIState {
  playhead: number;
  isPlaying: boolean;
  /** Negative plays backwards (J/K/L). */
  playbackRate: number;
  tool: TimelineTool;
  snapping: boolean;
  linkedSelection: boolean;
  /** Clip waiting for a chroma key colour picked from the picture. */
  colorPickClipId: Id | null;
  clipboard: Clip[];
  copiedLook: VisualClip | null;
  sheet: Sheet;
  /** Shown instead of the playhead position, e.g. the edge being trimmed. */
  previewTime: number | null;
  timelineScale: number;
  previewZoom: PreviewZoom;
  previewQuality: PreviewQuality;
  selectedClipIds: Id[];
  assetTab: AssetTab;
  inspectorTab: InspectorTab;
  importing: boolean;
  modal: ModalName | null;
  /** Short message shown at the bottom of the screen. */
  notice: { id: number; text: string } | null;

  setPlayhead: (time: number) => void;
  play: (rate?: number) => void;
  pause: () => void;
  setTool: (tool: TimelineTool) => void;
  toggleSnapping: () => void;
  toggleLinkedSelection: () => void;
  setColorPickClip: (clipId: Id | null) => void;
  setClipboard: (clips: Clip[]) => void;
  setCopiedLook: (clip: VisualClip) => void;
  setSheet: (sheet: Sheet) => void;
  setPreviewTime: (time: number | null) => void;
  setTimelineScale: (pixelsPerSecond: number) => void;
  setPreviewZoom: (zoom: PreviewZoom) => void;
  setPreviewQuality: (quality: PreviewQuality) => void;
  selectClips: (clipIds: Id[]) => void;
  toggleClipSelection: (clipId: Id) => void;
  clearSelection: () => void;
  setAssetTab: (tab: AssetTab) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  setImporting: (importing: boolean) => void;
  openModal: (modal: ModalName) => void;
  closeModal: () => void;
  notify: (text: string) => void;
  dismissNotice: () => void;
}

export const useEditorUIStore = create<EditorUIState>()((set) => ({
  playhead: 0,
  isPlaying: false,
  playbackRate: 1,
  tool: 'select',
  snapping: true,
  linkedSelection: true,
  colorPickClipId: null,
  clipboard: [],
  copiedLook: null,
  sheet: null,
  previewTime: null,
  timelineScale: 60,
  previewZoom: 'fit',
  previewQuality: 1,
  selectedClipIds: [],
  assetTab: 'media',
  inspectorTab: 'basic',
  importing: false,
  modal: null,
  notice: null,

  setPlayhead: (time) => set({ playhead: Math.max(0, time) }),
  play: (rate = 1) => set({ isPlaying: true, playbackRate: rate }),
  pause: () => set({ isPlaying: false, playbackRate: 1 }),
  setTool: (tool) => set({ tool }),
  toggleSnapping: () => set((state) => ({ snapping: !state.snapping })),
  toggleLinkedSelection: () => set((state) => ({ linkedSelection: !state.linkedSelection })),
  setColorPickClip: (colorPickClipId) => set({ colorPickClipId }),
  setClipboard: (clipboard) => set({ clipboard }),
  setCopiedLook: (copiedLook) => set({ copiedLook }),
  setSheet: (sheet) => set({ sheet }),
  setPreviewTime: (previewTime) => set({ previewTime }),
  setTimelineScale: (pixelsPerSecond) =>
    set({ timelineScale: clamp(pixelsPerSecond, MIN_TIMELINE_SCALE, MAX_TIMELINE_SCALE) }),
  setPreviewZoom: (previewZoom) => set({ previewZoom }),
  setPreviewQuality: (previewQuality) => set({ previewQuality }),
  selectClips: (clipIds) => set({ selectedClipIds: [...new Set(clipIds)] }),
  toggleClipSelection: (clipId) =>
    set(({ selectedClipIds }) => ({
      selectedClipIds: selectedClipIds.includes(clipId)
        ? selectedClipIds.filter((id) => id !== clipId)
        : [...selectedClipIds, clipId],
    })),
  clearSelection: () => set({ selectedClipIds: [] }),
  setAssetTab: (assetTab) => set({ assetTab }),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  setImporting: (importing) => set({ importing }),
  openModal: (modal) => set({ modal }),
  closeModal: () => set({ modal: null }),
  notify: (text) => set((state) => ({ notice: { id: (state.notice?.id ?? 0) + 1, text } })),
  dismissNotice: () => set({ notice: null }),
}));

// Clips also disappear through undo or project change, so the selection follows the project.
useProjectStore.subscribe(({ project }, previous) => {
  if (project.id !== previous.project.id) {
    useEditorUIStore.setState({
      playhead: 0,
      isPlaying: false,
      playbackRate: 1,
      selectedClipIds: [],
      colorPickClipId: null,
      clipboard: [],
      copiedLook: null,
      previewTime: null,
    });
    return;
  }
  if (project.tracks === previous.project.tracks) return;
  const { selectedClipIds } = useEditorUIStore.getState();
  if (selectedClipIds.length === 0) return;
  const existing = new Set(project.tracks.flatMap((track) => track.clips.map((clip) => clip.id)));
  const remaining = selectedClipIds.filter((id) => existing.has(id));
  if (remaining.length !== selectedClipIds.length) {
    useEditorUIStore.setState({ selectedClipIds: remaining });
  }
});
