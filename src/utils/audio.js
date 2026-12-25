// Lightweight procedural Web Audio synthesizer for space/surface/descent ambience
// Only initializes after explicit user click (browser autoplay policy).

class SoundEngine {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.windGain = null;
    this.rumbleGain = null;
    this.filter = null;
  }

  toggle() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this._setupAmbience();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    this.enabled = !this.enabled;
    this.updateAmbience(0, 0, false);
    return this.enabled;
  }

  _setupAmbience() {
    // Pink-ish noise buffer for wind / atmosphere rumble
    const length = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 3.0;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 180;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    noise.connect(this.filter);
    this.filter.connect(this.windGain);
    this.windGain.connect(this.ctx.destination);
    noise.start();

    // Sub-bass pressure rumble oscillator
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 46;
    this.rumbleGain = this.ctx.createGain();
    this.rumbleGain.gain.value = 0;
    osc.connect(this.rumbleGain);
    this.rumbleGain.connect(this.ctx.destination);
    osc.start();
  }

  updateAmbience(windNorm = 0, depthNorm = 0, inSurface = false) {
    if (!this.ctx || !this.windGain || !this.rumbleGain) return;
    const now = this.ctx.currentTime;
    if (!this.enabled) {
      this.windGain.gain.setTargetAtTime(0, now, 0.2);
      this.rumbleGain.gain.setTargetAtTime(0, now, 0.2);
      return;
    }
    if (!inSurface) {
      // Very faint cosmic hush
      this.windGain.gain.setTargetAtTime(0.015, now, 0.4);
      this.filter.frequency.setTargetAtTime(110, now, 0.4);
      this.rumbleGain.gain.setTargetAtTime(0.012, now, 0.4);
      return;
    }
    this.windGain.gain.setTargetAtTime(0.02 + windNorm * 0.14, now, 0.25);
    this.filter.frequency.setTargetAtTime(140 + windNorm * 580 - depthNorm * 90, now, 0.25);
    this.rumbleGain.gain.setTargetAtTime(depthNorm * 0.08, now, 0.3);
  }

  playClick() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.06);
    g.gain.setValueAtTime(0.04, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playJump() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.14);
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playThunder() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(68, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.65);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 180;
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.72);
  }
}

export const soundEngine = new SoundEngine();
