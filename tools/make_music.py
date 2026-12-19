"""Composes the built-in music library. Every track is original and generated from this file.

Usage: python3 tools/make_music.py   (needs numpy, scipy and ffmpeg)
"""
import pathlib
import subprocess
import sys

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

SR = 44100
OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "music"
NOTES = {n: i for i, n in enumerate(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"])}
QUALITIES = {"": [0, 4, 7], "m": [0, 3, 7], "maj7": [0, 4, 7, 11], "m7": [0, 3, 7, 10],
             "7": [0, 4, 7, 10], "m9": [0, 3, 7, 10, 14], "maj9": [0, 4, 7, 11, 14], "sus2": [0, 2, 7]}


def chord(name):
    root = name[:2] if len(name) > 1 and name[1] == "#" else name[:1]
    return NOTES[root], QUALITIES[name[len(root):]]


hz = lambda midi: 440 * 2 ** ((midi - 69) / 12)
sec = lambda t: int(t * SR)


def filt(x, kind, freq, order=2):
    return sosfilt(butter(order, freq, kind, fs=SR, output="sos"), x)


def env(n, attack, release, decay=None):
    t = np.arange(n) / SR
    e = np.minimum(1, t / max(attack, 1e-4))
    if decay:
        e *= np.exp(-t / decay)
    return e * np.clip((n / SR - t) / release, 0, 1)


def saw(f, t, partials=24):
    k = np.arange(1, min(partials, int(16000 / f)) + 1)[:, None]
    return (np.sin(2 * np.pi * f * k * t) / k).sum(0) * 0.6


def square(f, t):
    k = np.arange(1, min(30, int(16000 / f)) + 1, 2)[:, None]
    return (np.sin(2 * np.pi * f * k * t) / k).sum(0)


def voice(kind, midi, dur, rng):
    """One mono note."""
    f = hz(midi)
    tail = {"pad": 0.7, "strings": 0.5, "choir": 0.9, "keys": 0.5, "bell": 1.6, "pluck": 0.5, "pizz": 0.25}.get(kind, 0.08)
    n = sec(dur + tail)
    t = np.arange(n) / SR
    if kind == "pad":
        x = sum(saw(f * d, t + rng.random(), 10) for d in (0.995, 1, 1.006))
        return filt(x, "low", 1500) * env(n, 0.35, tail + 0.1) * 0.22
    if kind == "strings":
        vib = 1 + 0.003 * np.sin(2 * np.pi * 5.2 * t) * np.minimum(1, t / 0.5)
        x = sum(saw(f * d, np.cumsum(vib) / SR, 14) for d in (0.997, 1.004))
        return filt(x, "low", 3200) * env(n, 0.12, tail) * 0.28
    if kind == "choir":
        x = sum(np.sin(2 * np.pi * f * d * t + rng.random() * 6) for d in (0.996, 1, 1.004)) + 0.3 * np.sin(4 * np.pi * f * t)
        return x * env(n, 0.8, tail) * 0.16
    if kind == "keys":
        mod = np.sin(2 * np.pi * f * 2 * t) * 1.2 * np.exp(-t / 0.35)
        x = np.sin(2 * np.pi * f * t + mod) + 0.25 * np.sin(2 * np.pi * f * 4 * t) * np.exp(-t / 0.12)
        return x * env(n, 0.004, tail, 0.9) * (1 + 0.12 * np.sin(2 * np.pi * 4.6 * t)) * 0.32
    if kind == "bell":
        x = np.sin(2 * np.pi * f * t + 1.6 * np.sin(2 * np.pi * f * 3.5 * t) * np.exp(-t / 0.3))
        return x * env(n, 0.002, 0.6, 0.6) * 0.26
    if kind in ("pluck", "pizz"):
        k = np.arange(1, min(14, int(15000 / f)) + 1)[:, None]
        shape = np.sin(np.pi * k * 0.22) / k
        speed = 2.2 if kind == "pluck" else 6
        x = (shape * np.sin(2 * np.pi * f * k * t) * np.exp(-t * speed * (0.6 + 0.4 * k))).sum(0)
        return x * env(n, 0.002, 0.08) * 0.75
    if kind == "lead":
        vib = 1 + 0.004 * np.sin(2 * np.pi * 5.5 * t) * np.clip((t - 0.15) / 0.2, 0, 1)
        x = saw(f, np.cumsum(vib) / SR, 20) + saw(f * 1.005, t, 20)
        return filt(x, "low", 3800) * env(n, 0.01, tail) * 0.24
    if kind == "chip":
        return square(f, t) * env(n, 0.002, 0.03, 0.5) * 0.22
    if kind == "flute":
        breath = filt(rng.standard_normal(n), "band", [f * 0.9, min(f * 1.1 + 50, 18000)]) * 0.25
        x = np.sin(2 * np.pi * f * t + 0.25 * np.sin(2 * np.pi * 5 * t)) + 0.2 * np.sin(4 * np.pi * f * t) + breath
        return x * env(n, 0.04, tail) * 0.24
    if kind == "bass":
        x = np.sin(2 * np.pi * f * t) + 0.35 * filt(saw(f, t, 12), "low", 700)
        return np.tanh(x * 1.3) * env(n, 0.006, 0.05) * 0.5
    if kind == "synthbass":
        return filt(saw(f, t, 18) + 0.5 * saw(f * 1.004, t, 18), "low", 900) * env(n, 0.004, 0.05, 0.6) * 0.62
    if kind == "sub":
        glide = f * (1 + 0.6 * np.exp(-t / 0.03))
        return np.tanh(1.8 * np.sin(2 * np.pi * np.cumsum(glide) / SR)) * env(n, 0.003, 0.08, 1.1) * 0.6
    raise ValueError(kind)


def drum(kind, rng):
    if kind in ("kick", "softkick", "boom"):
        length, low, drop = {"kick": (0.35, 48, 190), "softkick": (0.3, 50, 90), "boom": (1.8, 34, 70)}[kind]
        t = np.arange(sec(length)) / SR
        x = np.sin(2 * np.pi * np.cumsum(low + drop * np.exp(-t / 0.028)) / SR) * np.exp(-t / (length * 0.36))
        click = filt(rng.standard_normal(len(t)), "high", 3000) * np.exp(-t / 0.004) * (0.18 if kind == "kick" else 0.04)
        return np.tanh((x + click) * 1.5) * 0.8
    t = np.arange(sec({"snare": 0.28, "rim": 0.08, "clap": 0.3, "hat": 0.06, "openhat": 0.3, "shaker": 0.09, "crash": 2.2, "snap": 0.15}[kind])) / SR
    noise = rng.standard_normal(len(t))
    if kind == "snare":
        return (filt(noise, "high", 1400) * np.exp(-t / 0.075) * 0.42 + np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.05) * 0.5)
    if kind == "rim":
        return (np.sin(2 * np.pi * 820 * t) + np.sin(2 * np.pi * 1730 * t) * 0.6) * np.exp(-t / 0.012) * 0.4
    if kind in ("clap", "snap"):
        bursts = sum(np.where(t > d, np.exp(-np.maximum(0, t - d) / 0.01), 0) for d in (0, 0.011, 0.023)) * 0.5 + np.exp(-t / 0.07)
        band = [900, 3800] if kind == "clap" else [1800, 5200]
        return filt(noise, "band", band) * bursts * np.exp(-t / 0.09) * 0.6
    if kind == "crash":
        return filt(noise, "high", 4200) * np.exp(-t / 0.65) * 0.22
    decay = {"hat": 0.014, "openhat": 0.1, "shaker": 0.03}[kind]
    return filt(noise, "high", 7500 if kind != "shaker" else 5500) * np.exp(-t / decay) * np.minimum(1, t / (0.012 if kind == "shaker" else 1e-4)) * 0.28


class Mix:
    def __init__(self, seconds):
        self.n = sec(seconds + 3)
        self.dry = np.zeros((2, self.n))
        self.wet = np.zeros((2, self.n))
        self.duck = np.ones(self.n)

    def add(self, x, at, gain=1.0, pan=0.0, send=0.0, ducked=False):
        start = sec(at)
        x = x[: max(0, self.n - start)] * gain
        if ducked:
            x = x * self.duck[start : start + len(x)]
        for ch, g in enumerate((np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4))):
            self.dry[ch, start : start + len(x)] += x * g * 1.414
            self.wet[ch, start : start + len(x)] += x * g * send * 1.414

    def finish(self, seconds, room, rng):
        t = np.arange(sec(room)) / SR
        out = self.dry
        for ch in range(2):
            ir = filt(rng.standard_normal(len(t)), "band", [250, 6500]) * np.exp(-t * 6 / room)
            ir /= np.sqrt((ir ** 2).sum())
            out[ch] += fftconvolve(self.wet[ch], ir)[: self.n] * 0.55
        out = np.stack([filt(ch, "high", 28) for ch in out])[:, : sec(seconds + 1.5)]
        out[:, -sec(2.5):] *= np.linspace(1, 0, sec(2.5)) ** 1.5
        loud = np.sqrt((out ** 2).mean())
        out = np.tanh(out * 0.17 / loud)
        return out * 0.92 / np.abs(out).max()


