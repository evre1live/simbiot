// Audio: procedural WebAudio synthesis (ambience, footsteps, voices, game cues) with optional recorded samples layered on top.
export const SAMPLE_FILES = []; // filled at build time when recorded effects are bundled: [name, url]

const V = { // voice recipes: [wave, f0, f1, f2, dur, amHz, noise, lpf, vibrato]
  croak: ['square', 120, 105, 95, 0.22, 34, 0.1, 900, 0], squeak: ['sine', 2300, 3100, 2100, 0.12, 0, 0, 8000, 0], hiss: ['none', 0, 0, 0, 0.5, 0, 1, 9000, 0],
  squawk: ['sawtooth', 900, 1500, 800, 0.32, 40, 0.2, 3200, 0], bark: ['sawtooth', 320, 240, 170, 0.16, 0, 0.3, 1600, 0], howl: ['triangle', 380, 640, 500, 1.7, 0, 0.03, 1800, 5],
  screech: ['sawtooth', 1700, 2600, 1500, 0.55, 55, 0.3, 5200, 0], growl: ['sawtooth', 95, 80, 70, 0.8, 26, 0.3, 520, 0], roar: ['sawtooth', 120, 95, 62, 1.3, 19, 0.6, 760, 0],
  bigroar: ['sawtooth', 75, 58, 36, 2.3, 15, 0.8, 620, 0], bellow: ['sawtooth', 160, 140, 105, 1.0, 0, 0.15, 640, 6], trumpet: ['sawtooth', 520, 780, 600, 0.9, 0, 0.1, 2100, 12],
  snort: ['none', 0, 0, 0, 0.26, 0, 1, 520, 0], honk: ['square', 430, 400, 360, 0.26, 0, 0.05, 1500, 0], click: ['sine', 5200, 6800, 4300, 0.05, 0, 0, 12000, 0],
};

