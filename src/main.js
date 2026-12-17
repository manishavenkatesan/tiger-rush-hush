/**
 * main.js
 * -----------------------------------------------------------------------------
 * Main Game Loop & Orchestrator for "TIGER RUSH: HUSH".
 *
 * Connects all modules together:
 *   CityMap + A* Pathfinding + InfluenceMap + Tiger FSM + ThermalDrone +
 *   AudioEngine (Mic + Procedural Synth) + HandTracker + GameUI + Analytics.
 */

import { CONFIG } from './config.js';
import { CityMap } from './map.js';
import { findPath, isTileWalkable } from './pathfinding.js';
import { InfluenceMap } from './influence.js';
import { Tiger, TIGER_STATE } from './tiger.js';
import { ThermalDrone } from './drone.js';
import { AudioEngine } from './audio.js';
import { HandTracker } from './handtracking.js';
import { GameUI } from './ui.js';
import { MatchAnalytics } from './analytics.js';

class Game {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.ctx = this.canvas.getContext('2d');

    this.ui = new GameUI();
    this.audio = new AudioEngine();
    this.analytics = new MatchAnalytics();
    this.handTracker = new HandTracker(
      document.getElementById('webcamPreview'),
      document.getElementById('handCanvas')
    );

    // Connect hand pinch gesture to drone boost toggle
    this.handTracker.onPinchToggle = () => {
      if (this.phase === 'PLAYING') {
        const boosted = this.drone.toggleBoost();
        this.ui.showToast(boosted ? 'BOOST SCAN ON (Pinch)' : 'BOOST SCAN OFF', 'info', 1400);
        if (boosted) {
          this.analytics.addMarker(this.elapsedTime, 'boost', 'Boost Scan', this.tiger.fear);
        }
      }
    };

    // Match & layout state
    this.phase = 'TUTORIAL'; // 'TUTORIAL' | 'CALIBRATING' | 'PLAYING' | 'ENDED'
    this.currentSeed = this.generateRandomSeed();
    this.map = new CityMap(this.currentSeed);
    this.influenceMap = new InfluenceMap(CONFIG.GRID_COLS, CONFIG.GRID_ROWS);
    this.tiger = new Tiger(this.map.tigerSpawn.x, this.map.tigerSpawn.y);
    this.drone = new ThermalDrone(this.map.tigerSpawn.x + 2, this.map.tigerSpawn.y);

    // Tools & entities
    this.activeTool = 'barricade'; // 'barricade' | 'vet'
    this.barricades = new Set();
    this.barricadesLeft = CONFIG.BARRICADE.MAX_STOCK;
    this.barricadeTimestamps = [];

    this.vet = {
      x: this.map.vetSpawn.x,
      y: this.map.vetSpawn.y,
      path: [],
      pathIndex: 0,
      calmProgress: 0,
      statusMsg: 'Click Vet Tool / Right-Click to deploy',
    };

    this.civilians = [];
    this.civilianSpawnTimer = 0;
    this.incidents = 0;
    this.incidentCooldown = 0;

    // Events, scoring, toggles
    this.elapsedTime = 0;
    this.calibTimer = CONFIG.CALIBRATION_SECONDS;
    this.eventTimer = 18;
    this.dogBarkTimer = 0;
    this.dogBarkPos = null;

    this.multiplier = 1.0;
    this.silentStreak = 0;
    this.bonusScore = 0;

    this.showHeatmap = false;
    this.demoMode = false;
    this.particles = [];
    this.shakeTimer = 0;
    this.shakeMagnitude = 0;

    // Viewport transform (computed on resize)
    this.tileSize = 24;
    this.offsetX = 0;
    this.offsetY = 0;
    this.lastFrameMs = performance.now();
    this.fps = 60;
    this.fpsAccum = 0;
    this.fpsFrames = 0;