def melody(rng, chords, scale, steps, density, low, high):
    """Two-bar motif that repeats with small changes and lands on chord tones."""
    rhythm = [i for i in range(steps * 2) if rng.random() < (density if i % 2 else min(1, density * 1.9))] or [0]
    contour = np.cumsum(rng.integers(-2, 3, len(rhythm)))
    notes = []
    for bar, name in enumerate(chords):
        root, quality = chord(name)
        tones = {(root + q) % 12 for q in quality}
        for k, step in enumerate(rhythm):
            if step // steps != bar % 2:
                continue
            wanted = (low + high) / 2 + contour[k] * 1.8 + (2 if bar % 4 == 3 and k == len(rhythm) - 1 else 0)
            allowed = tones if step % (steps // 2) == 0 else tones | scale
            pitch = min((p for p in range(low, high + 1) if p % 12 in allowed), key=lambda p: abs(p - wanted))
            following = next((r for r in rhythm if r > step), steps * 2)
            notes.append((bar * steps + step, pitch, min(following - step, 6)))
    return notes


def scale_of(chords):
    return {(chord(c)[0] + q) % 12 for c in chords for q in chord(c)[1]}


def render(track):
    rng = np.random.default_rng(track["seed"])
    beat = 60 / track["bpm"]
    steps = 16
    step = beat / 4
    bars = track["bars"]
    total = bars * 4 * beat
    mix = Mix(total)
    progression = track["chords"]
    chords = [progression[b % len(progression)] for b in range(bars)]
    swing = track.get("swing", 0)
    when = lambda bar, s: (bar * steps + s) * step + (swing * step if s % 2 else 0)

    # `parts`: name -> set of 4-bar sections in which it plays.
    plays = lambda name, bar: bar // 4 in track["parts"].get(name, ())
    kits = {name: drum(name, rng) for name in set(track["drums"])}
    if track.get("duck"):
        for bar in range(bars):
            for s in track["drums"].get("kick", ()):
                if plays("drums", bar):
                    i = sec(when(bar, s))
                    length = min(sec(beat * 0.9), mix.n - i)
                    curve = 1 - track["duck"] * np.exp(-np.arange(length) / SR / (beat * 0.28))
                    mix.duck[i : i + length] = np.minimum(mix.duck[i : i + length], curve)

    for bar, name in enumerate(chords):
        root, quality = chord(name)
        voicing = sorted((root + q - 4) % 12 + 52 + (12 if q > 11 else 0) for q in quality)
        for layer in track["harmony"]:
            if not plays(layer["part"], bar):
                continue
            for s, length in layer["rhythm"]:
                notes = voicing
                if layer.get("arp"):
                    notes = [voicing[(s // layer["arp"]) % len(voicing)] + 12 * ((s // layer["arp"]) // len(voicing) % 2)]
                for i, pitch in enumerate(notes):
                    x = voice(layer["sound"], pitch + layer.get("shift", 0), length * step, rng)
                    strum = i * layer.get("strum", 0)
                    mix.add(x, when(bar, s) + strum, layer["gain"], (i - len(notes) / 2) * 0.22 if not layer.get("arp") else 0.35 * (-1) ** (s // layer["arp"]),
                            layer.get("send", 0.3), ducked=True)
        if plays("bass", bar):
            for s, length, offset in track["bass"]["rhythm"]:
                mix.add(voice(track["bass"]["sound"], root + (36 if root < 8 else 24) + offset, length * step, rng), when(bar, s), track["bass"]["gain"], ducked=True)
        if plays("drums", bar):
            fill = bar % 8 == 7
            for name, hits in track["drums"].items():
                if fill and name in ("kick", "softkick") and len(hits) > 2:
                    hits = hits[:2]
                for s in hits:
                    human = 1 if track.get("robot") else 0.82 + 0.3 * rng.random()
                    gain = track.get("drum_gain", 1) * human * (0.6 if name in ("hat", "shaker") and s % 4 else 1)
                    pan = {"hat": 0.25, "shaker": -0.3, "openhat": 0.2, "rim": -0.15}.get(name, 0)
                    mix.add(kits[name], when(bar, s), gain, pan, 0.22 if name in ("snare", "clap", "snap", "rim") else 0.03)
            if fill and track.get("fills", True):
                for s in (12, 14, 15):
                    mix.add(drum("snare", rng), when(bar, s), 0.35 + s * 0.02, 0, 0.2)
        if bar % 4 == 0 and bar > 0 and plays("drums", bar) and not plays("drums", bar - 1):
            mix.add(drum("crash", rng), when(bar, 0), 0.8, 0, 0.4)
        if track.get("boom") and bar % 4 == 0:
            mix.add(drum("boom", rng), when(bar, 0), 0.8, 0, 0.4)

    for part in track["melodies"]:
        notes = melody(rng, chords, scale_of(progression), steps, part["density"], part["low"], part["high"])
        for position, pitch, length in notes:
            bar, s = divmod(position, steps)
            if plays(part["part"], bar):
                mix.add(voice(part["sound"], pitch, length * step * 0.95, rng), when(bar, s), part["gain"], part.get("pan", 0), part.get("send", 0.45))
    return mix.finish(total, track.get("room", 1.8), rng)


every = lambda n: [(i, n) for i in range(0, 16, n)]
TRACKS = [
    dict(id="sloneczny-poranek", seed=11, bpm=112, bars=24, chords=["C", "G", "Am", "F"], duck=0.25,
         parts=dict(strum=range(6), drums=[1, 2, 3, 4], bass=[1, 2, 3, 4], tune=[1, 2, 4], bell=[2, 4, 5]),
         harmony=[dict(part="strum", sound="pluck", rhythm=[(0, 4), (4, 2), (6, 4), (10, 2), (12, 2), (14, 2)], gain=0.75, shift=12, strum=0.012)],
         bass=dict(sound="bass", gain=0.8, rhythm=[(0, 5, 0), (6, 3, 0), (10, 5, 7)]),
         drums=dict(kick=[0, 8, 10], clap=[4, 12], shaker=list(range(0, 16, 2))),
         melodies=[dict(part="tune", sound="flute", density=0.3, low=72, high=86, gain=0.9), dict(part="bell", sound="bell", density=0.18, low=79, high=93, gain=0.5, pan=0.3)]),
    dict(id="neonowe-miasto", seed=22, bpm=100, bars=24, chords=["Am", "F", "C", "G"], duck=0.6, room=2.4, robot=True,
         parts=dict(pad=range(6), arp=[0, 1, 2, 3, 4, 5], drums=[1, 2, 3, 4], bass=[1, 2, 3, 4], tune=[2, 4]),
         harmony=[dict(part="pad", sound="pad", rhythm=[(0, 16)], gain=0.9, send=0.5), dict(part="arp", sound="pluck", rhythm=every(1), arp=1, gain=0.5, shift=12)],
         bass=dict(sound="synthbass", gain=0.75, rhythm=[(i, 2, 0) for i in range(0, 16, 2)]),
         drums=dict(kick=[0, 4, 8, 12], snare=[4, 12], hat=list(range(0, 16, 2))),
         melodies=[dict(part="tune", sound="lead", density=0.24, low=69, high=84, gain=0.85, send=0.6)]),
    dict(id="kawa-i-deszcz", seed=33, bpm=78, bars=16, chords=["Dm9", "G7", "Cmaj9", "Am7"], swing=0.35, duck=0.25,
         parts=dict(keys=range(4), drums=[0, 1, 2, 3], bass=[0, 1, 2, 3], tune=[1, 3]),
         harmony=[dict(part="keys", sound="keys", rhythm=[(0, 7), (10, 5)], gain=0.62, strum=0.02, send=0.35)],
         bass=dict(sound="bass", gain=0.8, rhythm=[(0, 6, 0), (7, 2, 0), (10, 4, 7)]), fills=False, drum_gain=0.75,
         drums=dict(softkick=[0, 7, 10], rim=[4, 12], hat=list(range(0, 16, 2)) + [15]),
         melodies=[dict(part="tune", sound="bell", density=0.2, low=72, high=86, gain=0.55, send=0.7)]),
    dict(id="pelny-gaz", seed=44, bpm=126, bars=28, chords=["Fm", "C#", "G#", "D#"], duck=0.8, robot=True,
         parts=dict(pad=[0, 3, 6], stab=[1, 2, 4, 5], drums=[1, 2, 4, 5], bass=[1, 2, 4, 5], tune=[2, 3, 5]),
         harmony=[dict(part="pad", sound="pad", rhythm=[(0, 16)], gain=1.0, send=0.5), dict(part="stab", sound="lead", rhythm=[(0, 2), (3, 2), (6, 2), (10, 2), (12, 3)], gain=0.42, shift=12)],
         bass=dict(sound="synthbass", gain=0.9, rhythm=[(2, 2, 0), (6, 2, 0), (10, 2, 0), (14, 2, 12)]),
         drums=dict(kick=[0, 4, 8, 12], clap=[4, 12], openhat=[2, 6, 10, 14], hat=list(range(16))),
         melodies=[dict(part="tune", sound="pluck", density=0.36, low=72, high=87, gain=0.9, send=0.5)]),
    dict(id="wielki-final", seed=55, bpm=88, bars=20, chords=["Dm", "A#", "F", "C"], room=3.4, boom=True,
         parts=dict(low=range(5), pulse=[1, 2, 3, 4], drums=[2, 3, 4], bass=[1, 2, 3, 4], tune=[1, 2, 3, 4], choir=[3, 4]),
         harmony=[dict(part="low", sound="strings", rhythm=[(0, 16)], gain=0.9, send=0.6), dict(part="pulse", sound="strings", rhythm=every(2), gain=0.4, shift=12, send=0.4),
                  dict(part="choir", sound="choir", rhythm=[(0, 16)], gain=0.9, shift=12, send=0.7)],
         bass=dict(sound="bass", gain=0.8, rhythm=[(0, 8, 0), (8, 8, 0)]),
         drums=dict(kick=[0, 3, 6, 8, 11, 14], snare=[4, 12, 15]),
         melodies=[dict(part="tune", sound="strings", density=0.16, low=74, high=89, gain=1.0, send=0.7)]),
    dict(id="spacer-w-chmurach", seed=66, bpm=68, bars=14, chords=["Cmaj9", "Am9", "Fmaj9", "G"], room=4.5,
         parts=dict(pad=range(4), arp=range(4), bass=[1, 2, 3], tune=[1, 2, 3], drums=[]),
         harmony=[dict(part="pad", sound="choir", rhythm=[(0, 16)], gain=0.9, send=0.8), dict(part="pad", sound="pad", rhythm=[(0, 16)], gain=0.45, send=0.8),
                  dict(part="arp", sound="bell", rhythm=every(2), arp=2, gain=0.3, shift=12, send=0.9)],
         bass=dict(sound="bass", gain=0.5, rhythm=[(0, 15, 0)]), drums={},
         melodies=[dict(part="tune", sound="flute", density=0.1, low=72, high=86, gain=0.7, send=0.9)]),
    dict(id="nocny-blok", seed=77, bpm=142, bars=32, chords=["C#m", "C#m", "A", "G#m"], room=2.2, robot=True, fills=False,
         parts=dict(keys=range(8), drums=[1, 2, 3, 5, 6, 7], bass=[1, 2, 3, 5, 6, 7], tune=[2, 3, 4, 6, 7]),
         harmony=[dict(part="keys", sound="bell", rhythm=[(0, 6), (6, 6), (12, 4)], gain=0.45, shift=12, send=0.5)],
         bass=dict(sound="sub", gain=0.95, rhythm=[(0, 6, 0), (7, 3, 0), (10, 5, 0)]),
         drums=dict(kick=[0, 7, 10], clap=[8], hat=[0, 2, 4, 6, 7, 8, 10, 12, 13, 14, 15], openhat=[6]),
         melodies=[dict(part="tune", sound="pluck", density=0.18, low=73, high=88, gain=0.7, send=0.6)]),
    dict(id="piksele", seed=88, bpm=150, bars=32, chords=["C", "Am", "F", "G"], robot=True, room=0.7,
         parts=dict(arp=range(8), drums=[1, 2, 3, 4, 5, 6, 7], bass=range(8), tune=[1, 2, 3, 5, 6, 7]),
         harmony=[dict(part="arp", sound="chip", rhythm=every(1), arp=1, gain=0.32, shift=12, send=0.1)],
         bass=dict(sound="chip", gain=0.9, rhythm=[(i, 2, 12 if i % 4 else 0) for i in range(0, 16, 2)]),
         drums=dict(kick=[0, 8], snare=[4, 12], hat=list(range(0, 16, 2))), drum_gain=0.7,
         melodies=[dict(part="tune", sound="chip", density=0.4, low=72, high=88, gain=0.95, send=0.15)]),
    dict(id="zachod-slonca", seed=99, bpm=104, bars=24, chords=["F", "G", "Am", "C"], duck=0.55,
         parts=dict(pad=[0, 1, 2, 3, 4, 5], mallet=[0, 1, 2, 3, 4], drums=[1, 2, 3, 4], bass=[1, 2, 3, 4], tune=[2, 4, 5]),
         harmony=[dict(part="pad", sound="pad", rhythm=[(0, 16)], gain=0.5, send=0.5), dict(part="mallet", sound="pizz", rhythm=[(0, 2), (3, 2), (6, 2), (8, 2), (11, 2), (14, 2)], gain=0.9, shift=12, send=0.3)],
         bass=dict(sound="bass", gain=0.85, rhythm=[(0, 3, 0), (3, 3, 0), (6, 2, 0), (11, 4, 0)]),
         drums=dict(kick=[0, 4, 8, 12], snap=[4, 12], shaker=list(range(16)), openhat=[2, 10]),
         melodies=[dict(part="tune", sound="flute", density=0.3, low=72, high=88, gain=0.85, send=0.5)]),
    dict(id="na-palcach", seed=111, bpm=98, bars=20, chords=["Em", "Em", "Am", "B7"], swing=0.25, room=1.1,
         parts=dict(pizz=range(5), drums=[1, 2, 3, 4], bass=range(5), tune=[0, 1, 2, 3, 4], bell=[2, 4]),
         harmony=[dict(part="pizz", sound="pizz", rhythm=[(4, 2), (12, 2)], gain=0.9, shift=12)],
         bass=dict(sound="bass", gain=0.75, rhythm=[(0, 2, 0), (6, 1, 0), (8, 2, 7), (14, 1, 5)]),
         drums=dict(softkick=[0, 8], snap=[4, 12], shaker=[2, 6, 10, 14]), fills=False,
         melodies=[dict(part="tune", sound="pizz", density=0.32, low=71, high=86, gain=1.15, send=0.25), dict(part="bell", sound="bell", density=0.12, low=83, high=95, gain=0.4, pan=-0.3)]),
]

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for track in TRACKS:
        if len(sys.argv) > 1 and track["id"] not in sys.argv[1:]:
            continue
        audio = render(track)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
                        "-c:a", "libmp3lame", "-b:a", "128k", "-map_metadata", "-1", str(OUT / f"{track['id']}.mp3")],
                       input=audio.T.astype(np.float32).tobytes(), check=True)
        print(track["id"], f"{audio.shape[1] / SR:.1f} s, bpm {track['bpm']}")