export class AudioSys {
  constructor() { this.ctx = null; this.vol = 0.7; this.buf = {}; this.chirpT = 2; this.stepPh = 0; this.ok = false; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = this.vol;
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 18000;
    const comp = c.createDynamicsCompressor(); this.lp.connect(comp); comp.connect(this.master); this.master.connect(c.destination);
    const n = c.sampleRate * 2, nb = c.createBuffer(1, n, c.sampleRate), d = nb.getChannelData(0); let b = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b = b * 0.985 + w * 0.015; d[i] = w * 0.5 + b * 6; }
    this.noise = nb;
    const amb = (type, freq, q) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.lp); s.start(); return { f, g }; };
    this.wind = amb('bandpass', 520, 0.5); this.waterA = amb('lowpass', 900, 0.3); this.deep = amb('lowpass', 180, 0.7); this.leaves = amb('highpass', 3500, 0.3);
    this.ok = true;
    for (const [name, url] of SAMPLE_FILES) fetch(url).then((r) => r.arrayBuffer()).then((a) => c.decodeAudioData(a)).then((buf) => { this.buf[name] = buf; }).catch(() => {});
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }

  env(g, t, a, peak, dur) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
  out(pan, vol) { const c = this.ctx, g = c.createGain(); g.gain.value = vol; if (c.createStereoPanner && pan) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.lp); } else g.connect(this.lp); return g; }
  nz(dest, t, dur, type, f0, f1, peak, q) { const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.Q.value = q || 0.7; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); const g = c.createGain(); this.env(g, t, Math.min(0.03, dur * 0.3), peak, dur); s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.05); }
  tone(dest, t, dur, wave, f0, f1, peak, f2) { const c = this.ctx, o = c.createOscillator(); o.type = wave; o.frequency.setValueAtTime(f0, t); if (f2) { o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.4); o.frequency.exponentialRampToValueAtTime(f2, t + dur); } else o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); const g = c.createGain(); this.env(g, t, Math.min(0.02, dur * 0.3), peak, dur); o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05); return o; }

  sample(name, vol, pan, rate) { const b = this.buf[name]; if (!b) return false; const s = this.ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate || 1; s.connect(this.out(pan, vol)); s.start(); return true; }

  // size: body length in metres (pitch falls with size); vol 0..1; pan -1..1
  voice(kind, size, vol, pan) {
    if (!this.ok || !V[kind] || vol < 0.01) return;
    if (this.sample('v_' + kind, vol, pan, 1)) return;
    const [wave, f0, f1, f2, dur, am, noise, lpf, vib] = V[kind], c = this.ctx, t = c.currentTime + 0.01, k = Math.pow(Math.max(size, 0.1), -0.12);
    const o = this.out(pan, vol * 0.5), f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lpf; f.connect(o);
    let dest = f;
    if (am) { const ag = c.createGain(); ag.gain.value = 0.6; const lfo = c.createOscillator(); lfo.frequency.value = am; const lg = c.createGain(); lg.gain.value = 0.4; lfo.connect(lg); lg.connect(ag.gain); lfo.start(t); lfo.stop(t + dur + 0.1); ag.connect(f); dest = ag; }
    const reps = kind === 'croak' ? 2 : kind === 'click' ? 7 : kind === 'bark' ? 2 : 1;
    for (let r = 0; r < reps; r++) {
      const tt = t + r * (dur + (kind === 'click' ? 0.02 : 0.09));
      if (wave !== 'none') { const osc = this.tone(dest, tt, dur, wave, f0 * k, f1 * k, 0.8, f2 * k); if (vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = vib; lg.gain.value = f0 * 0.03; l.connect(lg); lg.connect(osc.frequency); l.start(tt); l.stop(tt + dur); } }
      if (noise) this.nz(dest, tt, dur, 'bandpass', Math.max(120, lpf * 0.8), Math.max(80, lpf * 0.4), noise * 0.8, 0.6);
    }
  }

  play(name, a, b) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime + 0.005;
    if (this.sample(name, a == null ? 0.8 : a, 0, 1)) return;
    if (name === 'absorb') { const o = this.out(0, 0.55); this.nz(o, t, 0.9, 'bandpass', 260, 2600, 0.8, 2.5); this.tone(o, t, 0.9, 'sine', 70, 210, 0.7); for (let i = 0; i < 6; i++) this.nz(o, t + 0.1 + i * 0.09, 0.07, 'bandpass', 700 + i * 150, 500, 0.5, 6); }
    else if (name === 'reject') { const o = this.out(0, 0.6); this.tone(o, t, 1.0, 'sawtooth', 240, 48, 0.6); this.tone(o, t, 1.0, 'square', 247, 51, 0.3); this.nz(o, t, 0.5, 'bandpass', 1800, 300, 0.7, 1); }
    else if (name === 'level') { const o = this.out(0, 0.4); [392, 523.3, 659.3, 784, 1046.5].forEach((f, i) => { this.tone(o, t + i * 0.09, 0.7, 'triangle', f, f, 0.5); this.tone(o, t + i * 0.09, 0.9, 'sine', f * 2, f * 2, 0.15); }); }
    else if (name === 'form') { const o = this.out(0, 0.4); this.nz(o, t, 0.5, 'bandpass', 2400, 380, 0.6, 1.5); this.tone(o, t + 0.1, 0.6, 'sine', 660, 990, 0.3); }
    else if (name === 'hurt') { const o = this.out(0, 0.6); this.tone(o, t, 0.22, 'sine', 140, 48, 0.9); this.nz(o, t, 0.08, 'highpass', 1500, 1500, 0.4); }
    else if (name === 'step') { const s = a || 0.5, o = this.out(0, Math.min(0.5, 0.06 + s * 0.05) * (b == null ? 1 : b)); this.nz(o, t, 0.05 + Math.min(0.2, s * 0.03), 'lowpass', 2200 / Math.pow(s + 0.3, 0.7), 300 / Math.pow(s + 0.3, 0.5), 0.8); if (s > 1.6) this.tone(o, t, 0.16 + Math.min(0.3, s * 0.03), 'sine', 85 / Math.pow(s, 0.3), 36, 1.0); }
    else if (name === 'splash') { const o = this.out(0, 0.35); this.nz(o, t, 0.5, 'highpass', 900, 500, 0.8); this.nz(o, t, 0.25, 'lowpass', 600, 150, 0.6); }
    else if (name === 'flap') { const o = this.out(0, 0.22 * (a || 1)); this.nz(o, t, 0.16, 'bandpass', 420, 240, 0.9, 1.2); }
    else if (name === 'ui') { const o = this.out(0, 0.15); this.tone(o, t, 0.05, 'sine', 880, 990, 0.6); }
    else if (name === 'sense') { const o = this.out(0, 0.3); this.tone(o, t, 0.9, 'sine', 300, 1200, 0.5); this.nz(o, t, 0.9, 'bandpass', 500, 4000, 0.3, 3); }
    else if (name === 'death') { const o = this.out(0, 0.6); this.tone(o, t, 2.2, 'sawtooth', 110, 30, 0.6); this.nz(o, t, 1.6, 'lowpass', 1200, 80, 0.6); }
  }

  // st: { bw[6], underwater, shore (0..1), alt, speed, day, mode, size, moving, jungle }
  update(dt, st) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime, set = (p, v) => p.setTargetAtTime(v, t, 0.4), bw = st.bw;
    const u = st.underwater ? 1 : 0;
    set(this.lp.frequency, u ? 700 : 18000);
    set(this.wind.g.gain, (1 - u) * (0.035 + bw[2] * 0.07 + bw[4] * 0.1 + Math.min(0.12, st.alt * 0.0012) + Math.min(0.1, st.speed * 0.004)));
    set(this.wind.f.frequency, 380 + bw[4] * 300 + st.speed * 12);
    set(this.waterA.g.gain, (1 - u) * st.shore * 0.12);
    set(this.deep.g.gain, u * 0.5);
    set(this.leaves.g.gain, (1 - u) * (bw[1] * 0.02 + bw[0] * 0.012 + bw[5] * 0.016) * (st.alt < 60 ? 1 : 0));
    this.chirpT -= dt;
    if (this.chirpT <= 0 && !u && st.alt < 80) {
      const life = bw[1] * 1.4 + bw[0] + bw[5] * 0.8 + bw[3] * 0.4;
      this.chirpT = (0.5 + Math.random() * 2.5) / Math.max(0.15, life);
      if (life > 0.2 && !this.buf.amb) {
        const pan = Math.random() * 2 - 1, o = this.out(pan, 0.05 + Math.random() * 0.05), tt = t + 0.02;
        if (st.day > 0.4) { const f = 2400 + Math.random() * 2600, n = 2 + (Math.random() * 4 | 0); for (let i = 0; i < n; i++) this.tone(o, tt + i * 0.11, 0.08, 'sine', f * (1 + 0.1 * Math.random()), f * (1.2 + 0.3 * Math.random()), 0.7); }
        else for (let i = 0; i < 8; i++) this.tone(o, tt + i * 0.055, 0.03, 'sine', 4300, 4300, 0.5);
      }
    }
    if (st.moving && st.mode === 'ground' && !u) {
      this.stepPh += dt * Math.min(5.5, 1.2 + st.speed / Math.max(0.25, st.size * 1.1));
      if (this.stepPh >= 1) { this.stepPh = 0; this.play('step', st.size, st.shallow ? 1.6 : 1); if (st.shallow) this.play('splash'); }
    } else if (st.mode === 'fly' && st.flap) { this.stepPh += dt * st.flap; if (this.stepPh >= 1) { this.stepPh = 0; this.play('flap', Math.min(2, 0.5 + st.size * 0.3)); } }
  }
}
