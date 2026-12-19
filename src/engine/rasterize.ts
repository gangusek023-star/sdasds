/** Draws text and shapes to 2D canvases that the WebGL renderer uses as textures. */
import type { ShapeClip, TextClip, TextStyle } from '@/types/editor';
import { clamp } from '@/utils/time';

export interface Raster {
  canvas: HTMLCanvasElement;
  /** Size in project pixels. */
  width: number;
  height: number;
  key: string;
}

const MAX_TEXTURE_SIDE = 4096;
const CACHE_SIZE = 60;
const cache = new Map<string, Raster>();

function cached(key: string, create: () => Raster): Raster {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const raster = create();
  cache.set(key, raster);
  if (cache.size > CACHE_SIZE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return raster;
}

/** Text drawn before its web font arrived must not stay cached. */
export const clearRasterCache = (): void => cache.clear();

function createCanvas(width: number, height: number, requestedScale: number) {
  const scale = Math.min(requestedScale, MAX_TEXTURE_SIDE / Math.max(width, height, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width * scale));
  canvas.height = Math.max(1, Math.ceil(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Przeglądarka nie udostępnia Canvas 2D.');
  context.scale(canvas.width / width, canvas.height / height);
  return { canvas, context };
}

const withAlpha = (hex: string, alpha: number): string =>
  `${hex.slice(0, 7)}${Math.round(clamp(alpha, 0, 1) * 255)
    .toString(16)
    .padStart(2, '0')}`;

export const fontOf = (style: TextStyle): string =>
  `${style.italic ? 'italic ' : ''}${style.fontWeight} ${style.fontSize}px "${style.fontFamily}", system-ui, sans-serif`;

const measureContext = document.createElement('canvas').getContext('2d');

/** `reveal` 0..1 shows only the first part of the text without moving the rest. */
export function rasterizeText(clip: TextClip, scale: number, reveal: number): Raster {
  const style = clip.textStyle;
  const text = style.uppercase ? clip.text.toLocaleUpperCase('pl') : clip.text;
  const characters = [...text];
  const visible = Math.round(characters.length * reveal);
  const scaleStep = Math.ceil(scale * 4) / 4;
  const key = `t|${scaleStep}|${visible}|${text}|${JSON.stringify(style)}`;

  return cached(key, () => {
    if (!measureContext) throw new Error('Przeglądarka nie udostępnia Canvas 2D.');
    const lines = text.split('\n');
    const prepare = (context: CanvasRenderingContext2D) => {
      context.font = fontOf(style);
      context.letterSpacing = `${style.letterSpacing}px`;
      context.textBaseline = 'alphabetic';
    };
    prepare(measureContext);
    const lineWidths = lines.map((line) => measureContext.measureText(line).width);
    const textWidth = Math.max(style.fontSize * 0.3, ...lineWidths);
    const lineHeight = style.fontSize * style.lineHeight;
    const textHeight = lineHeight * lines.length;

    const background = style.background.enabled ? style.background.padding : 0;
    const shadow = style.shadow.enabled
      ? style.shadow.blur + Math.max(Math.abs(style.shadow.offsetX), Math.abs(style.shadow.offsetY))
      : 0;
    const margin =
      Math.ceil(Math.max(background, (style.stroke.enabled ? style.stroke.width : 0) + shadow)) +
      Math.ceil(style.fontSize * 0.12);
    const width = textWidth + margin * 2;
    const height = textHeight + margin * 2;
    const { canvas, context } = createCanvas(width, height, scaleStep);

    if (style.background.enabled) {
      const { padding, borderRadius, color, opacity } = style.background;
      context.fillStyle = withAlpha(color, opacity);
      context.beginPath();
      context.roundRect(
        margin - padding,
        margin - padding,
        textWidth + padding * 2,
        textHeight + padding * 2,
        borderRadius,
      );
      context.fill();
    }

    prepare(context);
    context.lineJoin = 'round';
    let remaining = visible;
    for (const [index, line] of lines.entries()) {
      const shown = [...line].slice(0, Math.max(0, remaining)).join('');
      remaining -= [...line].length + 1;
      if (!shown) continue;
      const free = textWidth - (lineWidths[index] ?? 0);
      const x = margin + (style.align === 'center' ? free / 2 : style.align === 'right' ? free : 0);
      const y = margin + lineHeight * index + lineHeight / 2 + style.fontSize * 0.35;

      const pixelScale = canvas.width / width;
      const setShadow = (enabled: boolean) => {
        // Shadow geometry ignores the context transform, so it is scaled by hand.
        context.shadowColor = enabled
          ? withAlpha(style.shadow.color, style.shadow.opacity)
          : 'transparent';
        context.shadowBlur = enabled ? style.shadow.blur * pixelScale : 0;
        context.shadowOffsetX = enabled ? style.shadow.offsetX * pixelScale : 0;
        context.shadowOffsetY = enabled ? style.shadow.offsetY * pixelScale : 0;
      };
      setShadow(style.shadow.enabled);
      if (style.stroke.enabled && style.stroke.width > 0) {
        context.strokeStyle = style.stroke.color;
        context.lineWidth = style.stroke.width * 2;
        context.strokeText(shown, x, y);
        setShadow(false);
      }
      context.fillStyle = style.color;
      context.fillText(shown, x, y);
      if (style.underline) {
        const underlineWidth = context.measureText(shown).width;
        context.fillRect(x, y + style.fontSize * 0.1, underlineWidth, style.fontSize * 0.06);
      }
    }
    return { canvas, width, height, key };
  });
}

export function rasterizeShape(clip: ShapeClip, scale: number): Raster {
  const { shape } = clip;
  const scaleStep = Math.ceil(scale * 4) / 4;
  const key = `s|${scaleStep}|${JSON.stringify(shape)}`;
  return cached(key, () => {
    const margin = shape.strokeWidth / 2 + 1;
    const width = shape.width + margin * 2;
    const height = shape.height + margin * 2;
    const { canvas, context } = createCanvas(width, height, scaleStep);
    context.translate(margin, margin);
    context.fillStyle = shape.fill;
    context.strokeStyle = shape.stroke;
    context.lineWidth = shape.strokeWidth;
    context.lineJoin = 'round';
    const { source } = shape;
    const w = shape.width;
    const h = shape.height;
    const path = new Path2D();
    switch (source.kind) {
      case 'rectangle':
        path.roundRect(0, 0, w, h, source.borderRadius);
        break;
      case 'circle':
        path.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        break;
      case 'arrow':
        path.moveTo(0, h * 0.32);
        path.lineTo(w * 0.6, h * 0.32);
        path.lineTo(w * 0.6, 0);
        path.lineTo(w, h / 2);
        path.lineTo(w * 0.6, h);
        path.lineTo(w * 0.6, h * 0.68);
        path.lineTo(0, h * 0.68);
        path.closePath();
        break;
      case 'frame': {
        const thickness = Math.min(source.thickness, w / 2, h / 2);
        path.rect(0, 0, w, h);
        path.rect(thickness, thickness, w - thickness * 2, h - thickness * 2);
        break;
      }
      case 'path':
        path.addPath(
          new Path2D(source.path),
          new DOMMatrix().scale(w / source.viewBox, h / source.viewBox),
        );
        break;
      case 'emoji': {
        const size = Math.min(w, h) * 0.8;
        context.font = `${size}px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(source.character, w / 2, h / 2 + size * 0.06);
        return { canvas, width, height, key };
      }
    }
    context.fill(path, 'evenodd');
    if (shape.strokeWidth > 0) context.stroke(path);
    return { canvas, width, height, key };
  });
}
