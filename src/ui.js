/**
 * ui.js
 * -----------------------------------------------------------------------------
 * Manages all HUD elements, Tutorial Overlay, 3-second Calibration Screen,
 * Event Toasts, Debug Demo Mode (D), and the Post-Match Debrief Screen.
 */

import { CONFIG } from './config.js';

export class GameUI {
  constructor() {
    this.$ = (id) => document.getElementById(id);

    // Overlays
    this.tutorialOverlay = this.$('tutorialOverlay');
    this.calibrationOverlay = this.$('calibrationOverlay');
    this.debriefOverlay = this.$('debriefOverlay');

    // Top HUD
    this.timerEl = this.$('matchTimer');
    this.phaseBadgeEl = this.$('phaseBadge');
    this.finalCountdownEl = this.$('finalCountdown');
    this.vignetteEl = this.$('screenVignette');
    this.eventToastEl = this.$('eventToast');

    // Left/Right HUD meters
    this.fearBarEl = this.$('fearBar');
    this.fearValEl = this.$('fearValue');
    this.tigerStateEl = this.$('tigerStateLabel');
    this.noiseBarEl = this.$('noiseBar');
    this.noiseThresholdMarkerEl = this.$('noiseThresholdMarker');
    this.noiseStatusTextEl = this.$('noiseStatusText');
    this.sensitivitySlider = this.$('sensitivitySlider');
    this.sensitivityValEl = this.$('sensitivityVal');

    this.batteryBarEl = this.$('batteryBar');
    this.batteryValEl = this.$('batteryValue');
    this.barricadeValEl = this.$('barricadeValue');
    this.vetBarEl = this.$('vetCalmBar');
    this.vetStatusEl = this.$('vetStatusText');
    this.incidentsEl = this.$('incidentsValue');
    this.multiplierEl = this.$('multiplierBadge');
    this.scoreEl = this.$('scoreValue');

    // Tool buttons & status line
    this.toolBarricadeBtn = this.$('toolBarricade');
    this.toolVetBtn = this.$('toolVet');
    this.btnHeatmap = this.$('btnHeatmap');
    this.btnMute = this.$('btnMute');
    this.statusMicEl = this.$('statusMic');
    this.statusHandEl = this.$('statusHand');
    this.statusSeedEl = this.$('statusSeed');
    this.controlHintEl = this.$('controlHint');

    // Demo Debug Panel (D)
    this.debugPanel = this.$('debugPanel');
    this.debugContent = this.$('debugContent');

    // Calibration UI
    this.calibCountEl = this.$('calibCount');
    this.calibBarEl = this.$('calibNoiseBar');

    this.toastTimeout = null;
  }

  showTutorial(show) {
    this.tutorialOverlay.classList.toggle('hidden', !show);
  }

  showCalibration(show) {
    this.calibrationOverlay.classList.toggle('hidden', !show);
  }

  showDebrief(show) {
    this.debriefOverlay.classList.toggle('hidden', !show);
  }

  updateCalibration(secondsLeft, currentRMS) {
    this.calibCountEl.textContent = Math.max(1, Math.ceil(secondsLeft));
    this.calibBarEl.style.width = `${Math.min(100, Math.round(currentRMS * 160))}%`;
  }

  setActiveTool(tool) {
    this.toolBarricadeBtn.classList.toggle('active', tool === 'barricade');
    this.toolVetBtn.classList.toggle('active', tool === 'vet');
  }

  setHeatmapActive(active) {
    this.btnHeatmap.classList.toggle('active', active);
  }

  setMuteActive(muted) {
    this.btnMute.textContent = muted ? 'SOUND: OFF (M)' : 'SOUND: ON (M)';
    this.btnMute.classList.toggle('muted', muted);
  }

