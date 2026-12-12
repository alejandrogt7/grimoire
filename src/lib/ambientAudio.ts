"use client";

export type AmbientScene = "tavern" | "rain" | "dungeon" | "combat";

export function detectAmbientScene(
  locationName: string,
  combatActive: boolean
): AmbientScene {
  if (combatActive) return "combat";
  const loc = locationName.toLowerCase();
  if (loc.includes("posada") || loc.includes("taberna") || loc.includes("cantina") || loc.includes("inn") || loc.includes("tavern")) {
    return "tavern";
  }
  if (loc.includes("cripta") || loc.includes("mazmorra") || loc.includes("cueva") || loc.includes("ruina") || loc.includes("dungeon") || loc.includes("crypt")) {
    return "dungeon";
  }
  return "rain";
}

class ProceduralAmbientEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private intervalId: number | null = null;
  private currentScene: AmbientScene | null = null;
  private volume = 0.25;

  private clearNodes() {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    for (const node of this.activeNodes) {
      try {
        if ("stop" in node && typeof (node as AudioScheduledSourceNode).stop === "function") {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // ignore already stopped nodes
      }
    }
    this.activeNodes = [];
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseSource(ctx: AudioContext): AudioBufferSourceNode {
    const bufferSize = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.015) * 0.5;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    return src;
  }

  public start(scene: AmbientScene) {
    if (this.currentScene === scene && this.activeNodes.length > 0) return;
    const ctx = this.ensureContext();
    this.clearNodes();
    this.currentScene = scene;
    if (!this.masterGain) return;

    if (scene === "rain") {
      const noise = this.createNoiseSource(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 950;
      filter.Q.value = 0.7;
      const gain = ctx.createGain();
      gain.gain.value = 0.45;
      noise.connect(filter).connect(gain).connect(this.masterGain);
      noise.start();
      this.activeNodes.push(noise, filter, gain);
    } else if (scene === "tavern") {
      // Warm fireplace rumble + gentle crackle
      const noise = this.createNoiseSource(ctx);
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 320;
      const gain = ctx.createGain();
      gain.gain.value = 0.55;
      noise.connect(lowpass).connect(gain).connect(this.masterGain);
      noise.start();
      this.activeNodes.push(noise, lowpass, gain);

      // Subtle warm drone
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = 110;
      const oscGain = ctx.createGain();
      oscGain.gain.value = 0.05;
      osc.connect(oscGain).connect(this.masterGain);
      osc.start();
      this.activeNodes.push(osc, oscGain);
    } else if (scene === "dungeon") {
      const noise = this.createNoiseSource(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 260;
      filter.Q.value = 3.5;
      const gain = ctx.createGain();
      gain.gain.value = 0.4;
      noise.connect(filter).connect(gain).connect(this.masterGain);
      noise.start();

      const drone = ctx.createOscillator();
      drone.type = "triangle";
      drone.frequency.value = 55;
      const dGain = ctx.createGain();
      dGain.gain.value = 0.14;
      drone.connect(dGain).connect(this.masterGain);
      drone.start();
      this.activeNodes.push(noise, filter, gain, drone, dGain);
    } else if (scene === "combat") {
      // Dark battle drone + steady war-drum pulse
      const drone = ctx.createOscillator();
      drone.type = "sawtooth";
      drone.frequency.value = 65.4; // C2
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 190;
      const gain = ctx.createGain();
      gain.gain.value = 0.16;
      drone.connect(filter).connect(gain).connect(this.masterGain);
      drone.start();
      this.activeNodes.push(drone, filter, gain);

      this.intervalId = window.setInterval(() => {
        if (!this.ctx || !this.masterGain) return;
        const now = this.ctx.currentTime;
        const beat = this.ctx.createOscillator();
        const beatGain = this.ctx.createGain();
        beat.type = "sine";
        beat.frequency.setValueAtTime(115, now);
        beat.frequency.exponentialRampToValueAtTime(38, now + 0.18);
        beatGain.gain.setValueAtTime(0.32, now);
        beatGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        beat.connect(beatGain).connect(this.masterGain);
        beat.start(now);
        beat.stop(now + 0.26);
      }, 680);
    }
  }

  public setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain) {
      this.masterGain.gain.value = this.volume;
    }
  }

  public stop() {
    this.clearNodes();
    this.currentScene = null;
  }
}

export const ambientAudio = new ProceduralAmbientEngine();
