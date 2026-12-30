// Musique d'ambiance composée par le jeu : aucun fichier audio. Chaque époque a ses accords, son tempo et ses instruments.
export type Mood = '1900' | '1950' | '2000' | 'crisis';
interface Style { bpm: number; beats: number; swing: number; chords: number[][]; scale: number[]; lead: 'box' | 'keys' | 'synth' | 'pulse'; low: number }
// Notes MIDI. Chaque ligne est un accord tenu une mesure.
const STYLES: Record<Mood, Style> = {
  '1900': { bpm: 88, beats: 3, swing: 0, lead: 'box', low: 1500, scale: [65, 67, 69, 72, 74, 77, 79, 81, 84], chords: [[53, 57, 60], [50, 57, 62], [46, 53, 62], [48, 55, 58], [53, 57, 60], [57, 60, 64], [46, 53, 58], [48, 52, 58], [50, 53, 57], [46, 50, 57], [55, 58, 62], [48, 55, 60], [53, 57, 60], [50, 57, 60], [55, 58, 60], [48, 52, 58]] },
  '1950': { bpm: 78, beats: 4, swing: .16, lead: 'keys', low: 1700, scale: [62, 64, 67, 69, 71, 74, 76, 79, 81], chords: [[50, 53, 57, 60, 64], [43, 53, 57, 59, 64], [48, 52, 55, 59, 62], [45, 55, 59, 60, 64], [50, 53, 57, 60, 64], [43, 53, 57, 59, 62], [52, 55, 59, 62], [45, 55, 61, 64], [53, 57, 60, 64], [53, 56, 60, 62], [48, 52, 55, 59], [45, 55, 59, 60]] },
  '2000': { bpm: 84, beats: 4, swing: 0, lead: 'synth', low: 2100, scale: [62, 64, 66, 69, 71, 74, 76, 78, 81], chords: [[50, 57, 62, 66], [50, 57, 62, 66], [47, 54, 62, 66], [47, 54, 62, 64], [43, 50, 59, 66], [43, 50, 59, 62], [45, 52, 61, 64], [45, 52, 59, 64]] },
  crisis: { bpm: 104, beats: 4, swing: 0, lead: 'pulse', low: 900, scale: [62, 65, 69, 70], chords: [[38, 50, 57], [38, 50, 58], [36, 48, 55], [34, 46, 53]] },
};
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class Music {
  mood: Mood = '1900'; night = 0;
  readonly out: GainNode; private dry: BiquadFilterNode; private wet: GainNode; private next = 0; private bar = 0; private seed = 7; private motif: [number, number][] = []; private step = 4;
  constructor(private c: BaseAudioContext, dest: AudioNode) {
    this.out = c.createGain(); this.dry = c.createBiquadFilter(); this.dry.type = 'lowpass'; this.dry.frequency.value = 5200; this.wet = c.createGain(); this.wet.gain.value = .34;
    const rv = c.createConvolver(), n = c.sampleRate * 2.6 | 0, b = c.createBuffer(2, n, c.sampleRate); for (let k = 0; k < 2; k++) { const x = b.getChannelData(k); let l = 0; for (let i = 0; i < n; i++) { l += ((Math.random() * 2 - 1) - l) * .35; x[i] = l * Math.pow(1 - i / n, 3.2); } } rv.buffer = b;
    this.dry.connect(this.out); this.dry.connect(rv).connect(this.wet).connect(this.out); this.out.connect(dest);
  }
  private rnd() { this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff; return this.seed / 0x7fffffff; }
  setMood(m: Mood) { if (m === this.mood) return; this.mood = m; this.bar = 0; this.motif = []; this.next = Math.min(this.next, this.c.currentTime + .25); }
  /** Prépare les mesures à venir jusqu'à l'instant donné. */
  fill(until: number) { if (this.next < this.c.currentTime) this.next = this.c.currentTime + .12; while (this.next < until) this.next += this.measure(this.next); }
  private voice(type: OscillatorType, f: number, t: number, a: number, d: number, v: number, det = 0, cut = 0) {
    const c = this.c, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; o.detune.value = det; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.setTargetAtTime(0, t + a, d / 3.2);
    if (cut) { const q = c.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = cut; o.connect(q).connect(g); } else o.connect(g); g.connect(this.dry); o.start(t); o.stop(t + a + d * 1.7);
  }
  private pad(notes: number[], t: number, d: number, v: number, cut: number) {
    const c = this.c, q = c.createBiquadFilter(), g = c.createGain(); q.type = 'lowpass'; q.frequency.setValueAtTime(cut * .55, t); q.frequency.linearRampToValueAtTime(cut, t + d * .5); q.frequency.linearRampToValueAtTime(cut * .6, t + d * 1.2);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + d * .35); g.gain.setValueAtTime(v, t + d * .8); g.gain.linearRampToValueAtTime(0, t + d * 1.35); q.connect(g).connect(this.dry);
    for (const m of notes) for (const det of [-6, 5]) { const o = c.createOscillator(); o.type = this.mood === '2000' ? 'sawtooth' : 'triangle'; o.frequency.value = hz(m); o.detune.value = det; o.connect(q); o.start(t); o.stop(t + d * 1.4); }
  }
  private lead(m: number, t: number, d: number, v: number) {
    const f = hz(m), L = STYLES[this.mood].lead;
    if (L === 'box') { this.voice('sine', f * 2, t, .004, 1.5, v * .5); this.voice('sine', f * 6.02, t, .002, .28, v * .13); this.voice('triangle', f, t, .006, 1.1, v * .35); }
    else if (L === 'keys') { this.voice('sine', f, t, .008, 1.5, v * .8); this.voice('sine', f * 2, t, .004, .5, v * .26); this.voice('sine', f * 7, t, .002, .09, v * .1); }
    else if (L === 'synth') { this.voice('triangle', f, t, .01, .9, v * .6, 4, 2600); this.voice('sawtooth', f, t, .01, .5, v * .14, -5, 1500); }
    else this.voice('square', f, t, .005, d * .6, v * .22, 0, 1100);
  }
  private brush(t: number, v: number, f: number) { const c = this.c, n = c.sampleRate * .09 | 0, b = c.createBuffer(1, n, c.sampleRate), x = b.getChannelData(0); for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.5); const s = c.createBufferSource(), q = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; q.type = 'highpass'; q.frequency.value = f; g.gain.value = v; s.connect(q).connect(g).connect(this.dry); s.start(t); }
  /** Une mesure : nappe, basse, accompagnement, puis une phrase mélodique reprise et variée. */
  private measure(t: number): number {
    const S = STYLES[this.mood], beat = 60 / S.bpm, D = beat * S.beats, k = this.bar++, ch = S.chords[k % S.chords.length], sec = Math.floor(k / 8), soft = 1 - this.night * .35, sw = (b: number) => t + (b + (b % 1 ? S.swing : 0)) * beat;
    if (this.mood === 'crisis') {
      this.pad(ch, t, D, .035, S.low); for (let b = 0; b < 8; b++) this.voice('triangle', hz(ch[0]), t + b * beat / 2, .005, .22, b % 4 ? .1 : .17, 0, 420); for (const b of [0, 1.5, 3]) this.lead(S.scale[(k + Math.floor(b)) % S.scale.length], t + b * beat, .3, .12); for (let b = 0; b < 4; b++) this.brush(t + b * beat, b % 2 ? .05 : .025, 5000); return D;
    }
    this.pad(ch.slice(1), t, D, (this.mood === '2000' ? .011 : .026) * soft, S.low * (1 - this.night * .4)); this.voice('triangle', hz(ch[0] - (ch[0] > 50 ? 12 : 0)), t, .02, D * .8, .13 * soft, 0, 500);
    if (this.mood === '1900') { for (const b of [1, 2]) for (const m of ch.slice(1)) this.voice('triangle', hz(m + 12), t + b * beat, .012, .42, .024 * soft, 0, 1600); }
    else if (this.mood === '1950') { for (const m of ch.slice(1)) { this.voice('sine', hz(m), sw(0), .015, 1.3, .035 * soft); if (k % 2) this.voice('sine', hz(m), sw(2.5), .012, .6, .025 * soft); } this.voice('triangle', hz(ch[0] - 5 > 40 ? ch[0] - 5 : ch[0] + 7), t + 2 * beat, .02, beat * 1.6, .1 * soft, 0, 480); for (let b = 0; b < 4; b++) this.brush(t + b * beat, (b % 2 ? .022 : .012) * soft, 6500); this.brush(sw(3.5), .009, 7000); }
    else for (let b = 0; b < 8; b++) { const m = ch[1 + (b * 3 + k) % (ch.length - 1)] + (b % 4 === 3 ? 24 : 12); this.voice('triangle', hz(m), t + b * beat / 2, .006, .42, (b % 4 ? .024 : .036) * soft, 0, 1900 + 500 * Math.sin(k / 3)); }
    // phrase : quatre mesures, reprises avec de petites variations ; une section sur trois reste sans mélodie
    if (sec % 3 === 2 || (this.night > .6 && k % 4 === 3)) return D;
    if (!this.motif.length || k % 16 === 0) { this.motif = []; for (let m = 0; m < 4; m++) { let b = this.rnd() < .25 ? .5 : 0; while (b < S.beats) { const jump = Math.round((this.rnd() - .5) * 3.4); this.motif.push([m * S.beats + b, jump]); b += [.5, 1, 1, 1.5, 2][this.rnd() * 5 | 0] * (m === 3 ? 1.6 : 1); } } }
    const from = (k % 4) * S.beats, pc = new Set(ch.map(x => x % 12)); if (k % 4 === 0) this.step = 3 + (this.rnd() * 3 | 0);
    for (const [b, j] of this.motif) if (b >= from && b < from + S.beats) {
      this.step = Math.max(0, Math.min(S.scale.length - 1, this.step + j)); let n = S.scale[this.step]; if (b === from && !pc.has(n % 12)) { const near = S.scale.filter(x => pc.has(x % 12)).sort((x, y) => Math.abs(x - n) - Math.abs(y - n))[0]; if (near) { n = near; this.step = S.scale.indexOf(near); } }
      if (this.rnd() < this.night * .35) continue; this.lead(n, sw(b - from), beat, (.1 + this.rnd() * .035) * soft);
    }
    return D;
  }
}
