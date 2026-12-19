// Original arcade-style quiz sound design, synthesized locally with Web Audio.
// No third-party recordings or remote audio dependencies are used.
class SoundManager {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private active = true;
  private noise: AudioBuffer | null = null;
  private lastClick = -Infinity;
  private cueLevel = 0.55;

  get enabled() { return this.active; }
  set enabled(value: boolean) {
    if (this.active === value) return;
    this.active = value;
    if (this.ctx && this.bus) {
      const t = this.ctx.currentTime;
      this.bus.gain.cancelScheduledValues(t);
      this.bus.gain.setTargetAtTime(value ? 0.68 : 0, t, 0.012);
    }
  }

  private withLevel(level: number, play: () => void) {
    const previous = this.cueLevel;
    this.cueLevel = level;
    try { play(); } finally { this.cueLevel = previous; }
  }

  // Allocate the graph while idle. Only an actual sound cue may request playback.
  prepareWheel() {
    const ctx = this.getCtx(false);
    if (ctx) this.getNoise(ctx);
  }

  private getCtx(resume = true): AudioContext | null {
    if (!this.active || typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
        this.bus = this.ctx.createGain();
        this.bus.gain.value = 0.68;
        const limiter = this.ctx.createDynamicsCompressor();
        limiter.threshold.value = -16;
        limiter.knee.value = 18;
        limiter.ratio.value = 7;
        limiter.attack.value = 0.004;
        limiter.release.value = 0.12;
        this.bus.connect(limiter);
        limiter.connect(this.ctx.destination);
      }
      if (resume && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    } catch {
      return null;
    }
  }

