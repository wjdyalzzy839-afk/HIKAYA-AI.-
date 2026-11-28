export type BgmTrackId =
  | 'calm_koto'
  | 'tension_taiko'
  | 'epic_brass'
  | 'desert_wind'
  | 'mystery_ambience';

class ProceduralAudioSynth {
  private ctx: AudioContext | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private activeOscs: OscillatorNode[] = [];
  private activeTimer: number | null = null;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.16;
      this.bgmGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.25;
      this.sfxGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  setVolumes(bgmVolume: number, sfxVolume: number): void {
    if (this.bgmGain) this.bgmGain.gain.value = Math.max(0, Math.min(1, bgmVolume));
    if (this.sfxGain) this.sfxGain.gain.value = Math.max(0, Math.min(1, sfxVolume));
  }

  stopBgm(): void {
    if (this.activeTimer !== null) {
      window.clearInterval(this.activeTimer);
      this.activeTimer = null;
    }
    for (const osc of this.activeOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeOscs = [];
  }

  playBgm(track: BgmTrackId): void {
    this.stopBgm();
    const ctx = this.ensureContext();
    if (!this.bgmGain) return;

    const scales: Record<BgmTrackId, number[]> = {
      calm_koto: [293.66, 329.63, 392.0, 440.0, 523.25],
      desert_wind: [220.0, 233.08, 293.66, 329.63, 440.0],
      tension_taiko: [110.0, 130.81, 146.83, 164.81, 196.0],
      epic_brass: [196.0, 246.94, 293.66, 392.0, 493.88],
      mystery_ambience: [261.63, 277.18, 349.23, 392.0, 466.16],
    };

    const notes = scales[track] ?? scales.mystery_ambience;

    // Subtle drone pad
    const drone = ctx.createOscillator();
    const droneGain = ctx.createGain();
    drone.type = track === 'tension_taiko' || track === 'epic_brass' ? 'sawtooth' : 'sine';
    drone.frequency.value = notes[0] / 2;
    droneGain.gain.value = 0.18;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;

    drone.connect(filter);
    filter.connect(droneGain);
    droneGain.connect(this.bgmGain);
    drone.start();
    this.activeOscs.push(drone);

    let step = 0;
    const intervalMs = track === 'tension_taiko' ? 420 : track === 'calm_koto' ? 680 : 850;
    this.activeTimer = window.setInterval(() => {
      if (!this.ctx || !this.bgmGain) return;
      const osc = this.ctx.createOscillator();
      const noteGain = this.ctx.createGain();
      const freq = notes[(step * 2 + (step % 3)) % notes.length];
      osc.type = track === 'calm_koto' ? 'triangle' : 'sine';
      osc.frequency.value = freq;

      const now = this.ctx.currentTime;
      noteGain.gain.setValueAtTime(0.001, now);
      noteGain.gain.exponentialRampToValueAtTime(0.22, now + 0.04);
      noteGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

      osc.connect(noteGain);
      noteGain.connect(this.bgmGain);
      osc.start(now);
      osc.stop(now + 0.6);
      step += 1;
    }, intervalMs);
  }

  playSfx(kind: 'wind' | 'footstep' | 'chime' | 'impact' | 'transition'): void {
    const ctx = this.ensureContext();
    if (!this.sfxGain) return;
    const now = ctx.currentTime;

    if (kind === 'chime' || kind === 'transition') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(kind === 'chime' ? 880 : 320, now);
      osc.frequency.exponentialRampToValueAtTime(kind === 'chime' ? 1320 : 640, now + 0.35);
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.exponentialRampToValueAtTime(0.3, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.48);
      return;
    }

    if (kind === 'impact' || kind === 'footstep') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(kind === 'impact' ? 150 : 110, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + (kind === 'impact' ? 0.3 : 0.12));
      gain.gain.setValueAtTime(0.5, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'impact' ? 0.32 : 0.14));
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.35);
      return;
    }

    // Wind white noise burst
    const bufferSize = ctx.sampleRate * 1.1;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      output[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 500;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.35);
    gain.gain.linearRampToValueAtTime(0.001, now + 1.05);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    noise.start(now);
  }
}

export const audioSynth = new ProceduralAudioSynth();
