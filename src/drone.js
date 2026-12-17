/**
 * drone.js
 * -----------------------------------------------------------------------------
 * Thermal Scout Drone controlled by Hand Tracking (or Mouse Fallback).
 *
 * Features:
 *   - Smooth target following (prevents jitter from webcam tracking).
 *   - Tracks hand speed so sudden wild jerks near the tiger spook it.
 *   - Thermal vision circle reveals the tiger inside (with radar sweep & scanlines).
 *   - Boost scan mode (Pinch / Right-Click / B / SPACE): wider vision,
 *     faster battery drain, and louder buzz on the Influence Map.
 *   - Handles temporary "Power Cut" random event (disables thermal feed for 5s).
 */

import { CONFIG } from './config.js';

export class ThermalDrone {
  constructor(startX, startY) {
    this.x = startX;
    this.y = startY;
    this.targetX = startX;
    this.targetY = startY;

    this.battery = CONFIG.DRONE.MAX_BATTERY;
    this.isBoost = false;
    this.powerCutTimer = 0;
    this.isFastMoving = false;
    this.speed = 0;
    this.sweepAngle = 0;
    this.currentRadius = CONFIG.DRONE.NORMAL_RADIUS_TILES;
  }

  get isDisabled() {
    return this.powerCutTimer > 0 || this.battery <= 0;
  }

  setTarget(tx, ty) {
    this.targetX = Math.max(0, Math.min(CONFIG.GRID_COLS - 1, tx));
    this.targetY = Math.max(0, Math.min(CONFIG.GRID_ROWS - 1, ty));
  }

  toggleBoost() {
    if (this.isDisabled) {
      this.isBoost = false;
      return false;
    }
    this.isBoost = !this.isBoost;
    return this.isBoost;
  }

  setBoost(active) {
    if (this.isDisabled) {
      this.isBoost = false;
      return;
    }
    this.isBoost = active;
  }

  triggerPowerCut(duration = CONFIG.DRONE.POWER_CUT_DURATION) {
    this.powerCutTimer = duration;
    this.isBoost = false;
  }

  update(dt, influenceMap) {
    // 1. Update power cut countdown
    if (this.powerCutTimer > 0) {
      this.powerCutTimer = Math.max(0, this.powerCutTimer - dt);
    }

    // 2. Smoothly glide toward hand/mouse target
    const prevX = this.x;
    const prevY = this.y;
    const smooth = 1 - Math.pow(1 - CONFIG.DRONE.SMOOTHING, dt * 60);
    this.x += (this.targetX - this.x) * smooth;
    this.y += (this.targetY - this.y) * smooth;

    const moved = Math.hypot(this.x - prevX, this.y - prevY);
    this.speed = dt > 0 ? moved / dt : 0;
    this.isFastMoving = this.speed > CONFIG.DRONE.FAST_MOVE_THRESHOLD;

    // 3. Battery drain & radius smoothing
    if (!this.isDisabled) {
      const drainRate = this.isBoost ? CONFIG.DRONE.DRAIN_BOOST : CONFIG.DRONE.DRAIN_IDLE;
      this.battery = Math.max(0, this.battery - drainRate * dt);
      if (this.battery <= 0) {
        this.isBoost = false;
      }

      const desiredRadius = this.isBoost
        ? CONFIG.DRONE.BOOST_RADIUS_TILES
        : CONFIG.DRONE.NORMAL_RADIUS_TILES;
      this.currentRadius += (desiredRadius - this.currentRadius) * Math.min(1, dt * 10);

      // Inject subtle drone buzz into the Influence Map
      const buzz = this.isBoost
        ? CONFIG.INFLUENCE.DRONE_BOOST_INJECT
        : CONFIG.INFLUENCE.DRONE_INJECT;
      influenceMap.inject(this.x, this.y, buzz * dt * 3.0, this.isBoost ? 5 : 3);
    } else {
      this.currentRadius += (0 - this.currentRadius) * Math.min(1, dt * 10);
    }

    this.sweepAngle = (this.sweepAngle + dt * (this.isBoost ? 3.2 : 1.9)) % (Math.PI * 2);
  }

  /**
   * Draws the thermal vision circle, animated radar sweep, scanlines, and drone icon.
   */
  draw(ctx, tileSize, offsetX, offsetY) {
    const px = offsetX + (this.x + 0.5) * tileSize;
    const py = offsetY + (this.y + 0.5) * tileSize;
    const radPx = this.currentRadius * tileSize;

    ctx.save();

    if (this.isDisabled) {
      // Draw flickering offline drone reticle
      ctx.strokeStyle = 'rgba(255, 59, 92, 0.75)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(px, py, tileSize * 0.85, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ff3b5c';
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        this.powerCutTimer > 0
          ? `DRONE OFFLINE (${this.powerCutTimer.toFixed(1)}s)`
          : 'BATTERY EMPTY',
        px,
        py - tileSize * 1.1
      );
      ctx.restore();
      return;
    }

    // 1. Dark-blue thermal tint inside vision circle
    ctx.beginPath();
    ctx.arc(px, py, radPx, 0, Math.PI * 2);
    ctx.clip();

    const thermalGrad = ctx.createRadialGradient(px, py, radPx * 0.1, px, py, radPx);
    thermalGrad.addColorStop(0, this.isBoost ? 'rgba(0, 229, 255, 0.18)' : 'rgba(0, 180, 255, 0.13)');
    thermalGrad.addColorStop(0.75, 'rgba(10, 45, 95, 0.16)');
    thermalGrad.addColorStop(1, 'rgba(0, 229, 255, 0.25)');
    ctx.fillStyle = thermalGrad;
    ctx.fillRect(px - radPx, py - radPx, radPx * 2, radPx * 2);

    // 2. Animated radar sweep wedge
    ctx.fillStyle = this.isBoost ? 'rgba(255, 183, 3, 0.14)' : 'rgba(0, 229, 255, 0.12)';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, radPx, this.sweepAngle - 0.55, this.sweepAngle);
    ctx.closePath();
    ctx.fill();

    // 3. Subtle thermal scanlines
    ctx.fillStyle = 'rgba(0, 229, 255, 0.05)';
    for (let sy = py - radPx; sy < py + radPx; sy += 6) {
      ctx.fillRect(px - radPx, sy, radPx * 2, 1);
    }

    ctx.restore();

    // 4. Outer glowing thermal ring & crosshair
    ctx.save();
    ctx.strokeStyle = this.isBoost ? CONFIG.COLORS.AMBER : CONFIG.COLORS.CYAN;
    ctx.lineWidth = this.isBoost ? 2.5 : 1.8;
    ctx.shadowColor = this.isBoost ? CONFIG.COLORS.AMBER : CONFIG.COLORS.CYAN;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(px, py, radPx, 0, Math.PI * 2);
    ctx.stroke();

    // Inner range ring
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.arc(px, py, radPx * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Drone quadcopter center icon
    const arm = tileSize * 0.3;
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px - arm, py - arm);
    ctx.lineTo(px + arm, py + arm);
    ctx.moveTo(px + arm, py - arm);
    ctx.lineTo(px - arm, py + arm);
    ctx.stroke();

    ctx.fillStyle = this.isBoost ? CONFIG.COLORS.AMBER : CONFIG.COLORS.CYAN;
    ctx.beginPath();
    ctx.arc(px, py, tileSize * 0.14, 0, Math.PI * 2);
    ctx.fill();

    if (this.isBoost) {
      ctx.fillStyle = CONFIG.COLORS.AMBER;
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('BOOST SCAN', px, py + radPx + 14);
    }
    ctx.restore();
  }
}
