import { encodeWav } from './wav';

const RATE = 48_000;

type Voice = (time: number, progress: number) => number;

const sine = (phase: number) => Math.sin(phase * Math.PI * 2);
const noise = () => Math.random() * 2 - 1;
const decay = (time: number, speed: number) => Math.exp(-time * speed);

/** Phase of a tone sliding exponentially between two frequencies. */
const slide = (time: number, from: number, to: number, duration: number): number => {
  const k = Math.log(to / from) / duration;
  return (from * (Math.exp(k * time) - 1)) / k;
};

/** Noise through a one-pole low-pass whose openness changes over time. */
const sweptNoise = (openness: (progress: number) => number): Voice => {
  let state = 0;
  return (_time, progress) => {
    state += (noise() - state) * Math.min(1, Math.max(0.001, openness(progress)));
    return state;
  };
};

interface SoundEffect {
  id: string;
  label: string;
  duration: number;
  create: () => Voice;
}

export const SOUND_EFFECTS: readonly SoundEffect[] = [
  {
    id: 'whoosh',
    label: 'Świst',
    duration: 0.8,
    create: () => {
      const voice = sweptNoise((p) => 0.02 + 0.4 * Math.sin(p * Math.PI) ** 2);
      return (t, p) => voice(t, p) * Math.sin(p * Math.PI) ** 2 * 1.8;
    },
  },
  { id: 'pop', label: 'Pop', duration: 0.15, create: () => (t) => sine(slide(t, 900, 180, 0.15)) * decay(t, 28) },
  {
    id: 'click',
    label: 'Klik',
    duration: 0.08,
    create: () => (t) => noise() * decay(t, 260) + sine(t * 2400) * decay(t, 130) * 0.5,
  },
  {
    id: 'ding',
    label: 'Dzwonek',
    duration: 1.6,
    create: () => (t) =>
      (sine(t * 1318) + 0.5 * sine(t * 2637) * decay(t, 2) + 0.25 * sine(t * 3951) * decay(t, 5)) * decay(t, 3.2) * 0.5,
  },
  {
    id: 'riser',
    label: 'Narastanie',
    duration: 2.5,
    create: () => {
      const voice = sweptNoise((p) => 0.01 + 0.5 * p * p);
      return (t, p) => (voice(t, p) * 1.3 + sine(slide(t, 110, 880, 2.5)) * 0.3) * p * p;
    },
  },
  {
    id: 'bass',
    label: 'Uderzenie basu',
    duration: 1.8,
    create: () => (t) => Math.tanh(sine(slide(t, 150, 32, 1.8)) * 2.2) * decay(t, 2) * 0.9,
  },
  { id: 'laser', label: 'Laser', duration: 0.4, create: () => (t) => Math.sign(sine(slide(t, 2400, 160, 0.4))) * decay(t, 9) * 0.35 },
  {
    id: 'shutter',
    label: 'Migawka',
    duration: 0.22,
    create: () => (t) => noise() * (decay(t, 120) + (t > 0.09 ? decay(t - 0.09, 90) * 0.8 : 0)) * 0.8,
  },
  {
    id: 'heartbeat',
    label: 'Bicie serca',
    duration: 1,
    create: () => {
      const beat = (t: number) => (t < 0 ? 0 : sine(slide(t, 85, 40, 0.3)) * decay(t, 14) * Math.min(1, t * 200));
      return (t) => beat(t - 0.02) + beat(t - 0.3) * 0.7;
    },
  },
  {
    id: 'success',
    label: 'Sukces',
    duration: 1,
    create: () => (t) =>
      [523.25, 659.25, 783.99, 1046.5].reduce((sum, frequency, i) => {
        const local = t - i * 0.09;
        return local < 0 ? sum : sum + sine(local * frequency) * decay(local, 5) * Math.min(1, local * 300) * 0.3;
      }, 0),
  },
];

export function renderSoundEffect(effect: SoundEffect): File {
  const length = Math.round(effect.duration * RATE);
  const buffer = new AudioBuffer({ length, sampleRate: RATE, numberOfChannels: 2 });
  const data = new Float32Array(length);
  const voice = effect.create();
  const fade = RATE * 0.005;
  for (let i = 0; i < length; i += 1) {
    const value = voice(i / RATE, i / length) * Math.min(1, (length - i) / fade);
    data[i] = Math.max(-0.95, Math.min(0.95, value));
  }
  buffer.copyToChannel(data, 0);
  buffer.copyToChannel(data, 1);
  return new File([encodeWav([buffer], RATE)], `${effect.label}.wav`, { type: 'audio/wav' });
}
