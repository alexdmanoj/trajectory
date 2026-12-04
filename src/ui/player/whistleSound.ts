/**
 * The whistle's sound, made with the browser's audio: a steady tone with a little breath and wobble in it, whose pitch follows the airspeed and
 * whose loudness follows how hard the air is pushing (speed squared). It is a made-up sound that behaves like a real edge tone; it is not a
 * recording, and a real printed nose will sound different.
 */
export class WhistleSound {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode[] = [];
  private gain: GainNode | null = null;
  private band: BiquadFilterNode | null = null;
  private src: AudioBufferSourceNode | null = null;
  private lfo: OscillatorNode | null = null;

  private ensure(): boolean {
    if (this.ctx) return true;
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return false;
      const ctx = new AC();
      const gain = ctx.createGain(); gain.gain.value = 0; gain.connect(ctx.destination);
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
      o1.type = 'sine'; o2.type = 'sine';
      const g2 = ctx.createGain(); g2.gain.value = 0.25;
      o1.connect(gain); o2.connect(g2); g2.connect(gain);
      // a little air in the tone: noise squeezed into a narrow band at the pitch
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.Q.value = 9;
      const ng = ctx.createGain(); ng.gain.value = 1.6;
      src.connect(band); band.connect(ng); ng.connect(gain);
      // wobble: the pitch of a real whistle never sits perfectly still
      const lfo = ctx.createOscillator(); lfo.frequency.value = 5.5;
      const depth = ctx.createGain(); depth.gain.value = 18;
      lfo.connect(depth); depth.connect(o1.frequency); depth.connect(o2.frequency);
      o1.start(); o2.start(); src.start(); lfo.start();
      this.ctx = ctx; this.gain = gain; this.osc = [o1, o2]; this.band = band; this.src = src; this.lfo = lfo;
      return true;
    } catch { return false; }
  }

  /** Set the pitch (Hz) and loudness (0 to 1). Loudness 0 is silence. Call every frame. */
  set(freq: number, level: number) {
    if (level <= 0.001) { if (this.gain && this.ctx) this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); return; }
    if (!this.ensure() || !this.ctx || !this.gain) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    const t = this.ctx.currentTime;
    this.osc[0]!.frequency.setTargetAtTime(freq, t, 0.04);
    this.osc[1]!.frequency.setTargetAtTime(freq * 2.01, t, 0.04);
    this.band?.frequency.setTargetAtTime(freq, t, 0.04);
    this.gain.gain.setTargetAtTime(Math.min(level, 1) * 0.16, t, 0.05);
  }

  dispose() {
    try { this.osc.forEach((o) => o.stop()); this.src?.stop(); this.lfo?.stop(); void this.ctx?.close(); } catch { /* ignore */ }
    this.ctx = null; this.osc = []; this.gain = null; this.band = null; this.src = null; this.lfo = null;
  }
}

/** How loud the whistle is at an airspeed: nothing below about 12 m/s, then rising with the push of the air (speed squared) up to full at about 120 m/s. */
export function whistleLevel(speed: number): number {
  if (speed < 12) return 0;
  return Math.min(((speed * speed - 144) / (120 * 120 - 144)), 1) ** 0.8;
}
