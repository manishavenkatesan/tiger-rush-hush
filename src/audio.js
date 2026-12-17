/**
 * audio.js
 * -----------------------------------------------------------------------------
 * Real-World Microphone Listener + Procedural Web Audio Synthesizer.
 *
 * ZERO external audio files are used! Every sound (heartbeat, crickets,
 * drone buzz, barricade thud, success chime, fail sting) is synthesized live
 * using Web Audio API oscillators and noise buffers.
 */

import { CONFIG } from './config.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.muted = false;

    // Microphone state
    this.micStream = null;
    this.analyser = null;
    this.timeDomainData = null;
    this.micStatus = 'pending'; // 'pending' | 'live' | 'fallback'

    // Calibration & noise measurement
    this.sensitivity = CONFIG.AUDIO.DEFAULT_SENSITIVITY;
    this.baselineNoise = 0.02;
    this.noiseThreshold = CONFIG.AUDIO.MIN_THRESHOLD + CONFIG.AUDIO.CALIBRATION_MARGIN;
    this.calibrationSamples = [];

    this.rawMicRMS = 0;
    this.smoothedMicNoise = 0;
    this.gameNoiseSpike = 0;
    this.totalNoiseLevel = 0;
    this.isSimulatingNoise = false;

    // Procedural synth timers & continuous drone node
    this.heartbeatTimer = 0;
    this.cricketTimer = 1.2;
    this.droneOsc = null;
    this.droneGain = null;
  }

  /**
   * Initializes Web AudioContext (must be triggered from a user click/keypress).
   * Also requests microphone permission with a clean fallback if denied.
   */
  async init(requestMic = true) {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.7;
        this.masterGain.connect(this.ctx.destination);
        this.setupDroneSynth();
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch (_) {
        // Ignore if browser blocks resume before gesture
      }
    }

    if (requestMic && this.micStatus === 'pending') {
      await this.initMicrophone();
    }
  }

  async initMicrophone() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !this.ctx) {
      this.micStatus = 'fallback';
      return false;
    }

    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const source = this.ctx.createMediaStreamSource(this.micStream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      source.connect(this.analyser);
      this.timeDomainData = new Float32Array(this.analyser.fftSize);
      this.micStatus = 'live';
      return true;
    } catch (err) {
      console.warn('Microphone unavailable, using SPACE fallback:', err.message);
      this.micStatus = 'fallback';
      return false;
    }
  }

  /** Toggles mute (key M). */
  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.05);
    }
    return this.muted;
  }

  setSensitivity(val) {
    this.sensitivity = Math.max(0.4, Math.min(3.0, val));
  }

  /** Resets calibration before the 3-second "Stay Silent" countdown. */
  startCalibration() {
    this.calibrationSamples = [];
  }

  /** Collects a room-noise sample during calibration. */
  sampleCalibration() {
    const rms = this.readMicRMS();
    this.calibrationSamples.push(rms);
  }

  /** Computes room baseline and sets noise threshold just above it. */
  finishCalibration() {
    if (this.calibrationSamples.length === 0 || this.micStatus !== 'live') {
      this.baselineNoise = 0.02;
      this.noiseThreshold = CONFIG.AUDIO.MIN_THRESHOLD + CONFIG.AUDIO.CALIBRATION_MARGIN;
      return;
    }
    const avg =
      this.calibrationSamples.reduce((acc, v) => acc + v, 0) / this.calibrationSamples.length;
    this.baselineNoise = avg;
    this.noiseThreshold = Math.max(
      CONFIG.AUDIO.MIN_THRESHOLD,
      avg * this.sensitivity + CONFIG.AUDIO.CALIBRATION_MARGIN
    );
  }

  /** Reads instant RMS loudness from the microphone AnalyserNode (0.0 to 1.0). */
  readMicRMS() {
    if (this.micStatus !== 'live' || !this.analyser || !this.timeDomainData) {
      return 0;
    }
    this.analyser.getFloatTimeDomainData(this.timeDomainData);
    let sumSq = 0;
    for (let i = 0; i < this.timeDomainData.length; i++) {
      const s = this.timeDomainData[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / this.timeDomainData.length);
    return Math.min(1, rms * 2.2); // Scale gentle speech into visible 0..1 range
  }

  /** Adds an in-game noise spike (e.g., barricade drop, dog bark, civilian shout). */
  addNoiseSpike(amount) {
    this.gameNoiseSpike = Math.min(1.0, this.gameNoiseSpike + amount);
  }

  /**
   * Updates live noise meter and drives continuous ambient audio
   * (heartbeat synced to fear, drone buzz, night crickets).
   */
  update(dt, tigerFear, droneActive, droneBoost, isFinal30) {
    // 1. Measure real mic or SPACE fallback
    if (this.micStatus === 'live') {
      this.rawMicRMS = this.readMicRMS() * this.sensitivity;
    } else {
      this.rawMicRMS = 0;
    }

    const simulated = this.isSimulatingNoise ? CONFIG.AUDIO.SPACE_FALLBACK_LEVEL : 0;
    const measured = Math.max(this.rawMicRMS, simulated);

    const alpha = CONFIG.AUDIO.RMS_SMOOTHING;
    this.smoothedMicNoise = this.smoothedMicNoise * (1 - alpha) + measured * alpha;

    // Decay in-game noise spikes
    this.gameNoiseSpike = Math.max(0, this.gameNoiseSpike - CONFIG.AUDIO.NOISE_SPIKE_DECAY * dt);

    const droneHum = droneActive
      ? droneBoost
        ? CONFIG.DRONE.DRONE_NOISE_BOOST * 0.45
        : CONFIG.DRONE.DRONE_NOISE_NORMAL * 0.35
      : 0;

    this.totalNoiseLevel = Math.min(1, Math.max(this.smoothedMicNoise, this.gameNoiseSpike) + droneHum * 0.25);

    // 2. Drive procedural soundscape
    if (!this.ctx || this.ctx.state !== 'running') return;

    // Continuous drone hum
    if (this.droneGain && this.droneOsc) {
      const targetGain = droneActive ? (droneBoost ? 0.055 : 0.022) : 0;
      const targetFreq = droneBoost ? 148 : 108;
      this.droneGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.08);
      this.droneOsc.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.08);
    }

    // Heartbeat speeds up with tiger fear (and final 30s urgency)
    const bpm = 52 + (tigerFear / 100) * 105 + (isFinal30 ? 18 : 0);
    const beatInterval = 60 / bpm;
    this.heartbeatTimer -= dt;
    if (this.heartbeatTimer <= 0) {
      this.heartbeatTimer = beatInterval;
      const volume = 0.07 + (tigerFear / 100) * 0.22;
      this.playHeartbeat(volume);
    }

    // Night crickets
    this.cricketTimer -= dt;
    if (this.cricketTimer <= 0) {
      this.cricketTimer = 1.6 + Math.random() * 2.4;
      this.playCricketChirp();
    }
  }

  isNoiseAboveThreshold() {
    return this.totalNoiseLevel > this.noiseThreshold;
  }

  // ---------------------------------------------------------------------------
  // PROCEDURAL SOUND EFFECTS (Oscillators & Noise Buffers)
  // ---------------------------------------------------------------------------
  setupDroneSynth() {
    if (!this.ctx || !this.masterGain) return;
    this.droneOsc = this.ctx.createOscillator();
    this.droneOsc.type = 'triangle';
    this.droneOsc.frequency.value = 108;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;

    this.droneGain = this.ctx.createGain();
    this.droneGain.gain.value = 0;

    this.droneOsc.connect(filter);
    filter.connect(this.droneGain);
    this.droneGain.connect(this.masterGain);
    this.droneOsc.start();
  }

  playHeartbeat(volume = 0.14) {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Double "lub-dub" pulse
    for (const [offset, volScale] of [[0, 1.0], [0.16, 0.6]]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(64, now + offset);
      osc.frequency.exponentialRampToValueAtTime(34, now + offset + 0.14);

      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(volume * volScale, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    }
  }

  playCricketChirp() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const baseFreq = 3900 + Math.random() * 450;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.015, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.045);
    }
  }

  playBarricadeThud() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.18);

    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  playAlertPing() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (const [offset, freq] of [[0, 680], [0.11, 880]]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.11, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.13);
    }
  }

  playPanicSting() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (const freq of [130, 195, 246]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.linearRampToValueAtTime(freq * 0.85, now + 0.55);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 600;

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.62);
    }
  }

  playSuccessChime() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
    notes.forEach((freq, i) => {
      const t = now + i * 0.1;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.46);
    });
  }

  playFailSting() {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [392.0, 329.63, 261.63]; // G4, E4, C4 descending
    notes.forEach((freq, i) => {
      const t = now + i * 0.18;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.46);
    });
  }
}
