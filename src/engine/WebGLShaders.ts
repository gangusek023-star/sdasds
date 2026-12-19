import type { BlendMode, EffectType, MaskShape, TransitionType } from '@/types/editor';

/** All framebuffer colours are premultiplied; v = 0 is the bottom of the picture. */

export const FULLSCREEN_VERTEX = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

export const LAYER_VERTEX = `#version 300 es
in vec2 a_position;
uniform vec2 u_canvas;
uniform vec2 u_size;
uniform vec2 u_scale;
uniform vec2 u_offset;
uniform float u_rotation;
out vec2 v_box;
void main() {
  v_box = a_position * 0.5 + 0.5;
  vec2 p = a_position * 0.5 * u_size * u_scale;
  float c = cos(u_rotation), s = sin(u_rotation);
  p = vec2(c * p.x + s * p.y, -s * p.x + c * p.y) + vec2(u_offset.x, -u_offset.y);
  gl_Position = vec4(p / (u_canvas * 0.5), 0.0, 1.0);
}`;

const COLOR_FUNCTIONS = `
uniform float u_color[12]; // order of ColorAdjustments
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 adjust(vec3 c, vec2 uv, vec2 pixel, float time) {
  c *= exp2(u_color[3] * 1.5);
  c += vec3(u_color[4] * 0.15 + u_color[5] * 0.05, -u_color[5] * 0.1, -u_color[4] * 0.15 + u_color[5] * 0.05);
  c += u_color[0] * 0.35;
  c = (c - 0.5) * (1.0 + u_color[1] * (u_color[1] > 0.0 ? 1.2 : 0.8)) + 0.5;
  float l = clamp(luma(c), 0.0, 1.0);
  c += u_color[6] * 0.3 * smoothstep(0.4, 1.0, l);
  c += u_color[7] * 0.3 * (1.0 - smoothstep(0.0, 0.6, l));
  l = luma(c);
  float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  float saturation = (1.0 + u_color[2]) * (1.0 + u_color[8] * (1.0 - clamp(chroma, 0.0, 1.0)));
  c = mix(vec3(l), c, saturation);
  vec2 d = uv - 0.5;
  c *= 1.0 - u_color[10] * smoothstep(0.25, 0.75, length(d)) * 0.95;
  c += (hash(pixel + fract(time) * 917.0) - 0.5) * u_color[11] * 0.35;
  return clamp(c, 0.0, 1.0);
}`;

