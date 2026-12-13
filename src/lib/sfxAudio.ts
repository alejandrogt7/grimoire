"use client";

/**
 * Zero-asset procedural Web Audio API sound effects for Grimoire combat,
 * commerce, and level-up feedback.
 */
class SfxAudioEngine {
  private ctx: AudioContext | null = null;

  private getCtx(): AudioContext | null {
    if (typeof window === "undefined") return null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx || this.ctx.state === "closed") {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  playSlash(crit = false) {
    const ctx = this.getCtx();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Metallic blade sweep (filtered noise + sharp ping)
    const bufferSize = Math.floor(ctx.sampleRate * 0.16);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(crit ? 2600 : 1900, t);
    filter.frequency.exponentialRampToValueAtTime(520, t + 0.14);
    filter.Q.value = 2.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(crit ? 0.2 : 0.13, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);

    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(t);

    if (crit) {
      const osc = ctx.createOscillator();
      const g2 = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.exponentialRampToValueAtTime(1320, t + 0.18);
      g2.gain.setValueAtTime(0.11, t);
      g2.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g2).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.25);
    }
  }

  playArrow() {
    const ctx = this.getCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.11);
    gain.gain.setValueAtTime(0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  playSpell() {
    const ctx = this.getCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    [330, 495, 660].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t + idx * 0.03);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.45, t + 0.28 + idx * 0.03);
      gain.gain.setValueAtTime(0.07, t + idx * 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34 + idx * 0.03);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t + idx * 0.03);
      osc.stop(t + 0.36 + idx * 0.03);
    });
  }

  playCoins() {
    const ctx = this.getCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    [2200, 2950].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t + i * 0.055);
      gain.gain.setValueAtTime(0.09, t + i * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.055 + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t + i * 0.055);
      osc.stop(t + i * 0.055 + 0.15);
    });
  }

  playLevelUp() {
    const ctx = this.getCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t + idx * 0.09);
      gain.gain.setValueAtTime(0.12, t + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.09 + 0.38);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t + idx * 0.09);
      osc.stop(t + idx * 0.09 + 0.4);
    });
  }
}

export const sfxAudio = new SfxAudioEngine();