  showToast(message, tone = 'info', durationMs = 3200) {
    this.eventToastEl.textContent = message;
    this.eventToastEl.className = `event-toast tone-${tone}`;
    this.eventToastEl.classList.remove('hidden');
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => {
      this.eventToastEl.classList.add('hidden');
    }, durationMs);
  }

  /**
   * Updates all HUD bars, timer, status badges, and screen edge alerts each frame.
   */
  updateHUD(state) {
    const {
      elapsedTime,
      tiger,
      audio,
      drone,
      barricadesLeft,
      vetProgress,
      vetStatusMsg,
      incidents,
      multiplier,
      score,
      handStatus,
      seed,
      demoMode,
      fps,
      showHeatmap,
    } = state;

    // 1. Timer & Phase
    const remaining = Math.max(0, CONFIG.MATCH_DURATION - elapsedTime);
    const mins = Math.floor(remaining / 60);
    const secs = Math.floor(remaining % 60);
    this.timerEl.textContent = `${mins}:${String(secs).padStart(2, '0')}`;

    const isFinal30 = remaining <= 30 && remaining > 0;
    this.timerEl.classList.toggle('urgent', isFinal30);

    if (elapsedTime < CONFIG.PHASE_SEARCH_END) {
      this.phaseBadgeEl.textContent = 'PHASE 1 · SEARCH';
      this.phaseBadgeEl.className = 'phase-badge phase-search';
    } else if (elapsedTime < CONFIG.PHASE_GUIDE_END) {
      this.phaseBadgeEl.textContent = 'PHASE 2 · GUIDE & PROTECT';
      this.phaseBadgeEl.className = 'phase-badge phase-guide';
    } else {
      this.phaseBadgeEl.textContent = 'FINAL 30s · HIGH TENSION';
      this.phaseBadgeEl.className = 'phase-badge phase-final';
    }

    if (isFinal30 && remaining <= 15) {
      this.finalCountdownEl.textContent = Math.ceil(remaining);
      this.finalCountdownEl.classList.remove('hidden');
    } else {
      this.finalCountdownEl.classList.add('hidden');
    }

    // Screen edge red pulse during panic or final 30s
    this.vignetteEl.classList.toggle('panic-pulse', tiger.state === 'PANIC');
    this.vignetteEl.classList.toggle('final-pulse', isFinal30 && tiger.state !== 'PANIC');

    // 2. Tiger Fear & State
    const fearPct = Math.round(tiger.fear);
    this.fearBarEl.style.width = `${fearPct}%`;
    this.fearBarEl.classList.toggle('high-fear', fearPct >= 75);
    this.fearValEl.textContent = `${fearPct} / 100`;
    this.tigerStateEl.textContent = tiger.state;
    this.tigerStateEl.className = `state-pill state-${tiger.state.toLowerCase()}`;

    // 3. Real Microphone Noise Meter + Threshold Line
    const noisePct = Math.min(100, Math.round(audio.totalNoiseLevel * 100));
    const threshPct = Math.min(95, Math.round(audio.noiseThreshold * 100));
    const isLoud = audio.isNoiseAboveThreshold();
    this.noiseBarEl.style.width = `${noisePct}%`;
    this.noiseBarEl.classList.toggle('loud', isLoud);
    this.noiseThresholdMarkerEl.style.left = `${threshPct}%`;
    this.noiseStatusTextEl.textContent = isLoud ? 'TOO LOUD! SHHH!' : 'QUIET (SAFE)';
    this.noiseStatusTextEl.className = isLoud ? 'status-bad' : 'status-good';

    // 4. Drone Battery, Barricades, Vet Calm, Incidents, Score
    const batPct = Math.round(drone.battery);
    this.batteryBarEl.style.width = `${batPct}%`;
    this.batteryBarEl.classList.toggle('low', batPct <= 25);
    this.batteryValEl.textContent = drone.powerCutTimer > 0
      ? `CUT ${drone.powerCutTimer.toFixed(1)}s`
      : `${batPct}%${drone.isBoost ? ' ⚡BOOST' : ''}`;

    this.barricadeValEl.textContent = `${barricadesLeft} / ${CONFIG.BARRICADE.MAX_STOCK}`;
    this.vetBarEl.style.width = `${Math.round(vetProgress * 100)}%`;
    this.vetStatusEl.textContent = vetStatusMsg;

    this.incidentsEl.textContent = `${incidents} / ${CONFIG.CIVILIANS.MAX_INCIDENTS}`;
    this.incidentsEl.classList.toggle('danger', incidents >= 2);

    this.multiplierEl.textContent = `${multiplier.toFixed(1)}x`;
    this.scoreEl.textContent = `${score}`;

    // 5. Status Line
    this.statusMicEl.textContent = `MIC: ${audio.micStatus === 'live' ? 'live' : 'fallback'}`;
    this.statusMicEl.className = audio.micStatus === 'live' ? 'badge-live' : 'badge-fallback';
    this.statusHandEl.textContent = `HAND: ${handStatus === 'live' ? 'live' : 'mouse'}`;
    this.statusHandEl.className = handStatus === 'live' ? 'badge-live' : 'badge-fallback';
    this.statusSeedEl.textContent = `SEED: #${seed}`;

    if (audio.micStatus === 'fallback') {
      this.controlHintEl.textContent =
        'Hold SPACE: Simulate Noise · B / Right-Click: Boost Scan · Click: Place/Alert · Shift+Click: Vet';
    } else {
      this.controlHintEl.textContent =
        'SPACE / Pinch / B: Boost Scan · Click: Place/Alert · Right-Click: Send Vet · H: Heatmap · M: Mute';
    }

    // 6. Demo Debug Panel (D key)
    this.debugPanel.classList.toggle('hidden', !demoMode);
    if (demoMode) {
      this.debugContent.innerHTML =
        `FPS: <b>${fps}</b><br>` +
        `State: <b>${tiger.state}</b><br>` +
        `Fear: <b>${tiger.fear.toFixed(1)}</b><br>` +
        `Noise: <b>${(audio.totalNoiseLevel * 100).toFixed(1)}%</b> (Thresh ${(audio.noiseThreshold * 100).toFixed(1)}%)<br>` +
        `Heatmap (H): <b>${showHeatmap ? 'ON' : 'OFF'}</b><br>` +
        `Pos: <b>(${tiger.x.toFixed(1)}, ${tiger.y.toFixed(1)})</b>`;
    }
  }

  /**
   * Populates the Post-Match Debrief screen with grade, stats, chart, and replay map.
   */
  populateDebrief(summary, analytics, map, trailHistory) {
    const banner = this.$('debriefBanner');
    const reasonEl = this.$('debriefReason');
    const gradeEl = this.$('debriefGrade');

    banner.textContent = summary.won ? 'TIGER SAFELY RETURNED TO ZOO!' : 'OPERATION ENDED';
    banner.className = summary.won ? 'debrief-banner win' : 'debrief-banner lose';
    reasonEl.textContent = summary.reason;
    gradeEl.textContent = summary.grade;
    gradeEl.className = `grade-badge grade-${summary.grade.toLowerCase()}`;

    this.$('statScore').textContent = summary.totalScore;
    this.$('statCalm').textContent = `${summary.calmScore}%`;
    this.$('statResponse').textContent = summary.responseTime;
    this.$('statDiscipline').textContent = `${summary.noiseDiscipline}%`;
    this.$('statCivilians').textContent = summary.civiliansSafe;
    this.$('statEfficiency').textContent = `${summary.resourceEfficiency}%`;

    this.showDebrief(true);

    // Render Chart.js graph & mini replay map on next layout frame
    requestAnimationFrame(() => {
      analytics.renderFearChart(this.$('fearChartCanvas'));
      analytics.renderMiniReplayMap(this.$('replayMapCanvas'), map, trailHistory);
    });
  }
}