  private getNoise(ctx: AudioContext) {
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.5), ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    return this.noise;
  }

  private tone(
    from: number,
    to: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.1,
    delay = 0,
    cutoff = 9000,
  ) {
    const ctx = this.getCtx();
    if (!ctx || !this.bus) return;
    const t = ctx.currentTime + Math.max(0, delay);
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, from), t);
    if (Math.abs(to - from) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + duration * 0.86);
    }
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t);
    filter.Q.value = 0.55;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume * this.cueLevel / 0.55, t + Math.min(0.009, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.bus);
    osc.onended = () => { osc.disconnect(); filter.disconnect(); gain.disconnect(); };
    osc.start(t);
    osc.stop(t + duration + 0.015);
  }

  // Inharmonic upper partials give the cues a bright, struck/coin-like character.
  private bell(frequency: number, duration: number, volume: number, delay = 0) {
    this.tone(frequency, frequency * 0.992, duration, 'sine', volume, delay, 10000);
    this.tone(frequency * 2.71, frequency * 2.18, duration * 0.58, 'sine', volume * 0.22, delay, 11000);
    this.tone(frequency * 4.13, frequency * 3.22, duration * 0.34, 'sine', volume * 0.075, delay, 12000);
  }

  // A short filtered noise transient adds a tactile click without an external sample.
  private hit(duration = 0.05, from = 2600, to = 900, volume = 0.035, delay = 0) {
    const ctx = this.getCtx();
    if (!ctx || !this.bus) return;
    const t = ctx.currentTime + Math.max(0, delay);
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = this.getNoise(ctx);
    filter.type = 'bandpass';
    filter.Q.value = 0.85;
    filter.frequency.setValueAtTime(Math.max(80, from), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, to), t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume * this.cueLevel / 0.55, t + Math.min(0.006, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.bus);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
    source.start(t);
    source.stop(t + duration + 0.01);
  }

  private sweep(duration = 0.2, from = 450, to = 2600, volume = 0.045, delay = 0) {
    this.hit(duration, from, to, volume, delay);
  }

  private thud(frequency = 145, volume = 0.09, delay = 0) {
    this.tone(frequency * 2.1, frequency, 0.12, 'triangle', volume, delay, 650);
    this.hit(0.045, 700, 150, volume * 0.22, delay);
  }

  playClick() {
    if (!this.active) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastClick < 55) return;
    this.lastClick = now;
    this.withLevel(0.35, () => {
      this.hit(0.022, 4200, 1900, 0.045);
      this.bell(1180, 0.052, 0.035);
      this.tone(210, 145, 0.055, 'triangle', 0.025);
    });
  }

  playSelect() {
    this.withLevel(0.43, () => {
      this.tone(380, 795, 0.085, 'sine', 0.13);
      this.tone(760, 510, 0.07, 'sine', 0.055, 0.025);
    });
  }

  playWheelTurn() {
    this.sweep(.24, 4800, 380, .24);
    this.sweep(.19, 1900, 260, .19, .055);
    this.thud(125, .09, .08);
  }

  playWheelStop() {
    this.tone(1120, 890, .24, 'sine', .22);
    this.tone(1810, 1750, .11, 'sine', .045);
  }

  playNavigate() {
    this.withLevel(0.38, () => {
      this.sweep(0.13, 850, 4200, 0.035);
      this.tone(420, 620, 0.17, 'triangle', 0.065, 0.025, 2400);
    });
  }

  playDialog() {
    this.withLevel(0.38, () => {
      this.bell(587, 0.13, 0.05);
      this.bell(784, 0.16, 0.055, 0.085);
      this.thud(125, 0.035, 0.02);
    });
  }

  playClose() {
    this.withLevel(0.34, () => {
      this.bell(784, 0.11, 0.045);
      this.bell(554, 0.15, 0.04, 0.07);
    });
  }

  playConfirm() {
    this.withLevel(0.45, () => {
      this.bell(659, 0.12, 0.06);
      this.bell(988, 0.19, 0.07, 0.08);
    });
  }

  playCancel() {
    this.withLevel(0.36, () => {
      this.bell(659, 0.11, 0.045);
      this.bell(440, 0.16, 0.04, 0.075);
    });
  }

  playSurprise() {
    this.withLevel(0.52, () => {
      this.sweep(0.2, 380, 3900, 0.055);
      this.bell(880, 0.15, 0.06, 0.06);
      this.bell(1174, 0.2, 0.065, 0.16);
    });
  }

  playCardDeal() {
    this.withLevel(0.5, () => {
      this.thud(155, 0.075);
      this.sweep(0.15, 2500, 650, 0.045, 0.015);
      this.bell(740, 0.14, 0.045, 0.09);
    });
  }

  playQuestionOpen() {
    this.withLevel(0.56, () => {
      this.thud(115, 0.105);
      this.sweep(0.23, 350, 3000, 0.045, 0.025);
      this.bell(523, 0.22, 0.075, 0.04);
      this.bell(659, 0.25, 0.07, 0.14);
    });
  }

  playScoreCorrection() {
    this.withLevel(0.48, () => {
      this.bell(784, 0.13, 0.055);
      this.bell(587, 0.19, 0.05, 0.105);
    });
  }

  playTurnPass() {
    this.withLevel(0.48, () => {
      this.bell(784, 0.12, 0.05);
      this.bell(659, 0.15, 0.05, 0.105);
      this.bell(523, 0.18, 0.045, 0.21);
    });
  }

  playStartRound() {
    this.withLevel(0.54, () => {
      this.thud(130, 0.06);
      this.bell(392, 0.19, 0.065, 0.035);
      this.bell(523, 0.2, 0.07, 0.15);
      this.bell(659, 0.22, 0.075, 0.29);
      this.bell(784, 0.29, 0.08, 0.43);
    });
  }

  playTick(urgent = false) {
    this.withLevel(urgent ? 0.48 : 0.34, () => {
      const base = urgent ? 1760 : 1320;
      this.hit(0.026, urgent ? 5100 : 3600, 2100, urgent ? 0.04 : 0.026);
      this.bell(base, 0.045, urgent ? 0.042 : 0.028, 0.002);
      if (urgent) this.bell(1480, 0.04, 0.028, 0.085);
    });
  }

  playTimeUp() {
    this.withLevel(0.64, () => {
      [0, 0.19, 0.38].forEach((delay, index) => {
        const from = index === 2 ? 262 : 330;
        const to = index === 2 ? 165 : 196;
        this.tone(from, to, 0.17, 'square', 0.075, delay, 780);
        this.hit(0.11, 850, 230, 0.035, delay);
      });
    });
  }

  playReveal() {
    this.withLevel(0.58, () => {
      this.tone(405, 520, 0.13, 'triangle', 0.08);
      this.bell(659, 0.18, 0.08, 0.07);
      this.bell(880, 0.28, 0.08, 0.16);
    });
  }

  playFoul(delay = 0) {
    this.withLevel(0.55, () => {
      this.tone(330, 196, 0.34, 'triangle', 0.11, delay, 900);
      this.tone(247, 147, 0.3, 'sawtooth', 0.045, delay + 0.08, 520);
      this.sweep(0.17, 950, 220, 0.025, delay);
    });
  }

  playCorrect(delay = 0) {
    this.withLevel(0.58, () => {
      this.bell(523, 0.17, 0.075, delay);
      this.bell(659, 0.19, 0.08, delay + 0.095);
      this.bell(784, 0.21, 0.085, delay + 0.19);
      this.bell(1046, 0.3, 0.09, delay + 0.29);
      this.sweep(0.2, 900, 4200, 0.025, delay + 0.05);
    });
  }

  playPoints(delay = 0) {
    this.withLevel(0.52, () => {
      this.bell(988, 0.12, 0.07, delay);
      this.bell(1318, 0.15, 0.075, delay + 0.085);
      this.bell(1568, 0.22, 0.07, delay + 0.17);
    });
  }

  playTie() {
    this.withLevel(0.62, () => {
      this.bell(440, 0.42, 0.055);
      this.bell(554, 0.42, 0.055, 0.015);
      this.bell(659, 0.34, 0.04, 0.24);
    });
  }

  playVictory() {
    this.withLevel(0.72, () => {
      this.thud(130, 0.075);
      this.bell(523, 0.24, 0.075, 0.06);
      this.bell(659, 0.25, 0.08, 0.2);
      this.bell(784, 0.28, 0.085, 0.35);
      this.bell(1046, 0.34, 0.09, 0.52);
      this.bell(1318, 0.58, 0.085, 0.72);
      this.sweep(0.38, 700, 5200, 0.035, 0.5);
    });
  }
}

export const soundFX = new SoundManager();
