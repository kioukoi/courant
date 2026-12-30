// Sons synthétisés (aucun fichier audio). Le contexte démarre au premier toucher, comme l'exigent les navigateurs.
import type { App } from './app';
export class Sound {
  private ctx: AudioContext | null = null; private out!: GainNode; private hum: { g: GainNode; o: OscillatorNode[] } | null = null; private last = new Map<string, number>();
  constructor(private app: App) { addEventListener('pointerdown', () => this.start(), { capture: true }); }
  private start() {
    if (!this.app.prefs.sound) return; if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {}); return; }
    try { this.ctx = new AudioContext(); this.out = this.ctx.createGain(); this.out.connect(this.ctx.destination); this.volume(); const g = this.ctx.createGain(); g.gain.value = 0; g.connect(this.out); const o = [50, 100, 150].map((f, k) => { const q = this.ctx!.createOscillator(), a = this.ctx!.createGain(); q.frequency.value = f; a.gain.value = [.5, .25, .08][k]; q.connect(a).connect(g); q.start(); return q; }); this.hum = { g, o }; } catch { this.ctx = null; }
  }
  volume() { if (this.ctx) this.out.gain.value = this.app.prefs.sound ? this.app.prefs.volume * .5 : 0; }
  /** Bourdonnement discret du réseau : monte avec la charge. */
  ambient(load: number, on: boolean) { if (this.ctx && this.hum) this.hum.g.gain.setTargetAtTime(on ? .015 + Math.min(1.2, load) * .035 : 0, this.ctx.currentTime, .6); }
  private tone(f: number, t: number, d: number, type: OscillatorType = 'sine', v = .2, to = f) { const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), a = c.currentTime + t; o.type = type; o.frequency.setValueAtTime(f, a); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), a + d); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v, a + .012); g.gain.exponentialRampToValueAtTime(.0008, a + d); o.connect(g).connect(this.out); o.start(a); o.stop(a + d + .05); }
  private noise(t: number, d: number, v: number, f: number, q = 1, type: BiquadFilterType = 'bandpass') { const c = this.ctx!, n = c.sampleRate * d | 0, b = c.createBuffer(1, n, c.sampleRate), x = b.getChannelData(0); for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2); const s = c.createBufferSource(), w = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; w.type = type; w.frequency.value = f; w.Q.value = q; g.gain.value = v; s.connect(w).connect(g).connect(this.out); s.start(c.currentTime + t); }
  play(k: string) {
    if (!this.ctx || !this.app.prefs.sound || this.ctx.state !== 'running') return; const now = this.ctx.currentTime; if (now - (this.last.get(k) ?? -9) < .12) return; this.last.set(k, now);
    if (k === 'tap') this.tone(520, 0, .05, 'triangle', .1, 700);
    else if (k === 'build') { this.noise(0, .16, .5, 220, .8); this.tone(150, 0, .16, 'square', .1, 70); this.noise(.17, .12, .35, 500); }
    else if (k === 'line') { this.noise(0, .1, .3, 3200, 4); this.tone(320, 0, .22, 'sawtooth', .06, 960); }
    else if (k === 'done') [523, 659, 784].forEach((f, i) => this.tone(f, i * .08, .3, 'triangle', .16));
    else if (k === 'win') [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * .11, .5, 'triangle', .17));
    else if (k === 'warn') { this.tone(660, 0, .14, 'square', .07); this.tone(660, .2, .14, 'square', .07); }
    else if (k === 'alarm') for (let i = 0; i < 3; i++) this.tone(440, i * .5, .45, 'sawtooth', .1, 760);
    else if (k === 'dark') { this.tone(220, 0, 1.4, 'sawtooth', .2, 28); this.noise(0, .4, .5, 900); }
    else if (k === 'zap') for (let i = 0; i < 4; i++) this.noise(i * .05, .06, .5, 2400 + i * 700, 3);
    else if (k === 'thunder') { this.noise(0, 1.8, .9, 130, .5, 'lowpass'); this.noise(0, .14, .4, 1800); }
    else if (k === 'bad') this.tone(200, 0, .25, 'square', .09, 120);
    else if (k === 'coin') { this.tone(988, 0, .09, 'square', .07); this.tone(1319, .08, .3, 'square', .07); }
  }
}
