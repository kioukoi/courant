// Sons et ambiance synthétisés (aucun fichier audio). Le contexte démarre au premier appui, comme l'exigent les navigateurs.
import type { App } from './app';
import { Mood, Music } from './music';
export interface Scape { load: number; on: boolean; day: number; wind: number; rain: number; mood: Mood; playing: boolean; pan: number }
type Loop = { g: GainNode; f: BiquadFilterNode; p: StereoPannerNode };
export class Sound {
  static Music = Music;
  private ctx: AudioContext | null = null; private fx!: GainNode; private amb!: GainNode; private mus!: GainNode; private music: Music | null = null; private hum: GainNode | null = null; private wind!: Loop; private rain!: Loop; private last = new Map<string, number>(); private life = 0; private now: Scape = { load: 0, on: false, day: 1, wind: .5, rain: 0, mood: '1900', playing: false, pan: 0 };
  constructor(private app: App) {
    // plusieurs gestes : au doigt, « pointerdown » seul ne suffit pas à autoriser le son
    for (const e of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(e, () => this.start(), { capture: true });
    document.addEventListener('visibilitychange', () => { if (!this.ctx) return; void (document.hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => {}); });
    setInterval(() => { if (this.ctx?.state === 'running' && this.app.prefs.music) this.music!.fill(this.ctx.currentTime + 1.2); }, 250);
  }
  get state() { return this.ctx?.state ?? 'none'; }
  private start() {
    const P = this.app.prefs; if (!P.sound && !P.music) return; if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume().catch(() => {}); return; }
    try {
      const c = this.ctx = new AudioContext(), press = c.createDynamicsCompressor(); press.threshold.value = -16; press.ratio.value = 5; press.connect(c.destination);
      const bus = () => { const g = c.createGain(); g.gain.value = 0; g.connect(press); return g; }; this.fx = bus(); this.amb = bus(); this.mus = bus(); this.music = new Music(c, this.mus); this.music.mood = this.now.mood;
      this.hum = c.createGain(); this.hum.gain.value = 0; this.hum.connect(this.amb); [50, 100, 150].forEach((f, k) => { const q = c.createOscillator(), a = c.createGain(); q.frequency.value = f; a.gain.value = [.5, .25, .08][k]; q.connect(a).connect(this.hum!); q.start(); });
      const n = c.sampleRate * 4, b = c.createBuffer(1, n, c.sampleRate), x = b.getChannelData(0); for (let i = 0; i < n; i++) x[i] = Math.random() * 2 - 1; for (let i = 0; i < 2000; i++) x[i] = x[i] * i / 2000 + x[n - 2000 + i] * (1 - i / 2000);
      const loop = (type: BiquadFilterType, f: number, q: number): Loop => { const s = c.createBufferSource(), w = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(); s.buffer = b; s.loop = true; w.type = type; w.frequency.value = f; w.Q.value = q; g.gain.value = 0; s.connect(w).connect(g).connect(p).connect(this.amb); s.start(); return { g, f: w, p }; };
      this.wind = loop('bandpass', 380, .7); this.rain = loop('highpass', 2600, .3); this.volume();
    } catch { this.ctx = null; }
  }
  volume() { if (!this.ctx) return; const P = this.app.prefs, t = this.ctx.currentTime; for (const [g, k] of [[this.fx, 1.6], [this.amb, 1.5]] as [GainNode, number][]) g.gain.setTargetAtTime(P.sound ? P.volume * k : 0, t, .05); this.mus.gain.setTargetAtTime(P.music ? P.musicVol * 1.8 * (this.now.playing ? 1 : .6) : 0, t, .4); }
  /** Appelé dix fois par seconde : l'ambiance suit le vent, la pluie, l'heure et la charge du réseau. */
  scape(s: Scape) {
    const old = this.now; this.now = s; const c = this.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime, gust = .75 + .25 * Math.sin(t * .7) + .2 * Math.sin(t * 1.9 + 1), go = s.playing ? 1 : .35;
    if (old.playing !== s.playing) this.volume(); if (this.music) { this.music.setMood(s.mood); this.music.night = 1 - s.day; }
    this.hum!.gain.setTargetAtTime(s.on ? .012 + Math.min(1.2, s.load) * .03 : 0, t, .6); this.wind.g.gain.setTargetAtTime(Math.max(0, s.wind - .2) * .2 * gust * go, t, .5); this.wind.f.frequency.setTargetAtTime(240 + s.wind * 460 * gust, t, .5); this.wind.p.pan.setTargetAtTime(s.pan * .7, t, 1); this.rain.g.gain.setTargetAtTime(s.rain * .1 * go, t, .8);
    if (s.playing && this.app.prefs.sound && t > this.life) { this.life = t + 2.5 + Math.random() * 6; const pan = Math.random() * 1.6 - .8; if (s.rain < .3 && s.mood !== 'crisis') { if (s.day > .6) this.bird(pan); else if (s.day < .3) for (let k = 0; k < 7; k++) this.tone(4300, k * .085, .045, 'sine', .014, 4350, pan); } }
  }
  private bird(pan: number) { const f = 2400 + Math.random() * 1300, n = 2 + Math.random() * 4 | 0; for (let k = 0; k < n; k++) this.tone(f * (1 + Math.random() * .12), k * .13, .09, 'sine', .028, f * (1.15 + Math.random() * .3), pan); }
  private tone(f: number, t: number, d: number, type: OscillatorType = 'sine', v = .2, to = f, pan = 0) { const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), a = c.currentTime + t; o.type = type; o.frequency.setValueAtTime(f, a); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), a + d); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v, a + Math.min(.012, d / 4)); g.gain.exponentialRampToValueAtTime(.0008, a + d); if (pan) { const p = c.createStereoPanner(); p.pan.value = pan; o.connect(g).connect(p).connect(this.fx); } else o.connect(g).connect(this.fx); o.start(a); o.stop(a + d + .05); }
  private noise(t: number, d: number, v: number, f: number, q = 1, type: BiquadFilterType = 'bandpass', to = f) { const c = this.ctx!, n = c.sampleRate * d | 0, b = c.createBuffer(1, n, c.sampleRate), x = b.getChannelData(0), a = c.currentTime + t; for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2); const s = c.createBufferSource(), w = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; w.type = type; w.frequency.setValueAtTime(f, a); w.frequency.exponentialRampToValueAtTime(to, a + d); w.Q.value = q; g.gain.value = v; s.connect(w).connect(g).connect(this.fx); s.start(a); }
  play(k: string) {
    if (!this.ctx || !this.app.prefs.sound || this.ctx.state !== 'running') return; const now = this.ctx.currentTime; if (now - (this.last.get(k) ?? -9) < .12) return; this.last.set(k, now);
    const T = this.tone.bind(this), N = this.noise.bind(this), up = (a: number[], gap: number, d: number, v: number, type: OscillatorType = 'triangle') => a.forEach((f, i) => T(f, i * gap, d, type, v));
    if (k === 'tap') T(520, 0, .06, 'triangle', .13, 700);
    else if (k === 'select') { T(440, 0, .07, 'triangle', .14, 520); T(660, .05, .1, 'triangle', .12); }
    else if (k === 'build') { N(0, .2, .6, 200, .8); T(150, 0, .2, 'square', .13, 60); for (let i = 0; i < 3; i++) { N(.22 + i * .13, .06, .4, 1700, 3); T(880 + i * 60, .22 + i * .13, .06, 'square', .05); } }
    else if (k === 'line') { N(0, .1, .35, 3200, 4); T(280, 0, .35, 'sawtooth', .07, 1100); N(.3, .08, .4, 4200, 5); }
    else if (k === 'done') up([523, 659, 784], .08, .35, .2);
    else if (k === 'power') { T(70, 0, .8, 'sawtooth', .13, 240); up([392, 587, 784], .12, .5, .16); }
    else if (k === 'evolve') { N(0, .5, .16, 700, 1.2, 'bandpass', 3800); up([440, 554, 659, 880], .07, .4, .15); }
    else if (k === 'collapse') { N(0, .7, .9, 420, .6, 'lowpass', 90); T(110, 0, .5, 'square', .12, 32); for (let i = 0; i < 4; i++) N(.12 + i * .11 + Math.random() * .04, .1, .35, 700 + Math.random() * 900, 2); }
    else if (k === 'win') up([392, 523, 659, 784, 1047], .11, .55, .2);
    else if (k === 'goal') { up([659, 784, 988, 1319], .09, .5, .18); T(330, 0, .6, 'sine', .12); }
    else if (k === 'coins') for (let i = 0; i < 9; i++) { T(1180 + i * 70, i * .055, .13, 'square', .045); T(1760 + i * 90, i * .055 + .02, .16, 'sine', .07); }
    else if (k === 'new') { up([784, 1175, 1568], .1, .7, .15, 'sine'); up([392, 587], .1, .7, .1); }
    else if (k === 'boost') { T(130, 0, .5, 'sawtooth', .12, 780); N(0, .5, .3, 500, 1.5, 'bandpass', 5000); up([523, 784, 1047], .07, .4, .16); }
    else if (k === 'event') { T(392, 0, .5, 'triangle', .2); T(466, .16, .5, 'triangle', .2); T(587, .32, .9, 'triangle', .2); N(0, .5, .15, 900, 1); }
    else if (k === 'warn') { T(660, 0, .16, 'square', .09); T(660, .2, .16, 'square', .09); }
    else if (k === 'alarm') for (let i = 0; i < 3; i++) T(440, i * .5, .45, 'sawtooth', .12, 760);
    else if (k === 'dark') { T(220, 0, 1.4, 'sawtooth', .24, 28); N(0, .4, .55, 900); }
    else if (k === 'zap') for (let i = 0; i < 4; i++) N(i * .05, .06, .6, 2400 + i * 700, 3);
    else if (k === 'thunder') { N(0, 1.8, 1, 130, .5, 'lowpass'); N(0, .14, .45, 1800); }
    else if (k === 'bad') T(200, 0, .25, 'square', .11, 120);
    else if (k === 'coin') { T(988, 0, .09, 'square', .08); T(1319, .08, .3, 'square', .08); }
  }
}
