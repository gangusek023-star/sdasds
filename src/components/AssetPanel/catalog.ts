import type {
  EffectType,
  InOutAnimationType,
  ShapeSource,
  TextStyle,
  TransitionType,
} from '@/types/editor';
import { createTextStyle } from '@/utils/factories';

export const EFFECT_LABELS: Record<EffectType, string> = {
  blur: 'Rozmycie',
  glitch: 'Glitch',
  chromaticAberration: 'Aberracja',
  vhs: 'VHS',
  grain: 'Ziarno',
  vignette: 'Winieta',
  shake: 'Wstrząsy',
  pixelate: 'Piksele',
  zoom: 'Zoom',
  neon: 'Neon',
  blackAndWhite: 'Czerń i biel',
  mirror: 'Lustro',
  kaleidoscope: 'Kalejdoskop',
  lightLeak: 'Smugi światła',
  duotone: 'Dwa kolory',
  halftone: 'Komiks',
};

export const TRANSITION_LABELS: Record<TransitionType, string> = {
  crossDissolve: 'Przenikanie',
  dipToBlack: 'Przez czerń',
  dipToWhite: 'Przez biel',
  slideLeft: 'Przesuń w lewo',
  slideRight: 'Przesuń w prawo',
  slideUp: 'Przesuń w górę',
  slideDown: 'Przesuń w dół',
  wipe: 'Zasłona',
  zoomIn: 'Przybliżenie',
  zoomOut: 'Oddalenie',
  blurDissolve: 'Rozmycie',
  circle: 'Koło',
  glitch: 'Glitch',
  spin: 'Obrót',
  flash: 'Błysk',
};

export interface TextPreset {
  label: string;
  text: string;
  style: TextStyle;
  entrance?: InOutAnimationType;
  /** Share of the canvas height below its centre. */
  offset?: number;
}

const style = (patch: Partial<TextStyle>): TextStyle => ({ ...createTextStyle(), ...patch });
const base = createTextStyle();

export const TEXT_PRESETS: readonly TextPreset[] = [
  { label: 'Nagłówek', text: 'Nagłówek', style: style({ fontSize: 140, fontWeight: 800 }) },
  { label: 'Podtytuł', text: 'Podtytuł', style: style({ fontSize: 72, fontWeight: 500 }) },
  {
    label: 'Napisy',
    text: 'Tekst napisu',
    offset: 0.36,
    style: style({ fontSize: 56, fontWeight: 600, background: { ...base.background, enabled: true } }),
  },
  {
    label: 'Wyrazisty',
    text: 'WOW!',
    entrance: 'zoomIn',
    style: style({
      fontFamily: 'Bebas Neue',
      fontWeight: 400,
      fontSize: 220,
      color: '#FFE600',
      stroke: { enabled: true, color: '#000000', width: 10 },
    }),
  },
  {
    label: 'Elegancki',
    text: 'Nasza historia',
    entrance: 'fade',
    style: style({ fontFamily: 'Playfair Display Variable', fontWeight: 500, italic: true, fontSize: 120 }),
  },
  {
    label: 'Odręczny',
    text: 'Z miłością',
    entrance: 'typewriter',
    style: style({ fontFamily: 'Caveat Variable', fontSize: 150 }),
  },
  {
    label: 'Neonowy',
    text: 'Dziś wieczorem',
    style: style({
      fontFamily: 'Pacifico',
      fontWeight: 400,
      fontSize: 130,
      color: '#FFFFFF',
      shadow: { enabled: true, color: '#FF2BD6', blur: 40, offsetX: 0, offsetY: 0, opacity: 1 },
    }),
  },
  {
    label: 'Belka',
    text: 'Imię i nazwisko',
    entrance: 'slideRight',
    offset: 0.3,
    style: style({
      fontFamily: 'Oswald Variable',
      fontSize: 64,
      fontWeight: 600,
      uppercase: true,
      letterSpacing: 2,
      color: '#0B0B0F',
      background: { enabled: true, color: '#00D2FF', padding: 22, borderRadius: 4, opacity: 1 },
    }),
  },
];

export interface ShapePreset {
  label: string;
  source: ShapeSource;
  width: number;
  height: number;
  fill: string;
}

const star = (points: number, inner: number): string =>
  `${Array.from({ length: points * 2 }, (_, i) => {
    const radius = i % 2 === 0 ? 49 : 49 * inner;
    const angle = (Math.PI * i) / points - Math.PI / 2;
    const x = (50 + Math.cos(angle) * radius).toFixed(2);
    const y = (50 + Math.sin(angle) * radius).toFixed(2);
    return `${i === 0 ? 'M' : 'L'}${x} ${y}`;
  }).join('')}Z`;

const path = (d: string): ShapeSource => ({ kind: 'path', path: d, viewBox: 100 });

export const SHAPE_PRESETS: readonly ShapePreset[] = [
  { label: 'Prostokąt', source: { kind: 'rectangle', borderRadius: 0 }, width: 480, height: 280, fill: '#00D2FF' },
  { label: 'Zaokrąglony', source: { kind: 'rectangle', borderRadius: 48 }, width: 480, height: 280, fill: '#00E5C3' },
  { label: 'Koło', source: { kind: 'circle' }, width: 320, height: 320, fill: '#FF4D6A' },
  { label: 'Strzałka', source: { kind: 'arrow' }, width: 420, height: 240, fill: '#FFE600' },
  { label: 'Ramka', source: { kind: 'frame', thickness: 16 }, width: 600, height: 400, fill: '#FFFFFF' },
  {
    label: 'Serce',
    source: path('M50 92C20 68 4 52 4 32C4 17 15 7 28 7C38 7 46 12 50 21C54 12 62 7 72 7C85 7 96 17 96 32C96 52 80 68 50 92Z'),
    width: 320,
    height: 320,
    fill: '#FF4D6A',
  },
  { label: 'Gwiazda', source: path(star(5, 0.42)), width: 340, height: 340, fill: '#FFC400' },
  { label: 'Wybuch', source: path(star(14, 0.72)), width: 360, height: 360, fill: '#FF7A00' },
  {
    label: 'Dymek',
    source: path('M14 6H86C93 6 98 11 98 18V60C98 67 93 72 86 72H44L22 96V72H14C7 72 2 67 2 60V18C2 11 7 6 14 6Z'),
    width: 460,
    height: 340,
    fill: '#FFFFFF',
  },
  {
    label: 'Błyskawica',
    source: path('M58 2L14 56H44L34 98L86 38H54L70 2Z'),
    width: 280,
    height: 340,
    fill: '#FFE600',
  },
];

export const EMOJI = [
  '😀', '😂', '😍', '😎', '🤔', '😮', '😢', '😡', '🥳', '👍', '👏', '🙌',
  '💪', '❤️', '🔥', '✨', '🎉', '⭐', '💯', '✅', '❌', '⚡', '🎵', '🎬',
  '📍', '👉', '👀', '🚀', '🌈', '☀️', '🍕', '🐶',
] as const;
