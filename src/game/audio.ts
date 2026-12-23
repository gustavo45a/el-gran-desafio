/**
 * Motor de audio procedimental con Web Audio API.
 * Sin archivos externos ni derechos de terceros; incluye silencio instantáneo.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, start);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, freqEnd),
        start + duration
      );
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  private playNoise(duration: number, cutoff: number, volume: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  public jump(): void {
    this.playTone(260, 560, 0.14, 'triangle', 0.16);
  }

  public land(): void {
    this.playNoise(0.07, 420, 0.09);
    this.playTone(150, 80, 0.07, 'sine', 0.08);
  }

  public bounce(): void {
    this.playTone(210, 680, 0.22, 'sine', 0.2);
    this.playTone(340, 860, 0.18, 'triangle', 0.1, 0.03);
  }

  public mud(): void {
    this.playNoise(0.11, 680, 0.12);
    this.playTone(190, 110, 0.1, 'sine', 0.08);
  }

  public bonk(): void {
    this.playTone(280, 120, 0.12, 'sawtooth', 0.12);
    this.playTone(540, 420, 0.12, 'sine', 0.09, 0.08);
    this.playTone(620, 480, 0.14, 'sine', 0.07, 0.18);
  }

  public place(): void {
    this.playTone(380, 540, 0.09, 'triangle', 0.14);
    this.playTone(540, 720, 0.11, 'sine', 0.11, 0.05);
  }

  public invalid(): void {
    this.playTone(220, 165, 0.11, 'square', 0.06);
    this.playTone(165, 130, 0.13, 'square', 0.05, 0.09);
  }

  public tick(): void {
    this.playTone(520, 520, 0.08, 'triangle', 0.11);
  }

  public go(): void {
    this.playTone(523.25, 523.25, 0.12, 'triangle', 0.15);
    this.playTone(783.99, 1046.5, 0.24, 'triangle', 0.16, 0.06);
  }

  public finish(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this.playTone(f, f, 0.18, 'triangle', 0.14, idx * 0.08);
    });
  }

  public victory(): void {
    const fanfare = [
      { f: 523.25, d: 0.14, t: 0 },
      { f: 659.25, d: 0.14, t: 0.11 },
      { f: 783.99, d: 0.14, t: 0.22 },
      { f: 1046.5, d: 0.38, t: 0.34 },
      { f: 783.99, d: 0.14, t: 0.56 },
      { f: 1046.5, d: 0.52, t: 0.68 },
    ];
    for (const n of fanfare) {
      this.playTone(n.f, n.f, n.d, 'triangle', 0.15, n.t);
      this.playTone(n.f * 0.5, n.f * 0.5, n.d, 'sine', 0.07, n.t);
    }
  }
}

export const soundEngine = new SoundEngine();
