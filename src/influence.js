/**
 * influence.js
 * -----------------------------------------------------------------------------
 * 2D Influence Map (Threat & Noise Diffusion Grid)
 *
 * How it works (simple explanation for judges):
 *   Every sound or threat (your microphone, drone buzz, barricades, civilians)
 *   "injects" heat into the 2D grid at its position.
 *   Each frame, that heat spreads outward to neighboring tiles (diffusion)
 *   and slowly fades away (decay).
 *   The Tiger AI reads this map so it naturally avoids noisy zones and
 *   retreats toward quiet parks and shadows.
 */

import { CONFIG } from './config.js';

export class InfluenceMap {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.grid = new Float32Array(cols * rows);
    this.next = new Float32Array(cols * rows);
    this.accumulator = 0;
  }

  /** Resets all threat values to zero (e.g. on new match). */
  clear() {
    this.grid.fill(0);
    this.next.fill(0);
  }

  idx(x, y) {
    return y * this.cols + x;
  }

  /** Safely reads threat value at grid tile (x, y). */
  get(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.cols || iy >= this.rows) return 0;
    return this.grid[iy * this.cols + ix];
  }

  /**
   * Injects noise/threat into the influence map around (cx, cy).
   * Uses a smooth circular falloff so sounds radiate outward realistically.
   */
  inject(cx, cy, amount, radius = 4) {
    if (amount <= 0) return;
    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(this.cols - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(this.rows - 1, Math.ceil(cy + radius));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dist = Math.hypot(x - cx, y - cy);
        if (dist <= radius) {
          const falloff = 1 - dist / (radius + 0.5);
          const i = y * this.cols + x;
          this.grid[i] = Math.min(
            CONFIG.INFLUENCE.MAX_VALUE,
            this.grid[i] + amount * falloff * falloff
          );
        }
      }
    }
  }

  /**
   * Updates diffusion & decay at a fixed rate (CONFIG.INFLUENCE.STEP_HZ)
   * so the behavior is identical regardless of monitor refresh rate.
   */
  update(dt, map) {
    const stepTime = 1 / CONFIG.INFLUENCE.STEP_HZ;
    this.accumulator += dt;
    while (this.accumulator >= stepTime) {
      this.step(stepTime, map);
      this.accumulator -= stepTime;
    }
  }

  step(stepDt, map) {
    const diff = CONFIG.INFLUENCE.DIFFUSION_RATE;
    const decayFactor = Math.exp(-CONFIG.INFLUENCE.DECAY_RATE * stepDt);

    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const i = y * this.cols + x;
        const tile = map.grid[y][x];

        // Buildings dampen sound slightly faster
        const localDecay = tile === CONFIG.TILE.BUILDING ? decayFactor * 0.72 : decayFactor;

        let sum = 0;
        let count = 0;
        if (x > 0) { sum += this.grid[i - 1]; count++; }
        if (x < this.cols - 1) { sum += this.grid[i + 1]; count++; }
        if (y > 0) { sum += this.grid[i - this.cols]; count++; }
        if (y < this.rows - 1) { sum += this.grid[i + this.cols]; count++; }

        const avgNeighbor = count > 0 ? sum / count : 0;
        const blended = this.grid[i] * (1 - diff) + avgNeighbor * diff;
        const decayed = blended * localDecay;

        this.next[i] = decayed < 0.01 ? 0 : Math.min(CONFIG.INFLUENCE.MAX_VALUE, decayed);
      }
    }

    // Swap buffers
    const temp = this.grid;
    this.grid = this.next;
    this.next = temp;
  }

  /**
   * Evaluates tiles in a local neighborhood around (tx, ty) and picks
   * the best tile with LOW threat, HIGH park cover, and FAR from noiseSource.
   */
  findSafestTile(tx, ty, map, barricades, noiseSource = null, searchRadius = 6) {
    const cx = Math.round(tx);
    const cy = Math.round(ty);
    let bestTile = { x: cx, y: cy };
    let bestScore = -Infinity;

    const minX = Math.max(1, cx - searchRadius);
    const maxX = Math.min(this.cols - 2, cx + searchRadius);
    const minY = Math.max(1, cy - searchRadius);
    const maxY = Math.min(this.rows - 2, cy + searchRadius);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const tile = map.grid[y][x];
        if (tile === CONFIG.TILE.BUILDING || tile === CONFIG.TILE.WATER) continue;
        if (tile === CONFIG.TILE.BOUNDARY_GATE) continue; // Don't casually wander out of city unless panicking
        if (barricades && barricades.has(`${x},${y}`)) continue;

        const threat = this.get(x, y);
        const coverBonus = tile === CONFIG.TILE.PARK ? 2.6 : 0;
        const awayBonus = noiseSource
          ? Math.min(5.0, Math.hypot(x - noiseSource.x, y - noiseSource.y) * 0.45)
          : 0;
        const moveBonus = Math.hypot(x - cx, y - cy) * 0.15;

        const score = coverBonus + awayBonus + moveBonus - threat * 2.4;
        if (score > bestScore) {
          bestScore = score;
          bestTile = { x, y };
        }
      }
    }

    return bestTile;
  }

  /**
   * Draws the real-time Influence Heatmap overlay (toggled with key H).
   */
  drawOverlay(ctx, tileSize, offsetX, offsetY, showNumbers = false) {
    ctx.save();
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const val = this.grid[y * this.cols + x];
        if (val <= 0.06) continue;

        const norm = Math.min(1, val / 6.0);
        // Color ramp: cool cyan -> amber -> danger red
        let r, g, b;
        if (norm < 0.45) {
          const t = norm / 0.45;
          r = Math.round(0 + 255 * t);
          g = Math.round(229 - 45 * t);
          b = Math.round(255 * (1 - t));
        } else {
          const t = (norm - 0.45) / 0.55;
          r = 255;
          g = Math.round(184 * (1 - t) + 40 * t);
          b = Math.round(40 * t);
        }

        const px = offsetX + x * tileSize;
        const py = offsetY + y * tileSize;
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(0.14 + norm * 0.46).toFixed(3)})`;
        ctx.fillRect(px + 1, py + 1, tileSize - 2, tileSize - 2);

        if (showNumbers && val >= 0.4 && tileSize >= 20) {
          ctx.fillStyle = 'rgba(255,255,255,0.75)';
          ctx.font = `${Math.max(8, Math.floor(tileSize * 0.28))}px monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(val.toFixed(1), px + tileSize / 2, py + tileSize / 2);
        }
      }
    }
    ctx.restore();
  }
}
