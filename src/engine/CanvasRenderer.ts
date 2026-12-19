import type { ClipBackground, Effect, MediaAsset, Project, VisualClip } from '@/types/editor';
import { clamp } from '@/utils/time';
import { rasterizeShape, rasterizeText } from './rasterize';
import { clampedSourceTime, resolveColor, resolveMask, resolveTransform, sceneAt, valueAt } from './scene';
import * as shaders from './WebGLShaders';

export interface SourceFrame {
  image: TexImageSource;
  /** The texture is uploaded again only when this changes. */
  version: string | number;
}

/** Supplies decoded pictures; preview and export each have their own implementation. */
export type FrameLookup = (clip: VisualClip, asset: MediaAsset) => SourceFrame | null;

interface Target {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
}

interface SourceTexture {
  texture: WebGLTexture;
  version: string | number | null;
  width: number;
  height: number;
  lastUsed: number;
}

type UniformValue = number | boolean | readonly number[] | { int: number } | { floats: number[] };

class Program {
  private readonly locations = new Map<string, WebGLUniformLocation | null>();

  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly handle: WebGLProgram,
  ) {}

  use(uniforms: Record<string, UniformValue>): void {
    const { gl } = this;
    gl.useProgram(this.handle);
    for (const [name, value] of Object.entries(uniforms)) {
      let location = this.locations.get(name);
      if (location === undefined) {
        location = gl.getUniformLocation(this.handle, name);
        this.locations.set(name, location);
      }
      if (typeof value === 'number') gl.uniform1f(location, value);
      else if (typeof value === 'boolean') gl.uniform1i(location, value ? 1 : 0);
      else if ('int' in value) gl.uniform1i(location, value.int);
      else if ('floats' in value) gl.uniform1fv(location, value.floats);
      else if (value.length === 2) gl.uniform2f(location, value[0]!, value[1]!);
      else if (value.length === 3) gl.uniform3f(location, value[0]!, value[1]!, value[2]!);
      else gl.uniform4f(location, value[0]!, value[1]!, value[2]!, value[3]!);
    }
  }
}

const int = (value: number) => ({ int: value });

export const parseColor = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

const PROGRAMS = {
  layer: [shaders.LAYER_VERTEX, shaders.LAYER_FRAGMENT],
  adjustment: [shaders.FULLSCREEN_VERTEX, shaders.ADJUSTMENT_FRAGMENT],
  composite: [shaders.FULLSCREEN_VERTEX, shaders.COMPOSITE_FRAGMENT],
  blur: [shaders.FULLSCREEN_VERTEX, shaders.BLUR_FRAGMENT],
  copy: [shaders.FULLSCREEN_VERTEX, shaders.COPY_FRAGMENT],
  gradient: [shaders.FULLSCREEN_VERTEX, shaders.GRADIENT_FRAGMENT],
  effect: [shaders.FULLSCREEN_VERTEX, shaders.EFFECT_FRAGMENT],
  transition: [shaders.FULLSCREEN_VERTEX, shaders.TRANSITION_FRAGMENT],
} as const;

type ProgramName = keyof typeof PROGRAMS;

/** Frames a source texture may stay unused before it is freed. */
const TEXTURE_LIFETIME = 180;

/** Size of a clip at scale 1, in project pixels. */
export function naturalSize(
  clip: VisualClip,
  project: Project,
): { width: number; height: number } {
  if (clip.type === 'text') return rasterizeText(clip, 1, 1);
  if (clip.type === 'shape') return rasterizeShape(clip, 1);
  const asset = project.mediaAssets.find((candidate) => candidate.id === clip.assetId);
  if (!asset || asset.width === 0 || asset.height === 0) {
    return { width: project.width, height: project.height };
  }
  const fit = Math.min(project.width / asset.width, project.height / asset.height);
  return { width: asset.width * fit, height: asset.height * fit };
}

