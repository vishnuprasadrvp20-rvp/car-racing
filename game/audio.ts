/** Everything you hear is synthesised, so there are no sound files to load. */
export class RaceAudio {
  private ctx: AudioContext;
  private master: GainNode;
  private engine: { osc: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode };
  private noise: AudioBuffer;
  private wind: { filter: BiquadFilterNode; gain: GainNode };
  private boost: { filter: BiquadFilterNode; gain: GainNode };
  private skid: { filter: BiquadFilterNode; gain: GainNode };
  private lastHit = 0;
  muted = false;

  constructor() {
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    filter.type = "lowpass"; filter.Q.value = 3; gain.gain.value = 0;
    filter.connect(gain).connect(this.master);
    const osc = (["sawtooth", "square", "sawtooth"] as const).map((type, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; g.gain.value = [0.5, 0.28, 0.3][i];
      o.connect(g).connect(filter); o.start();
      return o;
    });
    this.engine = { osc, filter, gain };
    this.wind = this.hiss("bandpass", 700, 0.6);
    this.boost = this.hiss("bandpass", 1500, 0.8);
    this.skid = this.hiss("bandpass", 1050, 5);
  }

  private hiss(type: BiquadFilterType, freq: number, q: number) {
    const src = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter(), gain = this.ctx.createGain();
    src.buffer = this.noise; src.loop = true;
    filter.type = type; filter.frequency.value = freq; filter.Q.value = q; gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.master); src.start();
    return { filter, gain };
  }

  /** Browsers keep audio paused until the player presses something. */
  resume() { if (this.ctx.state === "suspended") void this.ctx.resume(); }

  setMuted(m: boolean) { this.muted = m; this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.03); }

  update(rpm: number, throttle: number, speed01: number, boosting: boolean, skid: number) {
    const t = this.ctx.currentTime, f = 42 + rpm * 135;
    [1, 0.5, 1.505].forEach((k, i) => this.engine.osc[i].frequency.setTargetAtTime(f * k, t, 0.03));
    this.engine.filter.frequency.setTargetAtTime(260 + rpm * 1500 + throttle * 900, t, 0.05);
    this.engine.gain.gain.setTargetAtTime(0.1 + throttle * 0.13, t, 0.06);
    this.wind.gain.gain.setTargetAtTime(speed01 * speed01 * 0.16, t, 0.1);
    this.wind.filter.frequency.setTargetAtTime(500 + speed01 * 900, t, 0.1);
    this.boost.gain.gain.setTargetAtTime(boosting ? 0.32 : 0, t, 0.08);
    this.skid.gain.gain.setTargetAtTime(Math.min(1, skid) * 0.4, t, 0.05);
  }

  beep(high = false) { this.tone(high ? 880 : 440, high ? 0.6 : 0.18, "square", 0.16); }
  pickup() { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.14, "triangle", 0.25, i * 0.06)); }
  finish() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.4, "triangle", 0.28, i * 0.13)); }

  private tone(freq: number, len: number, type: OscillatorType, vol: number, delay = 0) {
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + len);
  }

  crash(strength: number) {
    const t = this.ctx.currentTime;
    if (t - this.lastHit < 0.15) return;
    this.lastHit = t;
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise; f.type = "lowpass"; f.frequency.value = 500 + strength * 60;
    g.gain.setValueAtTime(Math.min(0.9, 0.2 + strength * 0.04), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + 0.4);
  }

  dispose() { void this.ctx.close(); }
}
