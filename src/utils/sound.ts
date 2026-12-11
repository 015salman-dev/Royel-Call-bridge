export type SoundEventName =
  | 'shuffleDeal'
  | 'cardSnap'
  | 'bidClick'
  | 'trickWin'
  | 'roundEnd'
  | 'matchWin'
  | 'chatBubble';

export const DEFAULT_VOLUME = 0.8;
export const MIN_VOLUME = 0.0;
export const MAX_VOLUME = 3.0;
export const VOLUME_STEP = 0.2;

const MUTE_STORAGE_KEY = 'callbridge_muted';
const VOLUME_STORAGE_KEY = 'callbridge_volume';

function clampRoundedVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VOLUME;
  const clamped = Math.min(MAX_VOLUME, Math.max(MIN_VOLUME, value));
  return Math.round(clamped * 10) / 10;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = DEFAULT_VOLUME;
  private unlocked = false;
  private unlockListenersBound = false;
  private playedCounts: Record<SoundEventName, number> = {
    shuffleDeal: 0,
    cardSnap: 0,
    bidClick: 0,
    trickWin: 0,
    roundEnd: 0,
    matchWin: 0,
    chatBubble: 0,
  };

  constructor() {
    this.muted = this.readStoredMute();
    this.volume = this.readStoredVolume();
    this.bindUnlockListeners();
  }

  private readStoredMute(): boolean {
    try {
      if (typeof localStorage === 'undefined') return false;
      return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private writeStoredMute(mute: boolean): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(MUTE_STORAGE_KEY, mute ? '1' : '0');
    } catch {
      // Ignore storage failures
    }
  }

  private readStoredVolume(): number {
    try {
      if (typeof localStorage === 'undefined') return DEFAULT_VOLUME;
      const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
      if (raw === null) return DEFAULT_VOLUME;
      return clampRoundedVolume(Number(raw));
    } catch {
      return DEFAULT_VOLUME;
    }
  }

  private writeStoredVolume(volume: number): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(VOLUME_STORAGE_KEY, volume.toFixed(1));
    } catch {
      // Ignore storage failures
    }
  }

  private bindUnlockListeners(): void {
    if (this.unlockListenersBound || typeof window === 'undefined') return;
    this.unlockListenersBound = true;

    const handleFirstInteraction = () => {
      if (!this.muted) {
        this.unlock();
      }
      window.removeEventListener('pointerdown', handleFirstInteraction, true);
      window.removeEventListener('keydown', handleFirstInteraction, true);
    };

    window.addEventListener('pointerdown', handleFirstInteraction, { capture: true, passive: true });
    window.addEventListener('keydown', handleFirstInteraction, { capture: true, passive: true });
  }

  public isMuted(): boolean {
    return this.muted || this.volume <= 0;
  }

  public getVolume(): number {
    return this.volume;
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public getPlayedCounts(): Readonly<Record<SoundEventName, number>> {
    return { ...this.playedCounts };
  }

  private ensureAudioGraph(): void {
    if (!this.ctx) return;
    if (!this.masterGain) {
      this.masterGain = this.ctx.createGain();
      if (typeof this.ctx.createDynamicsCompressor === 'function') {
        this.limiter = this.ctx.createDynamicsCompressor();
        this.limiter.threshold.setValueAtTime(-4, this.ctx.currentTime);
        this.limiter.knee.setValueAtTime(6, this.ctx.currentTime);
        this.limiter.ratio.setValueAtTime(12, this.ctx.currentTime);
        this.limiter.attack.setValueAtTime(0.003, this.ctx.currentTime);
        this.limiter.release.setValueAtTime(0.15, this.ctx.currentTime);
        this.masterGain.connect(this.limiter);
        this.limiter.connect(this.ctx.destination);
      } else {
        this.masterGain.connect(this.ctx.destination);
      }
    }
    this.syncMasterGain();
  }

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0 : this.volume;
    this.masterGain.gain.setValueAtTime(target, this.ctx.currentTime);
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    this.writeStoredMute(mute);
    this.syncMasterGain();
    if (mute) {
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    } else {
      if (this.volume <= 0) {
        this.volume = DEFAULT_VOLUME;
        this.writeStoredVolume(this.volume);
        this.syncMasterGain();
      }
      this.unlock();
    }
  }

  public setVolume(nextVolume: number): number {
    const normalized = clampRoundedVolume(nextVolume);
    this.volume = normalized;
    this.writeStoredVolume(normalized);

    if (normalized > 0 && this.muted) {
      this.muted = false;
      this.writeStoredMute(false);
    } else if (normalized === 0 && !this.muted) {
      this.muted = true;
      this.writeStoredMute(true);
    }

    this.syncMasterGain();
    if (!this.muted && normalized > 0) {
      this.unlock();
    }
    return this.volume;
  }

  public stepVolume(delta: number): number {
    const base = this.muted && delta > 0 && this.volume === 0 ? 0 : this.volume;
    return this.setVolume(base + delta);
  }

  public unlock(): boolean {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
    }
    this.ensureAudioGraph();
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    return true;
  }

  private getContext(): AudioContext | null {
    if (this.isMuted() || typeof window === 'undefined') return null;
    const navActivation = (
      navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }
    ).userActivation;
    if (navActivation && !navActivation.hasBeenActive && !this.unlocked) {
      return null;
    }
    if (!this.ctx) {
      if (!this.unlock()) return null;
    } else {
      this.ensureAudioGraph();
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }
    return this.ctx;
  }

  private getOutputNode(ctx: AudioContext): AudioNode {
    return this.masterGain ?? ctx.destination;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const durationSec = 0.08;
    const frameCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      channel[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private playFilteredNoiseFlick(
    ctx: AudioContext,
    startTime: number,
    durationSec: number,
    centerFreqHz: number,
    q: number,
    peakGain: number
  ): void {
    const source = ctx.createBufferSource();
    source.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreqHz, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    source.start(startTime);
    source.stop(startTime + durationSec + 0.01);
  }

  public playShuffleDeal(): void {
    if (this.isMuted()) return;
    this.playedCounts.shuffleDeal += 1;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const flickCount = 5;
    for (let i = 0; i < flickCount; i++) {
      const t = now + i * 0.042;
      this.playFilteredNoiseFlick(ctx, t, 0.032, 1650 + i * 110, 1.4, 0.06);
    }
  }

  public playCardSnap(): void {
    if (this.isMuted()) return;
    this.playedCounts.cardSnap += 1;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    this.playFilteredNoiseFlick(ctx, now, 0.024, 1950, 1.2, 0.065);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(88, now + 0.055);

    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playBidClick(): void {
    if (this.isMuted()) return;
    this.playedCounts.bidClick += 1;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.045);

    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playTrickWin(isHuman = false): void {
    if (this.isMuted()) return;
    this.playedCounts.trickWin += 1;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = isHuman ? [523.25, 659.25] : [392.0, 493.88];
    const output = this.getOutputNode(ctx);

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.08, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.21);
      osc.connect(gain);
      gain.connect(output);
      osc.start(start);
      osc.stop(start + 0.23);
    });
  }

  public playChatBubble(isOwn = false): void {
    if (this.isMuted()) return;
    this.playedCounts.chatBubble += 1;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    if (isOwn) {
      osc.frequency.setValueAtTime(580, now);
      osc.frequency.exponentialRampToValueAtTime(860, now + 0.045);
    } else {
      osc.frequency.setValueAtTime(460, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.05);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playRoundEnd(victory: boolean): void {
    if (this.isMuted()) return;
    this.playedCounts.roundEnd += 1;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = victory ? [523.25, 659.25, 783.99] : [349.23, 293.66];
    const output = this.getOutputNode(ctx);

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.08;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.09, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.3);
      osc.connect(gain);
      gain.connect(output);
      osc.start(start);
      osc.stop(start + 0.33);
    });
  }

  public playMatchWin(victory: boolean): void {
    if (this.isMuted()) return;
    this.playedCounts.matchWin += 1;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = victory ? [523.25, 659.25, 783.99, 1046.5] : [392.0, 349.23, 293.66];
    const output = this.getOutputNode(ctx);

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = victory ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(victory ? 0.11 : 0.085, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.42);
      osc.connect(gain);
      gain.connect(output);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  }
}

export const soundEngine = new SoundEngine();