    this.bindEvents();
    this.handleResize();
    this.ui.showTutorial(true);
    requestAnimationFrame((ts) => this.loop(ts));
  }

  generateRandomSeed() {
    return Math.floor(100000 + Math.random() * 899999);
  }

  /**
   * Resets match state for either a brand-new map or replaying the exact same seed.
   */
  resetMatch(seed) {
    this.currentSeed = seed;
    this.map = new CityMap(seed);
    this.influenceMap.clear();
    this.tiger = new Tiger(this.map.tigerSpawn.x, this.map.tigerSpawn.y);
    this.drone = new ThermalDrone(this.map.tigerSpawn.x + 2, this.map.tigerSpawn.y);

    this.barricades.clear();
    this.barricadesLeft = CONFIG.BARRICADE.MAX_STOCK;
    this.barricadeTimestamps = [];

    this.vet = {
      x: this.map.vetSpawn.x,
      y: this.map.vetSpawn.y,
      path: [],
      pathIndex: 0,
      calmProgress: 0,
      statusMsg: 'Ready — Right-Click map to send Vet',
    };

    this.civilians = [];
    this.civilianSpawnTimer = 0;
    this.incidents = 0;
    this.incidentCooldown = 0;

    this.elapsedTime = 0;
    this.eventTimer = 18;
    this.dogBarkTimer = 0;
    this.dogBarkPos = null;

    this.multiplier = 1.0;
    this.silentStreak = 0;
    this.bonusScore = 0;
    this.particles = [];
    this.shakeTimer = 0;

    this.analytics.reset();
    this.ui.showDebrief(false);
    this.ui.setActiveTool(this.activeTool);
  }

  /**
   * Starts permissions + 3-second "Stay Silent" calibration.
   */
  async beginMission(recalibrate = true) {
    this.ui.showTutorial(false);
    this.ui.showDebrief(false);

    // Initialize audio + mic + webcam on user gesture
    await this.audio.init(true);
    if (this.handTracker.status === 'mouse' && !this.handTracker.landmarker) {
      this.handTracker.init(); // Non-blocking so UI starts smoothly
    }

    if (recalibrate) {
      this.phase = 'CALIBRATING';
      this.calibTimer = CONFIG.CALIBRATION_SECONDS;
      this.audio.startCalibration();
      this.ui.showCalibration(true);
    } else {
      this.phase = 'PLAYING';
      this.ui.showToast('MISSION LIVE — Stay silent & locate the tiger!', 'info');
    }
  }

  // ---------------------------------------------------------------------------
  // INPUT & WINDOW EVENTS
  // ---------------------------------------------------------------------------
  bindEvents() {
    window.addEventListener('resize', () => this.handleResize());

    document.getElementById('btnStartMission').addEventListener('click', () => {
      this.resetMatch(this.generateRandomSeed());
      this.beginMission(true);
    });

    document.getElementById('btnSkipTutorial').addEventListener('click', () => {
      this.resetMatch(this.generateRandomSeed());
      this.beginMission(true);
    });

    document.getElementById('btnPlayAgain').addEventListener('click', () => {
      this.resetMatch(this.generateRandomSeed());
      this.beginMission(false);
    });

    document.getElementById('btnReplaySeed').addEventListener('click', () => {
      this.resetMatch(this.currentSeed);
      this.beginMission(false);
    });

    this.ui.toolBarricadeBtn.addEventListener('click', () => {
      this.activeTool = 'barricade';
      this.ui.setActiveTool('barricade');
    });
    this.ui.toolVetBtn.addEventListener('click', () => {
      this.activeTool = 'vet';
      this.ui.setActiveTool('vet');
    });
    this.ui.btnHeatmap.addEventListener('click', () => this.toggleHeatmap());
    this.ui.btnMute.addEventListener('click', () => {
      const m = this.audio.toggleMute();
      this.ui.setMuteActive(m);
    });

    this.ui.sensitivitySlider.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      this.audio.setSensitivity(val);
      this.ui.sensitivityValEl.textContent = `${val.toFixed(2)}x`;
    });

    // Mouse drone control + click actions
    this.canvas.addEventListener('mousemove', (e) => {
      if (this.phase !== 'PLAYING') return;
      if (this.handTracker.status !== 'live' || !this.handTracker.handDetected) {
        const g = this.screenToGrid(e.clientX, e.clientY);
        this.drone.setTarget(g.x, g.y);
      }
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.phase !== 'PLAYING') return;
      const g = this.screenToGrid(e.clientX, e.clientY);
      const tx = Math.round(g.x);
      const ty = Math.round(g.y);

      if (e.button === 2 || e.shiftKey) {
        // Right-click or Shift+Click always sends the Vet Team
        this.commandVet(tx, ty);
        return;
      }

      if (e.button === 0) {
        // First check if player clicked a civilian to send "Clear Area!" alert
        if (this.tryAlertCivilianAt(g.x, g.y)) return;

        if (this.activeTool === 'vet') {
          this.commandVet(tx, ty);
        } else {
          this.tryPlaceBarricade(tx, ty);
        }
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.repeat && e.code !== 'Space' && e.code !== 'KeyN') return;

      if (this.phase === 'TUTORIAL' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        this.resetMatch(this.generateRandomSeed());
        this.beginMission(true);
        return;
      }

      if (e.code === 'KeyH') {
        this.toggleHeatmap();
      } else if (e.code === 'KeyD') {
        this.demoMode = !this.demoMode;
        this.ui.showToast(`DEMO DEBUG MODE: ${this.demoMode ? 'ON' : 'OFF'}`, 'info', 1600);
      } else if (e.code === 'KeyM') {
        const m = this.audio.toggleMute();
        this.ui.setMuteActive(m);
      } else if (e.code === 'Digit1') {
        this.activeTool = 'barricade';
        this.ui.setActiveTool('barricade');
      } else if (e.code === 'Digit2' || e.code === 'KeyV') {
        this.activeTool = 'vet';
        this.ui.setActiveTool('vet');
      } else if (e.code === 'KeyB') {
        if (this.phase === 'PLAYING') {
          const boosted = this.drone.toggleBoost();
          if (boosted) {
            this.analytics.addMarker(this.elapsedTime, 'boost', 'Boost Scan', this.tiger.fear);
          }
        }
      } else if (e.code === 'KeyN') {
        this.audio.isSimulatingNoise = true;
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (this.phase === 'PLAYING') {
          if (this.audio.micStatus === 'fallback') {
            // In no-mic fallback mode, holding SPACE simulates room noise
            this.audio.isSimulatingNoise = true;
          } else {
            // With live mic, SPACE toggles Drone Boost Scan
            const boosted = this.drone.toggleBoost();
            if (boosted) {
              this.analytics.addMarker(this.elapsedTime, 'boost', 'Boost Scan', this.tiger.fear);
            }
          }
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' || e.code === 'KeyN') {
        this.audio.isSimulatingNoise = false;
      }
    });
  }

  toggleHeatmap() {
    this.showHeatmap = !this.showHeatmap;
    this.ui.setHeatmapActive(this.showHeatmap);
  }

  handleResize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = w * dpr;
    this.canvas.height = h * dpr;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Reserve clean margins for top & bottom HUD bars
    const padX = 24;
    const topHud = 86;
    const botHud = 96;
    const availW = Math.max(320, w - padX * 2);
    const availH = Math.max(240, h - topHud - botHud);

    this.tileSize = Math.max(
      12,
      Math.floor(Math.min(availW / CONFIG.GRID_COLS, availH / CONFIG.GRID_ROWS))
    );
    const mapW = this.tileSize * CONFIG.GRID_COLS;
    const mapH = this.tileSize * CONFIG.GRID_ROWS;
    this.offsetX = Math.floor((w - mapW) / 2);
    this.offsetY = Math.floor(topHud + (availH - mapH) / 2);
  }

  screenToGrid(clientX, clientY) {
    const gx = (clientX - this.offsetX) / this.tileSize - 0.5;
    const gy = (clientY - this.offsetY) / this.tileSize - 0.5;
    return {
      x: Math.max(0, Math.min(CONFIG.GRID_COLS - 1, gx)),
      y: Math.max(0, Math.min(CONFIG.GRID_ROWS - 1, gy)),
    };
  }

  // ---------------------------------------------------------------------------
  // PLAYER ACTIONS (BARRICADES, VET TEAM, CIVILIANS)
  // ---------------------------------------------------------------------------
  tryPlaceBarricade(tx, ty) {
    if (this.barricadesLeft <= 0) {
      this.ui.showToast('No barricades left!', 'warn', 1800);
      return;
    }
    if (!this.map.canPlaceBarricade(tx, ty)) {
      this.ui.showToast('Place barricades only on roads or parks!', 'warn', 1800);
      return;
    }
    const key = `${tx},${ty}`;
    if (this.barricades.has(key)) return;

    // Cannot place directly on the tiger or vet van
    if (Math.hypot(tx - this.tiger.x, ty - this.tiger.y) < 1.1) {
      this.ui.showToast('Cannot place barricade directly on the tiger!', 'warn', 1800);
      return;
    }

    // Ensure player never completely seals off the tiger from the Zoo Enclosure
    const testBarricades = new Set(this.barricades);
    testBarricades.add(key);
    const zooReachable = findPath(
      this.map,
      { x: Math.round(this.tiger.x), y: Math.round(this.tiger.y) },
      this.map.enclosureCenter,
      { barricades: testBarricades, ignoreInfluence: true, allowBoundaryGate: false }
    );
    if (zooReachable.length === 0) {
      this.ui.showToast('Keep at least one route open to the Zoo Enclosure!', 'warn', 2200);
      return;
    }

    this.barricades.add(key);
    this.barricadesLeft--;
    this.audio.playBarricadeThud();
    this.audio.addNoiseSpike(CONFIG.BARRICADE.NOISE_SPIKE);
    this.influenceMap.inject(tx, ty, CONFIG.INFLUENCE.BARRICADE_INJECT, 5);
    this.spawnParticles(tx, ty, CONFIG.COLORS.AMBER, 12);
    this.triggerShake(0.18, 4);

    // Reroute Vet Van if its current path crosses the new barricade
    if (this.vet.path.length > this.vet.pathIndex) {
      const dest = this.vet.path[this.vet.path.length - 1];
      this.commandVet(dest.x, dest.y);
    }

    // Check barricade spam penalty
    const now = this.elapsedTime;
    this.barricadeTimestamps = this.barricadeTimestamps.filter(
      (t) => now - t <= CONFIG.BARRICADE.COOLDOWN_SPAM_WINDOW
    );
    this.barricadeTimestamps.push(now);
    if (this.barricadeTimestamps.length >= 2) {
      this.tiger.fear = Math.min(100, this.tiger.fear + CONFIG.TIGER.FEAR_SPIKE_BARRICADE_SPAM);
      this.ui.showToast('BARRICADE SPAM! The noise startled the tiger!', 'danger', 2400);
    }

    // Check Predictive Barricade Skill Bonus (placed ahead of tiger's visible path)
    if (this.tiger.isCurrentlySeen && this.tiger.path.length > this.tiger.pathIndex) {
      const lookahead = this.tiger.path.slice(this.tiger.pathIndex, this.tiger.pathIndex + 9);
      const hitPredicted = lookahead.some((p) => Math.hypot(p.x - tx, p.y - ty) <= 1.2);
      if (hitPredicted) {
        const pts = Math.round(CONFIG.SCORING.PREDICTIVE_BARRICADE_BONUS * this.multiplier);
        this.bonusScore += pts;
        this.analytics.predictiveBarricades++;
        this.ui.showToast(`PREDICTIVE BARRICADE! +${pts}`, 'good', 2000);
      }
    }

    this.analytics.addMarker(this.elapsedTime, 'barricade', 'Barricade Placed', this.tiger.fear);
    this.tiger.invalidatePath();
  }

  commandVet(tx, ty) {
    if (!isTileWalkable(this.map, tx, ty, this.barricades, false)) {
      this.ui.showToast('Vet van cannot drive onto buildings, water, or barricades!', 'warn', 1800);
      return;
    }
    const path = findPath(
      this.map,
      { x: this.vet.x, y: this.vet.y },
      { x: tx, y: ty },
      { barricades: this.barricades, preferRoads: true, allowBoundaryGate: false }
    );
    if (path.length > 0) {
      this.vet.path = path;
      this.vet.pathIndex = Math.min(1, path.length - 1);
      this.spawnParticles(tx, ty, CONFIG.COLORS.VET, 6);
    }
  }

  tryAlertCivilianAt(gx, gy) {
    let closest = null;
    let bestD = 1.4;
    for (const c of this.civilians) {
      const d = Math.hypot(c.x - gx, c.y - gy);
      if (d < bestD) {
        bestD = d;
        closest = c;
      }
    }
    if (!closest) return false;

    closest.alertTimer = 4.5;
    this.audio.playAlertPing();
    this.audio.addNoiseSpike(CONFIG.CIVILIANS.ALERT_NOISE_SPIKE);
    this.influenceMap.inject(closest.x, closest.y, 2.5, 4);
    this.spawnParticles(closest.x, closest.y, '#38bdf8', 10);
    this.ui.showToast('CLEAR AREA alert sent to civilian!', 'info', 1500);
    return true;
  }

  // ---------------------------------------------------------------------------
  // MAIN ANIMATION LOOP (60 FPS)
  // ---------------------------------------------------------------------------
  loop(nowMs) {
    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    // FPS counter for Demo Mode
    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (this.phase === 'CALIBRATING') {
      this.updateCalibration(dt);
    } else if (this.phase === 'PLAYING') {
      this.updateGame(dt);
    }

    this.render(nowMs / 1000);
    requestAnimationFrame((ts) => this.loop(ts));
  }

  updateCalibration(dt) {
    this.calibTimer -= dt;
    this.audio.sampleCalibration();
    const currentRMS = this.audio.readMicRMS() * this.audio.sensitivity;
    this.ui.updateCalibration(this.calibTimer, currentRMS);

    if (this.calibTimer <= 0) {
      this.audio.finishCalibration();
      this.ui.showCalibration(false);
      this.phase = 'PLAYING';
      this.ui.showToast('CALIBRATED! Shhh... find the tiger with your drone!', 'good', 3000);
    }
  }

  updateGame(dt) {
    this.elapsedTime += dt;
    const isFinal30 = this.elapsedTime >= CONFIG.PHASE_GUIDE_END;

    // 1. Hand tracking input -> Drone target
    const handTarget = this.handTracker.update(dt);
    if (handTarget && handTarget.active) {
      this.drone.setTarget(handTarget.gridX, handTarget.gridY);
    }

    // 2. Drone & Audio
    this.drone.update(dt, this.influenceMap);
    this.audio.update(dt, this.tiger.fear, !this.drone.isDisabled, this.drone.isBoost, isFinal30);

    // Inject microphone noise into Influence Map near the city center / drone
    if (this.audio.isNoiseAboveThreshold()) {
      const excess = this.audio.totalNoiseLevel - this.audio.noiseThreshold;
      const injectPos = this.tiger.isCurrentlySeen
        ? { x: this.drone.x, y: this.drone.y }
        : { x: this.tiger.x, y: this.tiger.y };
      this.influenceMap.inject(
        injectPos.x,
        injectPos.y,
        CONFIG.INFLUENCE.MIC_INJECT * Math.min(2, excess * 5) * dt * 4,
        7
      );
      this.silentStreak = 0;
      this.multiplier = Math.max(1.0, this.multiplier - dt * 0.25);
    } else {
      this.silentStreak += dt;
      if (this.silentStreak >= CONFIG.SCORING.SILENT_STREAK_STEP) {
        this.silentStreak -= CONFIG.SCORING.SILENT_STREAK_STEP;
        this.multiplier = Math.min(CONFIG.SCORING.MAX_MULTIPLIER, this.multiplier + 0.2);
      }
    }

    // 3. Random Events (Phase 2 & Final 30s) + Adaptive Difficulty
    this.updateEvents(dt);

    // 4. Civilians
    this.updateCivilians(dt);

    // 5. Influence Map Diffusion & Decay
    this.influenceMap.update(dt, this.map);

    // 6. Tiger FSM & A*
    this.tiger.update(dt, {
      map: this.map,
      influenceMap: this.influenceMap,
      barricades: this.barricades,
      drone: this.drone,
      noiseLevel: this.audio.totalNoiseLevel,
      noiseThreshold: this.audio.noiseThreshold,
      civilians: this.civilians,
      elapsedTime: this.elapsedTime,
      onEnterPanic: () => {
        this.audio.playPanicSting();
        this.triggerShake(0.45, 7);
        this.ui.showToast('TIGER PANICKED! Stay silent and block boundary gates!', 'danger', 3200);
        this.analytics.addMarker(this.elapsedTime, 'panic', 'Tiger Panicked', this.tiger.fear);
      },
      onExitPanic: () => {
        this.ui.showToast('Panic subsided — keep the room quiet!', 'info', 2000);
      },
    });

    if (this.tiger.isCurrentlySeen && this.analytics.firstSpotTime === null) {
      this.analytics.firstSpotTime = this.elapsedTime;
      this.bonusScore += 100;
      this.ui.showToast('TIGER LOCATED! Guide it with barricades & send Vet Team!', 'good', 2600);
    }

    // 7. Vet Team Movement & Calming Mechanic
    this.updateVetTeam(dt);

    // 8. Particles & Screen Shake
    this.updateParticles(dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    // 9. Telemetry sample every 1 second
    this.analytics.sampleTimer += dt;
    if (this.analytics.sampleTimer >= 1.0) {
      this.analytics.sampleTimer -= 1.0;
      this.analytics.recordSample(
        this.elapsedTime,
        this.tiger.fear,
        this.audio.totalNoiseLevel,
        this.tiger.state,
        !this.audio.isNoiseAboveThreshold()
      );
    }

    // 10. Check WIN / LOSE conditions
    this.checkOutcome();

    // 11. Update HUD
    const liveScore = Math.round(
      this.bonusScore + this.analytics.quietTime * 8 * this.multiplier
    );
    this.ui.updateHUD({
      elapsedTime: this.elapsedTime,
      tiger: this.tiger,
      audio: this.audio,
      drone: this.drone,
      barricadesLeft: this.barricadesLeft,
      vetProgress: this.vet.calmProgress,
      vetStatusMsg: this.vet.statusMsg,
      incidents: this.incidents,
      multiplier: this.multiplier,
      score: liveScore,
      handStatus: this.handTracker.status,
      seed: this.currentSeed,
      demoMode: this.demoMode,
      fps: this.fps,
      showHeatmap: this.showHeatmap,
    });
  }

  updateVetTeam(dt) {
    // Move along road path
    if (this.vet.path.length > 0 && this.vet.pathIndex < this.vet.path.length) {
      const target = this.vet.path[this.vet.pathIndex];
      const dx = target.x - this.vet.x;
      const dy = target.y - this.vet.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.12) {
        this.vet.pathIndex++;
      } else {
        const step = Math.min(dist, CONFIG.VET.SPEED * dt);
        this.vet.x += (dx / dist) * step;
        this.vet.y += (dy / dist) * step;
      }
    }

    this.influenceMap.inject(this.vet.x, this.vet.y, CONFIG.INFLUENCE.VET_INJECT * dt, 2);

    // If tiger is already CALMED or RETURNING, keep progress full
    if (this.tiger.state === TIGER_STATE.CALMED || this.tiger.state === TIGER_STATE.RETURNING) {
      this.vet.calmProgress = 1;
      this.vet.statusMsg = 'Escorting tiger safely to Zoo — STAY QUIET!';
      return;
    }

    const distToTiger = Math.hypot(this.vet.x - this.tiger.x, this.vet.y - this.tiger.y);
    const inRange = distToTiger <= CONFIG.VET.CALM_RADIUS_TILES;
    const lowFear = this.tiger.fear < CONFIG.VET.MAX_TIGER_FEAR_TO_CALM;
    const isQuiet = !this.audio.isNoiseAboveThreshold();

    if (inRange && lowFear && isQuiet) {
      this.vet.calmProgress = Math.min(1, this.vet.calmProgress + dt / CONFIG.VET.CALM_DURATION);
      this.vet.statusMsg = `CALMING TIGER (${Math.round(this.vet.calmProgress * 100)}%) — Hold silence!`;

      if (this.vet.calmProgress >= 1) {
        this.tiger.triggerCalmed(this.map, this.barricades, this.influenceMap);
        this.audio.playSuccessChime();
        const pts = Math.round(CONFIG.SCORING.QUIET_VET_BONUS * this.multiplier);
        this.bonusScore += pts;
        this.spawnParticles(this.tiger.x, this.tiger.y, CONFIG.COLORS.GREEN, 22);
        this.analytics.addMarker(this.elapsedTime, 'calmed', 'Tiger Calmed', this.tiger.fear);
        this.ui.showToast('TIGER CALMED! Keep path quiet until it enters Zoo!', 'good', 3500);
      }
    } else if (inRange) {
      this.vet.calmProgress = Math.max(0, this.vet.calmProgress - CONFIG.VET.CALM_DECAY_WHEN_LOUD * dt * 0.25);
      if (!isQuiet) this.vet.statusMsg = 'TOO LOUD! Silence needed to calm!';
      else this.vet.statusMsg = `Tiger fear ${Math.round(this.tiger.fear)} ≥ 40 — wait to calm!`;
    } else {
      this.vet.calmProgress = Math.max(0, this.vet.calmProgress - dt * 0.08);
      this.vet.statusMsg = `Distance: ${distToTiger.toFixed(1)} tiles (need < ${CONFIG.VET.CALM_RADIUS_TILES})`;
    }
  }

  updateCivilians(dt) {
    if (this.incidentCooldown > 0) this.incidentCooldown = Math.max(0, this.incidentCooldown - dt);

    if (this.elapsedTime >= CONFIG.CIVILIANS.START_TIME && this.civilians.length < CONFIG.CIVILIANS.MAX_COUNT) {
      this.civilianSpawnTimer -= dt;
      if (this.civilianSpawnTimer <= 0) {
        // Adaptive difficulty scales civilian spawn pacing
        const doingWell = this.tiger.fear < 32 && this.incidents === 0;
        const interval = doingWell ? CONFIG.CIVILIANS.SPAWN_INTERVAL * 0.8 : CONFIG.CIVILIANS.SPAWN_INTERVAL;
        this.civilianSpawnTimer = interval;
        this.spawnCivilian();
      }
    }

    for (let i = 0; i < this.civilians.length; i++) {
      const c = this.civilians[i];
      if (c.alertTimer > 0) c.alertTimer = Math.max(0, c.alertTimer - dt);

      if (!c.target || Math.hypot(c.x - c.target.x, c.y - c.target.y) < 0.35) {
        c.target = this.pickRoadTarget(c);
      }

      const speed = c.alertTimer > 0 ? CONFIG.CIVILIANS.ALERT_FLEE_SPEED : CONFIG.CIVILIANS.SPEED;
      const dx = c.target.x - c.x;
      const dy = c.target.y - c.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.05) {
        const nx = c.x + (dx / dist) * Math.min(dist, speed * dt);
        const ny = c.y + (dy / dist) * Math.min(dist, speed * dt);
        if (isTileWalkable(this.map, Math.round(nx), Math.round(ny), this.barricades, false)) {
          c.x = nx;
          c.y = ny;
        } else {
          c.target = this.pickRoadTarget(c);
        }
      }

      // Civilians inject subtle local noise
      this.influenceMap.inject(c.x, c.y, CONFIG.INFLUENCE.CIVILIAN_INJECT * dt * 2.2, 3);

      // Endangerment check ONLY while tiger is in PANIC (never depicts violence)
      if (this.tiger.state === TIGER_STATE.PANIC && this.incidentCooldown <= 0) {
        const dTiger = Math.hypot(c.x - this.tiger.x, c.y - this.tiger.y);
        if (dTiger <= CONFIG.CIVILIANS.ENDANGER_RADIUS_TILES) {
          this.incidents++;
          this.incidentCooldown = CONFIG.CIVILIANS.INCIDENT_COOLDOWN;
          c.alertTimer = 5.0;
          this.audio.playAlertPing();
          this.triggerShake(0.3, 6);
          this.analytics.addMarker(
            this.elapsedTime,
            'incident',
            `Civilian Incident #${this.incidents}`,
            this.tiger.fear
          );
          this.ui.showToast(
            `CIVILIAN ENDANGERED (${this.incidents}/${CONFIG.CIVILIANS.MAX_INCIDENTS})! Click crowds to clear area!`,
            'danger',
            3200
          );
        }
      }
    }
  }

  spawnCivilian() {
    if (this.map.roadTiles.length === 0) return;
    for (let attempt = 0; attempt < 10; attempt++) {
      const tile = this.map.roadTiles[Math.floor(Math.random() * this.map.roadTiles.length)];
      if (Math.hypot(tile.x - this.tiger.x, tile.y - this.tiger.y) > 7) {
        this.civilians.push({
          x: tile.x,
          y: tile.y,
          target: null,
          alertTimer: 0,
        });
        return;
      }
    }
  }

  pickRoadTarget(civ) {
    if (this.map.roadTiles.length === 0) return { x: civ.x, y: civ.y };
    // If alerted, run away from tiger
    if (civ.alertTimer > 0) {
      let best = this.map.roadTiles[0];
      let bestDist = -1;
      for (let i = 0; i < 8; i++) {
        const candidate = this.map.roadTiles[Math.floor(Math.random() * this.map.roadTiles.length)];
        const d = Math.hypot(candidate.x - this.tiger.x, candidate.y - this.tiger.y);
        if (d > bestDist) {
          bestDist = d;
          best = candidate;
        }
      }
      return best;
    }
    return this.map.roadTiles[Math.floor(Math.random() * this.map.roadTiles.length)];
  }

  updateEvents(dt) {
    // Active stray dog bark spike
    if (this.dogBarkTimer > 0 && this.dogBarkPos) {
      this.dogBarkTimer -= dt;
      this.influenceMap.inject(this.dogBarkPos.x, this.dogBarkPos.y, 4.5 * dt * 4, 5);
    }

    if (this.elapsedTime < CONFIG.PHASE_SEARCH_END) return;

    this.eventTimer -= dt;
    if (this.eventTimer <= 0) {
      // Adaptive difficulty: tune next event delay based on player state
      const doingWell = this.tiger.fear < 30 && this.incidents === 0;
      const struggling = this.tiger.fear > 72 || this.incidents >= 2;
      let nextDelay = CONFIG.EVENTS.BASE_INTERVAL;
      if (doingWell) nextDelay = CONFIG.EVENTS.MIN_INTERVAL + Math.random() * 6;
      else if (struggling) nextDelay = CONFIG.EVENTS.BASE_INTERVAL + 9;
      else nextDelay += (Math.random() - 0.5) * 6;

      this.eventTimer = nextDelay;
      this.triggerRandomEvent();
    }
  }

  triggerRandomEvent() {
    const roll = Math.random();
    if (roll < 0.38) {
      // Stray dog barking noise spike
      const spot =
        this.map.roadTiles[Math.floor(Math.random() * Math.max(1, this.map.roadTiles.length))] ||
        this.map.tigerSpawn;
      this.dogBarkPos = { x: spot.x, y: spot.y };
      this.dogBarkTimer = CONFIG.EVENTS.DOG_BARK_DURATION;
      this.audio.addNoiseSpike(0.45);
      this.audio.playAlertPing();
      this.ui.showToast('EVENT: Stray dog barking! Local noise spike!', 'warn', 2800);
    } else if (roll < 0.72) {
      // Crowd gathering
      this.spawnCivilian();
      this.spawnCivilian();
      this.audio.playAlertPing();
      this.ui.showToast('EVENT: Crowd gathering on main road! Click to clear!', 'warn', 2800);
    } else {
      // Power cut disables drone for 5s
      this.drone.triggerPowerCut(CONFIG.EVENTS.POWER_CUT_DURATION);
      this.audio.playAlertPing();
      this.ui.showToast('EVENT: Power cut! Drone thermal offline for 5s!', 'danger', 3000);
    }
  }

  checkOutcome() {
    // WIN: Calmed/Returning tiger reaches Zoo Enclosure before 3:00
    if (
      (this.tiger.state === TIGER_STATE.CALMED || this.tiger.state === TIGER_STATE.RETURNING) &&
      this.map.isEnclosure(this.tiger.x, this.tiger.y)
    ) {
      this.endMatch(true, 'The tiger calmly walked back into the Chennai Zoo safe enclosure!');
      return;
    }

    // LOSE 1: Panicked tiger escapes through a city boundary gate
    if (this.tiger.state === TIGER_STATE.PANIC && this.map.isBoundaryGate(this.tiger.x, this.tiger.y)) {
      this.endMatch(
        false,
        'The tiger panicked and escaped through the city boundary. Stay calm next time.'
      );
      return;
    }

    // LOSE 2: 3 civilian endangerment incidents
    if (this.incidents >= CONFIG.CIVILIANS.MAX_INCIDENTS) {
      this.endMatch(
        false,
        '3 civilian endangerment incidents occurred. Guide crowds away sooner and keep fear low.'
      );
      return;
    }

    // LOSE 3: Time runs out at 3:00
    if (this.elapsedTime >= CONFIG.MATCH_DURATION) {
      this.endMatch(
        false,
        'Time ran out (3:00). Locate the tiger faster and calm it with the vet team before dawn.'
      );
    }
  }

  endMatch(won, reason) {
    this.phase = 'ENDED';
    this.audio.isSimulatingNoise = false;

    if (won) this.audio.playSuccessChime();
    else this.audio.playFailSting();

    // Ensure at least one final sample exists for the graph
    this.analytics.recordSample(
      this.elapsedTime,
      this.tiger.fear,
      this.audio.totalNoiseLevel,
      this.tiger.state,
      !this.audio.isNoiseAboveThreshold()
    );

    const summary = this.analytics.computeSummary({
      won,
      reason,
      elapsedTime: this.elapsedTime,
      barricadesUsed: CONFIG.BARRICADE.MAX_STOCK - this.barricadesLeft,
      incidents: this.incidents,
      batteryRemaining: this.drone.battery,
      bonusScore: this.bonusScore,
    });

    this.ui.populateDebrief(summary, this.analytics, this.map, this.tiger.trailHistory);
  }

  // ---------------------------------------------------------------------------
  // PARTICLES & RENDERING
  // ---------------------------------------------------------------------------
  spawnParticles(gx, gy, color, count) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 2.4;
      this.particles.push({
        x: gx,
        y: gy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.4 + Math.random() * 0.45,
        maxLife: 0.85,
        color,
      });
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  triggerShake(duration, magnitude) {
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeMagnitude = magnitude;
  }

  render(timeSec) {
    const ctx = this.ctx;
    const w = window.innerWidth;
    const h = window.innerHeight;

    ctx.fillStyle = CONFIG.COLORS.BG;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    if (this.shakeTimer > 0) {
      const sx = (Math.random() - 0.5) * 2 * this.shakeMagnitude;
      const sy = (Math.random() - 0.5) * 2 * this.shakeMagnitude;
      ctx.translate(sx, sy);
    }

    // 1. City Map + Enclosure + Gates + Barricades
    this.map.draw(ctx, this.tileSize, this.offsetX, this.offsetY, timeSec, this.barricades);

    // 2. Influence Heatmap Overlay (H key or Demo Mode)
    if (this.showHeatmap) {
      this.influenceMap.drawOverlay(ctx, this.tileSize, this.offsetX, this.offsetY, this.demoMode);
    }

    // 3. Civilians
    this.drawCivilians(ctx);

    // 4. Vet Team + Calm Radius
    this.drawVetTeam(ctx, timeSec);

    // 5. Tiger (only visible inside Drone thermal view, Returning, or Demo Mode)
    this.tiger.draw(
      ctx,
      this.tileSize,
      this.offsetX,
      this.offsetY,
      timeSec,
      this.drone,
      this.demoMode
    );

    // 6. Drone Thermal Vision Circle
    this.drone.draw(ctx, this.tileSize, this.offsetX, this.offsetY);

    // 7. Particles
    for (const p of this.particles) {
      const px = this.offsetX + (p.x + 0.5) * this.tileSize;
      const py = this.offsetY + (p.y + 0.5) * this.tileSize;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  drawCivilians(ctx) {
    ctx.save();
    for (const c of this.civilians) {
      const px = this.offsetX + (c.x + 0.5) * this.tileSize;
      const py = this.offsetY + (c.y + 0.5) * this.tileSize;

      ctx.fillStyle = c.alertTimer > 0 ? '#38bdf8' : '#e2e8f0';
      ctx.beginPath();
      ctx.arc(px, py, this.tileSize * 0.22, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = c.alertTimer > 0 ? '#38bdf8' : 'rgba(248, 250, 252, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, this.tileSize * 0.34, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawVetTeam(ctx, timeSec) {
    const px = this.offsetX + (this.vet.x + 0.5) * this.tileSize;
    const py = this.offsetY + (this.vet.y + 0.5) * this.tileSize;
    const calmRadPx = CONFIG.VET.CALM_RADIUS_TILES * this.tileSize;

    ctx.save();

    // Subtle calming range ring around Vet Van
    ctx.strokeStyle =
      this.vet.calmProgress > 0
        ? 'rgba(34, 229, 138, 0.55)'
        : 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(px, py, calmRadPx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Active progress arc around Vet Van when calming
    if (this.vet.calmProgress > 0 && this.vet.calmProgress < 1) {
      ctx.strokeStyle = CONFIG.COLORS.GREEN;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(
        px,
        py,
        this.tileSize * 0.58,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * this.vet.calmProgress
      );
      ctx.stroke();
    }

    // Vet Van glowing badge
    const size = this.tileSize * 0.7;
    ctx.shadowColor = CONFIG.COLORS.VET;
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.roundRect(px - size / 2, py - size / 2, size, size, 5);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Medical / Wildlife rescue cross
    ctx.fillStyle = '#ffffff';
    const cw = size * 0.52;
    const ct = Math.max(2, size * 0.18);
    ctx.fillRect(px - cw / 2, py - ct / 2, cw, ct);
    ctx.fillRect(px - ct / 2, py - cw / 2, ct, cw);

    // Label
    ctx.fillStyle = '#bae6fd';
    ctx.font = `700 ${Math.max(9, Math.floor(this.tileSize * 0.3))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('VET', px, py + size * 0.85);

    ctx.restore();
  }
}

// Boot the game once DOM is ready
window.addEventListener('DOMContentLoaded', () => {
  window.__TIGER_RUSH__ = new Game();
});
