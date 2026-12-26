class ArcadeAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(m ? 0 : 0.035, this.ctx.currentTime, 0.05);
    }
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public startEngine(): void {
    this.unlock();
    if (!this.ctx || this.engineOsc) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.value = 72;

    filter.type = 'lowpass';
    filter.frequency.value = 340;

    gain.gain.value = this.muted ? 0 : 0.03;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();

    this.engineOsc = osc;
    this.engineFilter = filter;
    this.engineGain = gain;
  }

  public updateEngine(speedKmh: number, active: boolean): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain || !this.engineFilter) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const norm = Math.min(1.4, Math.max(0, speedKmh / 140));
    const freq = 68 + norm * 145;
    const cutoff = 280 + norm * 650;
    this.engineOsc.frequency.setTargetAtTime(freq, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.06);
    this.engineGain.gain.setTargetAtTime(0.025 + norm * 0.02, now, 0.06);
  }

  public stopEngine(): void {
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'triangle',
    volume = 0.14,
    delay = 0,
  ): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playCountdown(step: number): void {
    this.unlock();
    if (step > 0) {
      this.playTone(440, 440, 0.18, 'triangle', 0.14);
    } else {
      this.playTone(660, 880, 0.36, 'square', 0.12);
    }
  }

  public playBoost(): void {
    this.unlock();
    this.playTone(220, 740, 0.32, 'sawtooth', 0.11);
    this.playTone(440, 1180, 0.28, 'triangle', 0.09, 0.04);
  }

  public playPickup(): void {
    this.unlock();
    this.playTone(523.25, 659.25, 0.12, 'triangle', 0.14, 0);
    this.playTone(659.25, 1046.5, 0.18, 'triangle', 0.14, 0.08);
  }

  public playLap(): void {
    this.unlock();
    this.playTone(523.25, 523.25, 0.12, 'triangle', 0.15, 0);
    this.playTone(659.25, 659.25, 0.12, 'triangle', 0.15, 0.1);
    this.playTone(783.99, 1046.5, 0.25, 'triangle', 0.16, 0.2);
  }

  public playJump(): void {
    this.unlock();
    this.playTone(280, 620, 0.16, 'triangle', 0.13);
  }

  public playLand(): void {
    this.unlock();
    this.playTone(150, 75, 0.1, 'sine', 0.12);
  }

  public playFinish(): void {
    this.unlock();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, n * 1.02, 0.22, 'triangle', 0.16, idx * 0.11);
    });
  }

  public playWeatherChange(isRain: boolean): void {
    this.unlock();
    if (isRain) {
      this.playTone(392, 293.66, 0.24, 'sine', 0.08, 0);
      this.playTone(293.66, 220, 0.28, 'sine', 0.07, 0.12);
    } else {
      this.playTone(330, 440, 0.2, 'sine', 0.07, 0);
    }
  }

  public playHazardBump(): void {
    this.unlock();
    this.playTone(190, 95, 0.18, 'sawtooth', 0.12, 0);
    this.playTone(320, 140, 0.14, 'triangle', 0.09, 0.02);
  }

  public playWallImpact(intensity: number): void {
    this.unlock();
    const vol = Math.min(0.16, 0.05 + intensity * 0.11);
    this.playTone(145, 62, 0.14, 'triangle', vol, 0);
    if (intensity > 0.35) {
      this.playTone(260, 110, 0.1, 'sawtooth', vol * 0.65, 0.01);
    }
  }
}

export const arcadeAudio = new ArcadeAudio();