/** WebGL2 compositor. Draws one project frame into its canvas. */
export class CanvasRenderer {
  private readonly gl: WebGL2RenderingContext;
  private programs = new Map<ProgramName, Program>();
  private readonly freeTargets: Target[] = [];
  private readonly allTargets: Target[] = [];
  private readonly sources = new Map<string, SourceTexture>();
  private frame = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('To urządzenie nie obsługuje WebGL2, potrzebnego do podglądu.');
    this.gl = gl;
    this.setup();
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
  }

  private readonly onLost = (event: Event): void => event.preventDefault();

  private readonly onRestored = (): void => {
    this.sources.clear();
    this.freeTargets.length = 0;
    this.allTargets.length = 0;
    this.setup();
  };

  private setup(): void {
    const { gl } = this;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.BLEND);
    this.programs = new Map(
      (Object.keys(PROGRAMS) as ProgramName[]).map((name) => [
        name,
        this.compile(PROGRAMS[name][0], PROGRAMS[name][1]),
      ]),
    );
  }

  private compile(vertex: string, fragment: string): Program {
    const { gl } = this;
    const handle = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('Nie udało się utworzyć shadera.');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(`Błąd shadera: ${gl.getShaderInfoLog(shader) ?? ''}`);
      }
      gl.attachShader(handle, shader);
    }
    gl.bindAttribLocation(handle, 0, 'a_position');
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`Błąd programu WebGL: ${gl.getProgramInfoLog(handle) ?? ''}`);
    }
    return new Program(gl, handle);
  }

  resize(width: number, height: number): void {
    if (this.canvas.width === width && this.canvas.height === height) return;
    this.canvas.width = width;
    this.canvas.height = height;
    for (const target of this.allTargets) {
      this.gl.deleteTexture(target.texture);
      this.gl.deleteFramebuffer(target.framebuffer);
    }
    this.allTargets.length = 0;
    this.freeTargets.length = 0;
  }

  private createTexture(): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private acquire(): Target {
    const { gl } = this;
    let target = this.freeTargets.pop();
    if (!target) {
      const texture = this.createTexture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.canvas.width, this.canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const framebuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      target = { texture, framebuffer };
      this.allTargets.push(target);
    }
    this.clear(target, [0, 0, 0, 0]);
    return target;
  }

  private release(target: Target): void {
    this.freeTargets.push(target);
  }

  private clear(target: Target, color: readonly [number, number, number, number]): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, target.framebuffer);
    this.gl.clearColor(...color);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  private draw(
    name: ProgramName,
    target: Target | null,
    textures: Record<string, WebGLTexture>,
    uniforms: Record<string, UniformValue>,
  ): void {
    const { gl } = this;
    const samplers: Record<string, UniformValue> = {};
    for (const [unit, [uniform, texture]] of Object.entries(textures).entries()) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      samplers[uniform] = int(unit);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.programs.get(name)?.use({ ...samplers, ...uniforms });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  }

  private upload(key: string, frame: SourceFrame | null): SourceTexture | null {
    const { gl } = this;
    let entry = this.sources.get(key);
    if (!entry) {
      if (!frame) return null;
      entry = { texture: this.createTexture(), version: null, width: 1, height: 1, lastUsed: 0 };
      this.sources.set(key, entry);
    }
    entry.lastUsed = this.frame;
    if (frame && frame.version !== entry.version) {
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame.image);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      const { image } = frame;
      entry.width = 'videoWidth' in image ? image.videoWidth : 'width' in image ? Number(image.width) : 1;
      entry.height = 'videoHeight' in image ? image.videoHeight : 'height' in image ? Number(image.height) : 1;
      entry.version = frame.version;
    }
    return entry;
  }

  private blur(source: Target, radius: number): Target {
    let current = source;
    for (const step of [
      [radius / this.canvas.width, 0],
      [0, radius / this.canvas.height],
    ] as const) {
      const next = this.acquire();
      this.draw('blur', next, { u_texture: current.texture }, { u_step: step });
      this.release(current);
      current = next;
    }
    return current;
  }

  private applyEffects(source: Target, effects: readonly Effect[], localTime: number): Target {
    let current = source;
    for (const effect of effects) {
      if (!effect.enabled || effect.intensity <= 0) continue;
      if (effect.type === 'blur') {
        current = this.blur(current, effect.intensity * this.canvas.height * 0.06);
        continue;
      }
      const next = this.acquire();
      this.draw(
        'effect',
        next,
        { u_texture: current.texture },
        {
          u_canvas: [this.canvas.width, this.canvas.height],
          u_type: int(shaders.EFFECT_INDEX[effect.type]),
          u_amount: effect.intensity,
          u_time: Math.max(0, localTime) * effect.speed,
        },
      );
      this.release(current);
      current = next;
    }
    return current;
  }

  private drawBackground(target: Target, background: ClipBackground, source: SourceTexture): Target {
    switch (background.type) {
      case 'none':
        return target;
      case 'color':
        this.clear(target, [...parseColor(background.color), 1]);
        return target;
      case 'gradient':
        this.draw('gradient', target, {}, {
          u_from: parseColor(background.from),
          u_to: parseColor(background.to),
          u_angle: toRadians(background.angle),
        });
        return target;
      case 'blur': {
        const canvasRatio = this.canvas.width / this.canvas.height;
        const sourceRatio = source.width / source.height;
        this.draw('copy', target, { u_texture: source.texture }, {
          u_coverage: [Math.min(1, canvasRatio / sourceRatio), Math.min(1, sourceRatio / canvasRatio)],
        });
        return this.blur(target, (0.2 + background.amount) * this.canvas.height * 0.06);
      }
    }
  }

  private drawClip(
    project: Project,
    clip: VisualClip,
    time: number,
    lookup: FrameLookup,
  ): Target | null {
    const localTime = time - clip.startTime;
    const transform = resolveTransform(clip, localTime, project);
    const resolution = this.canvas.width / project.width;

    let source: SourceTexture | null;
    let size: { width: number; height: number };
    const stabilize: [number, number, number] = [0, 0, 1];
    if (clip.type === 'text' || clip.type === 'shape') {
      const scale = clamp(
        resolution * Math.max(Math.abs(transform.scaleX), Math.abs(transform.scaleY)),
        0.25,
        4,
      );
      const raster =
        clip.type === 'text'
          ? rasterizeText(clip, scale, transform.reveal)
          : rasterizeShape(clip, scale);
      size = raster;
      source = this.upload(clip.id, { image: raster.canvas, version: raster.key });
    } else {
      const asset = project.mediaAssets.find((candidate) => candidate.id === clip.assetId);
      if (!asset) return null;
      size = naturalSize(clip, project);
      source = this.upload(clip.id, lookup(clip, asset));
      if (clip.type === 'video' && clip.stabilization) {
        const { start, step, x, y, zoom } = clip.stabilization;
        const position = clamp((clampedSourceTime(clip, asset, time) - start) / step, 0, x.length - 1);
        const index = Math.min(Math.floor(position), Math.max(0, x.length - 2));
        const blend = position - index;
        stabilize[0] = (x[index] ?? 0) * (1 - blend) + (x[index + 1] ?? 0) * blend;
        stabilize[1] = (y[index] ?? 0) * (1 - blend) + (y[index + 1] ?? 0) * blend;
        stabilize[2] = zoom;
      }
    }
    if (!source) return null;

    const { gl } = this;
    let target = this.acquire();
    if ('background' in clip) target = this.drawBackground(target, clip.background, source);

    const mask = resolveMask(clip, localTime);
    const chroma = 'chromaKey' in clip ? clip.chromaKey : null;
    const { crop } = transform;
    const drawLayer = () =>
      this.draw(
        'layer',
        target,
        { u_texture: source.texture },
        {
          u_canvas: [project.width, project.height],
          u_size: [size.width, size.height],
          u_scale: [transform.scaleX, transform.scaleY],
          u_offset: [transform.x, transform.y],
          u_rotation: toRadians(transform.rotation),
          u_texel: [1 / source.width, 1 / source.height],
          u_flip: [transform.flipX ? -1 : 1, transform.flipY ? -1 : 1],
          u_crop: [crop.top, crop.right, crop.bottom, crop.left],
          u_stabilize: stabilize,
          u_opacity: clamp(transform.opacity, 0, 1),
          u_time: Math.max(0, localTime),
          u_color: { floats: Object.values(resolveColor(clip, localTime)) },
          u_maskShape: int(mask ? shaders.MASK_INDEX[mask.shape] : 0),
          u_mask: mask ? [mask.x, mask.y, mask.width, mask.height] : [0, 0, 1, 1],
          u_maskParams: mask ? [toRadians(mask.rotation), mask.feather, mask.inverted ? 1 : 0] : [0, 0, 0],
          u_chroma: chroma !== null,
          u_chromaColor: chroma ? parseColor(chroma.color) : [0, 0, 0],
          u_chromaParams: chroma
            ? [chroma.strength, chroma.edgeFeather, chroma.spillSuppression]
            : [0, 0, 0],
        },
      );
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    drawLayer();
    gl.disable(gl.BLEND);
    return this.applyEffects(target, clip.effects, localTime);
  }

  render(project: Project, time: number, lookup: FrameLookup): void {
    const { gl } = this;
    if (gl.isContextLost()) return;
    this.frame += 1;
    let scene = this.acquire();
    this.clear(scene, [...parseColor(project.backgroundColor), 1]);

    const composite = (layer: Target, mode: number): void => {
      const next = this.acquire();
      this.draw(
        'composite',
        next,
        { u_base: scene.texture, u_layer: layer.texture },
        { u_mode: int(mode) },
      );
      this.release(scene);
      this.release(layer);
      scene = next;
    };

    for (const item of sceneAt(project, time)) {
      if (item.kind === 'clip') {
        const layer = this.drawClip(project, item.clip, time, lookup);
        if (layer) composite(layer, shaders.BLEND_INDEX[item.clip.transform.blendMode]);
      } else if (item.kind === 'transition') {
        const from = this.drawClip(project, item.from, time, lookup) ?? this.acquire();
        const to = this.drawClip(project, item.to, time, lookup) ?? this.acquire();
        const mixed = this.acquire();
        this.draw(
          'transition',
          mixed,
          { u_from: from.texture, u_to: to.texture },
          {
            u_progress: item.progress,
            u_type: int(shaders.TRANSITION_INDEX[item.transition.type]),
          },
        );
        this.release(from);
        this.release(to);
        composite(mixed, shaders.BLEND_INDEX[item.to.transform.blendMode]);
      } else if (item.kind === 'effect') {
        scene = this.applyEffects(scene, item.clip.effects, time - item.clip.startTime);
      } else {
        const localTime = time - item.clip.startTime;
        const next = this.acquire();
        this.draw(
          'adjustment',
          next,
          { u_texture: scene.texture },
          {
            u_canvas: [this.canvas.width, this.canvas.height],
            u_opacity: clamp(valueAt(item.clip, 'opacity', localTime), 0, 1),
            u_time: localTime,
            u_color: { floats: Object.values(resolveColor(item.clip, localTime)) },
          },
        );
        this.release(scene);
        scene = next;
      }
    }

    this.draw('copy', null, { u_texture: scene.texture }, { u_coverage: [1, 1] });
    this.release(scene);
    for (const [key, source] of this.sources) {
      if (this.frame - source.lastUsed > TEXTURE_LIFETIME) {
        gl.deleteTexture(source.texture);
        this.sources.delete(key);
      }
    }
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    for (const source of this.sources.values()) this.gl.deleteTexture(source.texture);
    this.sources.clear();
    this.resize(1, 1);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
