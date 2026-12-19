/** Small pictures of every effect, filter and transition, drawn by the real renderer. */
import type { EffectType, FilterPreset, ImageClip, MediaAsset, Project, TransitionType } from '@/types/editor';
import { createClipFromAsset, createEffect, createProject } from '@/utils/factories';
import { CanvasRenderer } from './CanvasRenderer';
import { EFFECT_INDEX, TRANSITION_INDEX } from './WebGLShaders';
import { FILTER_PRESETS } from './scene';

const WIDTH = 192;
const HEIGHT = 108;

function drawSample(night: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const sky = context.createLinearGradient(0, 0, 0, HEIGHT);
  sky.addColorStop(0, night ? '#1b1464' : '#3fa7ff');
  sky.addColorStop(1, night ? '#8e3b8c' : '#ffd9a0');
  context.fillStyle = sky;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = night ? '#f4f1de' : '#fff3b0';
  context.beginPath();
  context.arc(night ? 50 : 140, 32, 14, 0, Math.PI * 2);
  context.fill();
  for (const [color, x, y, spread] of [
    [night ? '#3d2c6b' : '#5f8f6b', 55, 42, 70],
    [night ? '#2a1f4d' : '#3e6f52', 130, 54, 64],
    [night ? '#1a1333' : '#e07a5f', 88, 78, 130],
  ] as const) {
    context.fillStyle = color;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + spread, HEIGHT);
    context.lineTo(x - spread, HEIGHT);
    context.fill();
  }
  return canvas;
}

export type PreviewKey = `effect:${EffectType}` | `filter:${FilterPreset}` | `transition:${TransitionType}`;

function render(): Map<PreviewKey, string> {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const renderer = new CanvasRenderer(canvas);
  const samples = [drawSample(false), drawSample(true)];
  const asset = (id: string): MediaAsset => ({
    id,
    name: id,
    type: 'image',
    objectUrl: null,
    duration: 0,
    width: WIDTH,
    height: HEIGHT,
    fps: null,
    hasAudio: false,
    fileSize: 0,
    mimeType: 'image/png',
    thumbnails: [],
    waveformPeaks: null,
    createdAt: 0,
  });
  const assets = [asset('0'), asset('1')];
  const image = (index: number, startTime: number): ImageClip => {
    const clip = createClipFromAsset(assets[index]!, startTime, 30);
    if (clip.type !== 'image') throw new Error('Oczekiwano obrazu.');
    return { ...clip, id: `sample-${index}`, duration: 2 };
  };
  const draw = (clips: ImageClip[], time: number): string => {
    const project: Project = createProject({ width: WIDTH, height: HEIGHT });
    project.mediaAssets = assets;
    for (const track of project.tracks) if (track.type === 'video') track.clips = clips;
    renderer.render(project, time, (_clip, source) => {
      const picture = samples[Number(source.id)];
      return picture ? { image: picture, version: source.id } : null;
    });
    return canvas.toDataURL('image/jpeg', 0.8);
  };

  const previews = new Map<PreviewKey, string>();
  for (const type of ['blur', ...Object.keys(EFFECT_INDEX)] as EffectType[]) {
    previews.set(`effect:${type}`, draw([{ ...image(0, 0), effects: [{ ...createEffect(type), intensity: 0.8 }] }], 0.78));
  }
  for (const preset of Object.keys(FILTER_PRESETS) as FilterPreset[]) {
    previews.set(`filter:${preset}`, draw([{ ...image(0, 0), filter: { preset, intensity: 1 } }], 0.5));
  }
  for (const type of Object.keys(TRANSITION_INDEX) as TransitionType[]) {
    const second = { ...image(1, 2), transitionIn: { id: type, type, duration: 2 } };
    previews.set(`transition:${type}`, draw([image(0, 0), second], 1.85));
  }
  renderer.dispose();
  return previews;
}

let cache: Map<PreviewKey, string> | null = null;

export const getPreviews = (): Map<PreviewKey, string> => (cache ??= render());
