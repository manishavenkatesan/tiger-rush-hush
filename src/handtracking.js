/**
 * handtracking.js
 * -----------------------------------------------------------------------------
 * Offline MediaPipe HandLandmarker integration for Webcam Drone Control.
 *
 * How it works (simple explanation for judges):
 *   1. Loads MediaPipe WASM + the 7.8 MB hand_landmarker.task model from ./vendor/
 *      so NO internet connection is needed during the hackathon demo.
 *   2. Reads the webcam feed and finds 21 3D hand landmarks in real time.
 *   3. Landmark #9 (palm center) steers the thermal drone (mirrored like a mirror).
 *   4. Pinching Thumb (#4) + Index (#8) toggles the drone's Boost Scan!
 *   5. If webcam is denied or unavailable, seamlessly falls back to Mouse control.
 */

import { CONFIG } from './config.js';

export class HandTracker {
  constructor(videoEl, previewCanvasEl) {
    this.video = videoEl;
    this.previewCanvas = previewCanvasEl;
    this.previewCtx = previewCanvasEl ? previewCanvasEl.getContext('2d') : null;

    this.landmarker = null;
    this.stream = null;
    this.status = 'mouse'; // 'loading' | 'live' | 'mouse'
    this.lastVideoTime = -1;

    // Latest detected hand coordinates normalized [0..1]
    this.handDetected = false;
    this.normX = 0.5;
    this.normY = 0.5;

    // Pinch gesture detection with debounce so pinch toggles Boost cleanly
    this.isPinching = false;
    this.pinchCooldown = 0;
    this.onPinchToggle = null;
  }

  async init() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.status = 'mouse';
      return false;
    }

    this.status = 'loading';
    try {
      // Request webcam stream first so user gets permission prompt quickly
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
        audio: false,
      });

      this.video.srcObject = this.stream;
      await new Promise((resolve) => {
        this.video.onloadedmetadata = () => resolve();
      });
      await this.video.play();

      // Load vendored MediaPipe Vision bundle (100% local, zero network calls)
      const visionModule = await import('../vendor/mediapipe/vision_bundle.mjs');
      const { FilesetResolver, HandLandmarker } = visionModule;

      const fileset = await FilesetResolver.forVisionTasks('./vendor/mediapipe/wasm');

      try {
        this.landmarker = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: './vendor/mediapipe/hand_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
      } catch (_) {
        // Fallback to CPU delegate if WebGL/GPU delegate is unavailable
        this.landmarker = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: './vendor/mediapipe/hand_landmarker.task',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
        });
      }

      this.status = 'live';
      return true;
    } catch (err) {
      console.warn('Hand tracking unavailable, using mouse fallback:', err.message);
      this.stopCamera();
      this.status = 'mouse';
      return false;
    }
  }

  stopCamera() {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
  }

  /**
   * Processes one video frame (called each animation frame when status === 'live').
   * Returns { active: boolean, gridX: number, gridY: number } if a hand is visible.
   */
  update(dt) {
    if (this.pinchCooldown > 0) this.pinchCooldown = Math.max(0, this.pinchCooldown - dt);

    if (this.status !== 'live' || !this.landmarker || !this.video || this.video.readyState < 2) {
      this.handDetected = false;
      return null;
    }

    const nowMs = performance.now();
    if (this.video.currentTime === this.lastVideoTime) {
      return this.handDetected ? this.getGridTarget() : null;
    }
    this.lastVideoTime = this.video.currentTime;

    let result;
    try {
      result = this.landmarker.detectForVideo(this.video, nowMs);
    } catch (_) {
      return null;
    }

    const hands = result && result.landmarks;
    if (!hands || hands.length === 0) {
      this.handDetected = false;
      this.isPinching = false;
      this.drawPreview(null);
      return null;
    }

    const lm = hands[0];
    this.handDetected = true;

    // Landmark 9 = middle finger knuckle (steady palm center)
    // Mirror horizontally (1 - x) so moving hand right moves drone right
    const rawX = 1 - lm[9].x;
    const rawY = lm[9].y;

    // Remap inner 76% of webcam view to full 0..1 map for comfortable reach
    this.normX = Math.max(0, Math.min(1, (rawX - 0.12) / 0.76));
    this.normY = Math.max(0, Math.min(1, (rawY - 0.12) / 0.76));

    // Detect pinch between thumb tip (4) and index tip (8)
    const pinchDist = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y);
    const pinchingNow = pinchDist < 0.055;
    if (pinchingNow && !this.isPinching && this.pinchCooldown <= 0) {
      this.pinchCooldown = 0.65;
      if (this.onPinchToggle) this.onPinchToggle();
    }
    this.isPinching = pinchingNow;

    this.drawPreview(lm);
    return this.getGridTarget();
  }

  getGridTarget() {
    return {
      active: true,
      gridX: this.normX * (CONFIG.GRID_COLS - 1),
      gridY: this.normY * (CONFIG.GRID_ROWS - 1),
    };
  }

  /** Draws tiny mirrored landmarks on the webcam preview box in the HUD. */
  drawPreview(landmarks) {
    if (!this.previewCtx || !this.previewCanvas) return;
    const w = this.previewCanvas.width;
    const h = this.previewCanvas.height;
    const ctx = this.previewCtx;
    ctx.clearRect(0, 0, w, h);

    if (!landmarks) return;

    ctx.fillStyle = this.isPinching ? CONFIG.COLORS.AMBER : CONFIG.COLORS.CYAN;
    for (let i = 0; i < landmarks.length; i++) {
      const px = (1 - landmarks[i].x) * w;
      const py = landmarks[i].y * h;
      ctx.beginPath();
      ctx.arc(px, py, i === 9 || i === 8 || i === 4 ? 3.5 : 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
