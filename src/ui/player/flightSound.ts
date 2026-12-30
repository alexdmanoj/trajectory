/**
 * The sounds of a flight, made on the spot with the browser's audio (there are no recordings): the motor's roar, the air rushing past, the pop of
 * the ejection charge, the bang and clatter of a crash, and a splash. They are made up to sound right, not measured.
 */
export class FlightSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private roar: { gain: GainNode; low: BiquadFilterNode } | null = null;
  private air: { gain: GainNode; band: BiquadFilterNode } | null = null;

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC(), master = ctx.createGain(), squash = ctx.createDynamicsCompressor();
      master.gain.value = 0.5; master.connect(squash); squash.connect(ctx.destination);
      // brown-ish noise: deep and rough, the way a jet sounds
      const n = ctx.sampleRate * 3, noise = ctx.createBuffer(1, n, ctx.sampleRate), d = noise.getChannelData(0);
      for (let i = 0, b = 0; i < n; i++) { const w = Math.random() * 2 - 1; b = (b + 0.03 * w) / 1.03; d[i] = b * 2.6 + w * 0.22; }
      const loop = (to: AudioNode) => { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; s.connect(to); s.start(0, Math.random() * 2); };
      const low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 500;
      const rg = ctx.createGain(); rg.gain.value = 0; low.connect(rg); rg.connect(master); loop(low);
      const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.Q.value = 0.7; band.frequency.value = 700;
      const ag = ctx.createGain(); ag.gain.value = 0; band.connect(ag); ag.connect(master); loop(band);
      this.ctx = ctx; this.master = master; this.noise = noise; this.roar = { gain: rg, low }; this.air = { gain: ag, band };
      return ctx;
    } catch { return null; }
  }

  /** Every frame: how hard the motor pushes (N), and how fast the air goes past (m/s). `on` false is silence. */
  set(on: boolean, thrust: number, speed: number) {
    if (!on) { if (this.ctx) { this.roar!.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04); this.air!.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08); } return; }
    if (thrust < 0.3 && speed < 6 && !this.ctx) return;
    const ctx = this.ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const t = ctx.currentTime, big = Math.min(Math.log10(1 + Math.max(thrust, 0)) / 3.2, 1); // a C6 hisses, an L roars
    this.roar!.gain.gain.setTargetAtTime(thrust > 0.3 ? 0.25 + 0.6 * big : 0, t, 0.03);
    this.roar!.low.frequency.setTargetAtTime(2600 - 1900 * big, t, 0.05);
    this.air!.gain.gain.setTargetAtTime(Math.min(Math.max(speed - 5, 0) / 160, 1) ** 1.2 * 0.7, t, 0.08);
    this.air!.band.frequency.setTargetAtTime(350 + Math.min(speed, 300) * 6, t, 0.08);
  }

  private burst(at: number, length: number, level: number, type: BiquadFilterType, from: number, to: number, q = 0.7) {
    const ctx = this.ctx!, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + length);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(level, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    s.connect(f); f.connect(g); g.connect(this.master!); s.start(at, Math.random() * 1.5, length + 0.1);
  }

  /** The ejection charge. */
  pop() { const ctx = this.ensure(); if (ctx) this.burst(ctx.currentTime, 0.16, 0.9, 'lowpass', 2400, 300); }

  /** Hitting the ground: a crack, a deep thump, a rolling tail and the pieces raining down. `size` is about the rocket's length in metres. */
  crash(size: number) {
    const ctx = this.ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const t = ctx.currentTime + 0.01, big = Math.min(0.55 + size * 0.2, 1.2), o = ctx.createOscillator(), g = ctx.createGain();
    this.burst(t, 0.09, 1.3, 'highpass', 2600, 900);
    this.burst(t, 1.1 + big * 0.8, 2.4 * big, 'lowpass', 1500, 70);
    this.burst(t + 0.12, 2.6, 0.7 * big, 'lowpass', 420, 60);
    o.frequency.setValueAtTime(92 / big ** 0.5, t); o.frequency.exponentialRampToValueAtTime(26, t + 0.9);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1.3 * big, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 1);
    o.connect(g); g.connect(this.master!); o.start(t); o.stop(t + 1.1);
    for (let i = 0; i < 13; i++) { const f = 700 + Math.random() * 2600; this.burst(t + 0.5 + Math.random() ** 1.4 * 1.9, 0.03 + Math.random() * 0.05, 0.12 + Math.random() * 0.3, 'bandpass', f, f * 0.7, 5); }
    for (let i = 0; i < 34; i++) this.burst(t + 0.7 + Math.random() * 4.6, 0.012 + Math.random() * 0.02, 0.05 + Math.random() * 0.12, 'highpass', 1800, 1500); // the fire crackling
  }

  /** Hitting water: a slap, a rush of spray that falls back, and bubbles coming up. `size` is about half the width of the hole it knocks, in metres. */
  splash(size: number) {
    const ctx = this.ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const t = ctx.currentTime + 0.01, big = Math.min(0.35 + size * 1.5, 1.2), long = 0.5 + Math.min(size, 1.2);
    this.burst(t, 0.12 + 0.1 * big, 1.6 * big, 'lowpass', 1300, 160);
    this.burst(t + 0.02, long, 0.8 * big, 'bandpass', 900, 2600, 0.5);
    this.burst(t + 0.25 * long, long * 1.6, 0.45 * big, 'highpass', 1500, 3200);
    for (let i = 0; i < 9 + 12 * big; i++) { // drops falling back and bubbles: short notes that go up
      const at = t + 0.25 + Math.random() ** 1.3 * (1.2 + long), f = (320 + Math.random() * 700) / (0.6 + big * 0.5), o = ctx.createOscillator(), g = ctx.createGain(), n = 0.03 + Math.random() * 0.06;
      o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(f * (1.5 + Math.random()), at + n);
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.05 + 0.1 * Math.random() * big, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + n);
      o.connect(g); g.connect(this.master!); o.start(at); o.stop(at + n + 0.02);
    }
  }

  dispose() { void this.ctx?.close().catch(() => undefined); this.ctx = null; this.roar = this.air = null; }
}