export const LAYER_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_box;
out vec4 outColor;
uniform sampler2D u_texture;
uniform vec2 u_size;
uniform vec2 u_texel;
uniform vec2 u_flip;
uniform vec4 u_crop; // top, right, bottom, left
uniform vec3 u_stabilize; // x, y, zoom
uniform float u_opacity;
uniform float u_time;
uniform int u_maskShape;
uniform vec4 u_mask; // centre, size
uniform vec3 u_maskParams; // rotation, feather, inverted
uniform bool u_chroma;
uniform vec3 u_chromaColor;
uniform vec3 u_chromaParams; // strength, feather, spill
${COLOR_FUNCTIONS}
vec2 toChroma(vec3 c) {
  return vec2(-0.1146 * c.r - 0.3854 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4542 * c.g - 0.0458 * c.b);
}
// Signed distance in pixels, negative inside.
float maskDistance(vec2 p, vec2 size) {
  vec2 h = size * 0.5;
  if (u_maskShape == 1) return p.y;
  if (u_maskShape == 2) return abs(p.y) - h.y;
  if (u_maskShape == 3) return (length(p / h) - 1.0) * min(h.x, h.y);
  if (u_maskShape == 4) {
    vec2 q = abs(p) - h;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  }
  if (u_maskShape == 5) {
    vec2 q = vec2(abs(p.x) / h.x * 1.15, p.y / h.y * 1.15 + 0.1);
    float f = pow(q.x * q.x + q.y * q.y - 1.0, 3.0) - q.x * q.x * q.y * q.y * q.y;
    return (f < 0.0 ? -1.0 : 1.0) * pow(abs(f), 0.3333) * min(h.x, h.y) * 0.5;
  }
  vec2 q = p / h;
  float angle = atan(q.x, q.y);
  float sector = 6.2831853 / 5.0;
  float a = abs(mod(angle + sector * 0.5, sector) - sector * 0.5);
  vec2 s = length(q) * vec2(sin(a), cos(a));
  vec2 tip = vec2(0.0, 1.0);
  vec2 inner = 0.42 * vec2(sin(sector * 0.5), cos(sector * 0.5));
  vec2 edge = inner - tip;
  vec2 normal = normalize(vec2(-edge.y, edge.x));
  return dot(s - tip, normal) * min(h.x, h.y);
}
void main() {
  vec2 fromTop = vec2(v_box.x, 1.0 - v_box.y);
  if (fromTop.y < u_crop.x || fromTop.x > 1.0 - u_crop.y || fromTop.y > 1.0 - u_crop.z || fromTop.x < u_crop.w) discard;
  vec2 uv = (v_box - 0.5) * u_flip / u_stabilize.z + 0.5 + vec2(u_stabilize.x, -u_stabilize.y);
  vec4 texel = texture(u_texture, uv);
  vec3 color = texel.a > 0.0 ? texel.rgb / texel.a : vec3(0.0);
  float alpha = texel.a;
  if (u_color[9] > 0.0) {
    vec3 around = texture(u_texture, uv + vec2(u_texel.x, 0.0)).rgb + texture(u_texture, uv - vec2(u_texel.x, 0.0)).rgb
      + texture(u_texture, uv + vec2(0.0, u_texel.y)).rgb + texture(u_texture, uv - vec2(0.0, u_texel.y)).rgb;
    color += (color - around * 0.25) * u_color[9] * 2.5 * step(0.999, texel.a);
  }
  if (u_chroma) {
    float distance = length(toChroma(color) - toChroma(u_chromaColor));
    float threshold = u_chromaParams.x * 0.45;
    alpha *= smoothstep(threshold, threshold + 0.01 + u_chromaParams.y * 0.3, distance);
    vec3 key = u_chromaColor;
    if (key.g >= key.r && key.g >= key.b) color.g = mix(color.g, min(color.g, max(color.r, color.b)), u_chromaParams.z);
    else if (key.b >= key.r) color.b = mix(color.b, min(color.b, max(color.r, color.g)), u_chromaParams.z);
    else color.r = mix(color.r, min(color.r, max(color.g, color.b)), u_chromaParams.z);
  }
  color = adjust(color, v_box, floor(v_box * u_size), u_time);
  if (u_maskShape > 0) {
    vec2 p = (fromTop - 0.5 - u_mask.xy) * u_size;
    float c = cos(u_maskParams.x), s = sin(u_maskParams.x);
    p = vec2(c * p.x + s * p.y, s * p.x - c * p.y);
    float softness = 0.75 + u_maskParams.y * min(u_size.x, u_size.y) * 0.35;
    float inside = 1.0 - smoothstep(-softness, softness, maskDistance(p, max(u_mask.zw, 0.001) * u_size));
    alpha *= u_maskParams.z > 0.5 ? 1.0 - inside : inside;
  }
  alpha *= u_opacity;
  outColor = vec4(color * alpha, alpha);
}`;

export const ADJUSTMENT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_texture;
uniform vec2 u_canvas;
uniform float u_opacity;
uniform float u_time;
${COLOR_FUNCTIONS}
void main() {
  vec4 base = texture(u_texture, v_uv);
  vec3 color = base.rgb;
  if (u_color[9] > 0.0) {
    vec2 t = 1.0 / u_canvas;
    vec3 around = texture(u_texture, v_uv + vec2(t.x, 0.0)).rgb + texture(u_texture, v_uv - vec2(t.x, 0.0)).rgb
      + texture(u_texture, v_uv + vec2(0.0, t.y)).rgb + texture(u_texture, v_uv - vec2(0.0, t.y)).rgb;
    color += (color - around * 0.25) * u_color[9] * 2.5;
  }
  outColor = vec4(mix(base.rgb, adjust(color, v_uv, floor(v_uv * u_canvas), u_time), u_opacity), base.a);
}`;

export const COMPOSITE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_base;
uniform sampler2D u_layer;
uniform int u_mode;
void main() {
  vec4 b = texture(u_base, v_uv);
  vec4 l = texture(u_layer, v_uv);
  vec3 s = l.a > 0.0 ? l.rgb / l.a : vec3(0.0);
  vec3 r = s;
  if (u_mode == 1) r = b.rgb * s;
  else if (u_mode == 2) r = 1.0 - (1.0 - b.rgb) * (1.0 - s);
  else if (u_mode == 3) r = mix(2.0 * b.rgb * s, 1.0 - 2.0 * (1.0 - b.rgb) * (1.0 - s), step(0.5, b.rgb));
  else if (u_mode == 4) r = min(b.rgb, s);
  else if (u_mode == 5) r = max(b.rgb, s);
  outColor = vec4(mix(b.rgb, r, l.a), 1.0);
}`;

export const BLUR_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_texture;
uniform vec2 u_step;
void main() {
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -10; i <= 10; i++) {
    float x = float(i) / 10.0;
    float w = exp(-x * x * 3.5);
    sum += texture(u_texture, v_uv + u_step * x) * w;
    total += w;
  }
  outColor = sum / total;
}`;

export const COPY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_texture;
uniform vec2 u_coverage; // visible share of the texture on each axis
void main() { outColor = texture(u_texture, (v_uv - 0.5) * u_coverage + 0.5); }`;

export const GRADIENT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform vec3 u_from;
uniform vec3 u_to;
uniform float u_angle;
void main() {
  vec2 d = vec2(sin(u_angle), cos(u_angle));
  float t = dot(v_uv - 0.5, d) / (abs(d.x) + abs(d.y)) + 0.5;
  outColor = vec4(mix(u_from, u_to, t), 1.0);
}`;

export const EFFECT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_texture;
uniform vec2 u_canvas;
uniform int u_type;
uniform float u_amount;
uniform float u_time;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec4 tap(vec2 uv) {
  return uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ? vec4(0.0) : texture(u_texture, uv);
}
vec4 split(vec2 uv, vec2 d) {
  vec4 r = tap(uv + d), g = tap(uv), b = tap(uv - d);
  return vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));
}
float gray(vec2 uv) { return dot(tap(uv).rgb, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec2 uv = v_uv;
  vec2 px = 1.0 / u_canvas;
  vec4 c;
  if (u_type == 1) { // glitch
    float tick = floor(u_time * 12.0);
    float band = floor(uv.y * mix(12.0, 40.0, hash(vec2(tick, 3.0))));
    float active_ = step(1.0 - u_amount * 0.55, hash(vec2(band, tick)));
    float shift = (hash(vec2(tick, band)) - 0.5) * 0.25 * u_amount * active_;
    c = split(vec2(uv.x + shift, uv.y), vec2((0.004 + active_ * 0.02) * u_amount, 0.0));
  } else if (u_type == 2) { // chromatic aberration
    c = split(uv, (uv - 0.5) * u_amount * 0.07);
  } else if (u_type == 3) { // vhs
    float wobble = sin(uv.y * 30.0 + u_time * 5.0) * 0.0015 + (hash(vec2(floor(uv.y * u_canvas.y / 3.0), floor(u_time * 24.0))) - 0.5) * 0.004;
    float roll = smoothstep(0.0, 0.03, abs(uv.y - fract(u_time * 0.17)));
    c = split(vec2(uv.x + (wobble + (1.0 - roll) * 0.03) * u_amount * 2.0, uv.y), vec2(0.005 * u_amount, 0.0));
    float lines = 0.5 + 0.5 * sin(uv.y * 700.0);
    c.rgb *= 1.0 - lines * 0.22 * u_amount;
    c.rgb += (hash(uv * u_canvas + fract(u_time) * 531.0) - 0.5) * 0.18 * u_amount * c.a;
    c.rgb = mix(c.rgb, c.rgb * vec3(1.06, 0.98, 0.9) + 0.03 * c.a, u_amount);
  } else if (u_type == 4) { // grain
    c = tap(uv);
    c.rgb += (hash(floor(uv * u_canvas) + fract(u_time) * 917.0) - 0.5) * 0.55 * u_amount * c.a;
  } else if (u_type == 5) { // vignette
    c = tap(uv);
    c.rgb *= 1.0 - u_amount * smoothstep(0.2, 0.75, length(uv - 0.5));
  } else if (u_type == 6) { // shake
    vec2 d = vec2(sin(u_time * 31.0) + sin(u_time * 47.0), cos(u_time * 37.0) + sin(u_time * 53.0)) * 0.012 * u_amount;
    c = tap((uv - 0.5) / (1.0 + 0.05 * u_amount) + 0.5 + d);
  } else if (u_type == 7) { // pixelate
    float size = max(1.0, u_amount * u_canvas.y / 18.0);
    c = tap((floor(uv * u_canvas / size) + 0.5) * size / u_canvas);
  } else if (u_type == 8) { // zoom
    float z = 1.0 + u_amount * 0.35 * (0.5 - 0.5 * cos(u_time * 3.14159));
    c = tap((uv - 0.5) / z + 0.5);
  } else if (u_type == 9) { // neon
    vec2 s = px * 1.5;
    float gx = gray(uv + vec2(s.x, 0.0)) - gray(uv - vec2(s.x, 0.0));
    float gy = gray(uv + vec2(0.0, s.y)) - gray(uv - vec2(0.0, s.y));
    float edge = smoothstep(0.04, 0.35, length(vec2(gx, gy)));
    vec3 hue = 0.5 + 0.5 * cos(6.28318 * (uv.x + uv.y * 0.5 + u_time * 0.15 + vec3(0.0, 0.33, 0.67)));
    c = tap(uv);
    c.rgb = mix(c.rgb, c.rgb * 0.15 + hue * edge * 1.6 * c.a, u_amount);
  } else if (u_type == 11) { // mirror
    vec2 m = vec2(uv.x < 0.5 ? uv.x : 1.0 - uv.x, uv.y);
    c = mix(tap(uv), tap(m), smoothstep(0.0, 0.3, u_amount));
  } else if (u_type == 12) { // kaleidoscope
    float aspect = u_canvas.x / u_canvas.y;
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
    float slices = 4.0 + floor(u_amount * 8.0);
    float sector = 6.2831853 / slices;
    float a = abs(mod(atan(p.y, p.x) + u_time * 0.2, sector) - sector * 0.5);
    vec2 q = length(p) * vec2(cos(a), sin(a)) / vec2(aspect, 1.0);
    c = texture(u_texture, abs(fract((q + 0.5) * 0.5) * 2.0 - 1.0));
  } else if (u_type == 13) { // light leak
    c = tap(uv);
    float sweep = 0.5 + 0.5 * sin(u_time * 0.7);
    float glow = exp(-pow((uv.x + uv.y * 0.35 - 1.25 * sweep) * 2.6, 2.0)) + 0.5 * exp(-pow((uv.x - 1.05 + 0.2 * sin(u_time)) * 4.0, 2.0));
    vec3 leak = mix(vec3(1.0, 0.35, 0.1), vec3(1.0, 0.75, 0.35), uv.y) * glow * u_amount;
    c.rgb = c.a - (c.a - c.rgb) * (1.0 - clamp(leak, 0.0, 1.0));
  } else if (u_type == 14) { // duotone
    c = tap(uv);
    float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    vec3 toned = mix(vec3(0.16, 0.03, 0.42), vec3(1.0, 0.72, 0.36), smoothstep(0.05, 0.95, l)) * c.a;
    c.rgb = mix(c.rgb, toned, u_amount);
  } else if (u_type == 15) { // halftone
    float size = u_canvas.y / mix(140.0, 45.0, u_amount);
    vec2 p = mat2(0.866, -0.5, 0.5, 0.866) * (uv * u_canvas) / size;
    vec2 center = (floor(p) + 0.5) * size * mat2(0.866, -0.5, 0.5, 0.866);
    c = tap(uv);
    vec4 cell = tap(center / u_canvas);
    float l = dot(cell.rgb, vec3(0.299, 0.587, 0.114));
    float ink = smoothstep(0.02, -0.08, length(fract(p) - 0.5) - 0.72 * sqrt(1.0 - clamp(l, 0.0, 1.0)));
    c.rgb = mix(c.rgb, mix(min(vec3(1.0), cell.rgb * 1.25 + 0.15), cell.rgb * 0.2, ink), min(1.0, u_amount * 1.5)) * c.a;
  } else { // black and white
    c = tap(uv);
    c.rgb = mix(c.rgb, vec3(dot(c.rgb, vec3(0.299, 0.587, 0.114))), u_amount);
  }
  outColor = vec4(clamp(c.rgb, 0.0, c.a), c.a);
}`;

export const TRANSITION_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_from;
uniform sampler2D u_to;
uniform float u_progress;
uniform int u_type;
vec4 tap(sampler2D t, vec2 uv) {
  return uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ? vec4(0.0) : texture(t, uv);
}
vec4 soft(sampler2D t, float radius) {
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 24; i++) {
    float a = float(i) * 2.39996;
    sum += texture(t, v_uv + vec2(cos(a), sin(a)) * sqrt(float(i) / 24.0) * radius);
  }
  return sum / 24.0;
}
void main() {
  float p = u_progress;
  float e = p * p * (3.0 - 2.0 * p);
  vec4 a = texture(u_from, v_uv);
  vec4 b = texture(u_to, v_uv);
  if (u_type == 0) outColor = mix(a, b, p);
  else if (u_type == 1 || u_type == 2) {
    vec4 solid = vec4(vec3(u_type == 2 ? 1.0 : 0.0), 1.0);
    outColor = p < 0.5 ? mix(a, solid, p * 2.0) : mix(solid, b, p * 2.0 - 1.0);
  } else if (u_type <= 6) {
    vec2 d = u_type == 3 ? vec2(1.0, 0.0) : u_type == 4 ? vec2(-1.0, 0.0) : u_type == 5 ? vec2(0.0, -1.0) : vec2(0.0, 1.0);
    vec4 moved = tap(u_to, v_uv + d * e - d);
    vec4 leaving = tap(u_from, v_uv + d * e);
    outColor = moved + leaving * (1.0 - moved.a);
  } else if (u_type == 7) outColor = mix(b, a, smoothstep(e * 1.04 - 0.04, e * 1.04, v_uv.x));
  else if (u_type == 8) {
    vec4 zoomed = tap(u_from, (v_uv - 0.5) / (1.0 + e * 1.5) + 0.5);
    outColor = mix(zoomed, tap(u_to, (v_uv - 0.5) / (0.6 + 0.4 * e) + 0.5), smoothstep(0.3, 0.8, p));
  } else if (u_type == 9) {
    vec4 zoomed = tap(u_from, (v_uv - 0.5) / max(0.001, 1.0 - e * 0.6) + 0.5);
    outColor = mix(zoomed, tap(u_to, (v_uv - 0.5) / (2.0 - e) + 0.5), smoothstep(0.2, 0.7, p));
  } else if (u_type == 11) {
    vec2 ratio = vec2(float(textureSize(u_from, 0).x) / float(textureSize(u_from, 0).y), 1.0);
    float reach = length(ratio) * 0.5;
    outColor = mix(b, a, smoothstep(e * reach * 1.05 - 0.02, e * reach * 1.05, length((v_uv - 0.5) * ratio)));
  } else if (u_type == 12) {
    float strength = sin(p * 3.14159);
    float band = floor(v_uv.y * 18.0);
    float tick = floor(p * 14.0);
    float shift = (fract(sin(dot(vec2(band, tick), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.3 * strength;
    vec2 uv = vec2(fract(v_uv.x + shift), v_uv.y);
    float d = 0.02 * strength;
    vec4 g = p < 0.5 ? texture(u_from, uv) : texture(u_to, uv);
    vec4 r = p < 0.5 ? texture(u_from, uv + vec2(d, 0.0)) : texture(u_to, uv + vec2(d, 0.0));
    vec4 l = p < 0.5 ? texture(u_from, uv - vec2(d, 0.0)) : texture(u_to, uv - vec2(d, 0.0));
    outColor = vec4(r.r, g.g, l.b, g.a);
  } else if (u_type == 13) {
    vec2 ratio = vec2(float(textureSize(u_from, 0).x) / float(textureSize(u_from, 0).y), 1.0);
    float angle = p < 0.5 ? e * 3.14159 : (e - 1.0) * 3.14159;
    float zoom = 1.0 + sin(p * 3.14159) * 0.8;
    float c = cos(angle), s = sin(angle);
    vec2 q = mat2(c, s, -s, c) * ((v_uv - 0.5) * ratio) / zoom / ratio + 0.5;
    q = 1.0 - abs(1.0 - mod(q, 2.0));
    outColor = p < 0.5 ? texture(u_from, q) : texture(u_to, q);
  } else if (u_type == 14) {
    vec4 base = p < 0.5 ? a : b;
    float light = pow(1.0 - abs(p * 2.0 - 1.0), 1.5);
    outColor = vec4(base.rgb + (base.a - base.rgb) * light, base.a);
  } else {
    float r = sin(p * 3.14159) * 0.05;
    outColor = mix(soft(u_from, r), soft(u_to, r), p);
  }
}`;

export const BLEND_INDEX: Record<BlendMode, number> = {
  normal: 0,
  multiply: 1,
  screen: 2,
  overlay: 3,
  darken: 4,
  lighten: 5,
};

export const MASK_INDEX: Record<MaskShape, number> = {
  linear: 1,
  mirror: 2,
  circle: 3,
  rectangle: 4,
  heart: 5,
  star: 6,
};

/** Blur runs as separate passes and has no branch in EFFECT_FRAGMENT. */
export const EFFECT_INDEX: Record<Exclude<EffectType, 'blur'>, number> = {
  glitch: 1,
  chromaticAberration: 2,
  vhs: 3,
  grain: 4,
  vignette: 5,
  shake: 6,
  pixelate: 7,
  zoom: 8,
  neon: 9,
  blackAndWhite: 10,
  mirror: 11,
  kaleidoscope: 12,
  lightLeak: 13,
  duotone: 14,
  halftone: 15,
};

export const TRANSITION_INDEX: Record<TransitionType, number> = {
  crossDissolve: 0,
  dipToBlack: 1,
  dipToWhite: 2,
  slideLeft: 3,
  slideRight: 4,
  slideUp: 5,
  slideDown: 6,
  wipe: 7,
  zoomIn: 8,
  zoomOut: 9,
  blurDissolve: 10,
  circle: 11,
  glitch: 12,
  spin: 13,
  flash: 14,
};
