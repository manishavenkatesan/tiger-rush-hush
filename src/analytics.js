/**
 * analytics.js
 * -----------------------------------------------------------------------------
 * Post-Match Mission Debrief: Telemetry Collector, Score & Grade Calculator,
 * Fear-vs-Time Chart (Chart.js), and Mini Map Path Replay Renderer.
 */

import { CONFIG } from './config.js';

export class MatchAnalytics {
  constructor() {
    this.chartInstance = null;
    this.reset();
  }

  reset() {
    this.samples = [];
    this.markers = [];
    this.sampleTimer = 0;
    this.quietTime = 0;
    this.totalTime = 0;
    this.firstSpotTime = null;
    this.predictiveBarricades = 0;
    this.totalScore = 0;
  }

  recordSample(t, fear, noise, state, isQuiet) {
    this.totalTime = Math.max(this.totalTime, t);
    if (isQuiet) this.quietTime += 1;

    this.samples.push({
      t: Math.round(t),
      fear: Math.round(fear),
      noise: Math.round(noise * 100),
      state,
    });
  }

  addMarker(t, type, label, fear) {
    this.markers.push({
      t: Math.round(t),
      type,
      label,
      fear: Math.round(fear),
    });
  }

  /**
   * Computes final debrief metrics and letter grade (S / A / B / C).
   */
  computeSummary({ won, reason, elapsedTime, barricadesUsed, incidents, batteryRemaining, bonusScore }) {
    const avgFear =
      this.samples.length > 0
        ? this.samples.reduce((s, x) => s + x.fear, 0) / this.samples.length
        : 50;

    const calmScore = Math.max(0, Math.min(100, Math.round(100 - avgFear)));
    const noiseDiscipline =
      this.samples.length > 0
        ? Math.round((this.quietTime / this.samples.length) * 100)
        : 100;

    const barricadeEfficiency = Math.round(
      ((CONFIG.BARRICADE.MAX_STOCK - barricadesUsed) / CONFIG.BARRICADE.MAX_STOCK) * 50 +
        (batteryRemaining / 100) * 50
    );

    const timeSaved = won ? Math.max(0, CONFIG.MATCH_DURATION - elapsedTime) : 0;
    const baseWin = won ? CONFIG.SCORING.WIN_BASE_SCORE + Math.round(timeSaved * CONFIG.SCORING.TIME_BONUS_PER_SEC) : 200;
    const totalScore = Math.round(
      baseWin + calmScore * 6 + noiseDiscipline * 5 + bonusScore - incidents * 200
    );

    let grade = 'C';
    if (won) {
      if (calmScore >= 68 && noiseDiscipline >= 78 && incidents === 0) grade = 'S';
      else if (calmScore >= 52 && noiseDiscipline >= 62) grade = 'A';
      else grade = 'B';
    } else {
      grade = totalScore >= 750 ? 'B' : 'C';
    }

    return {
      won,
      reason,
      elapsedTime,
      calmScore,
      responseTime: this.firstSpotTime !== null ? `${this.firstSpotTime.toFixed(1)}s` : 'Not spotted',
      noiseDiscipline,
      civiliansSafe: `${CONFIG.CIVILIANS.MAX_INCIDENTS - incidents} / ${CONFIG.CIVILIANS.MAX_INCIDENTS}`,
      resourceEfficiency: Math.max(0, Math.min(100, barricadeEfficiency)),
      predictiveBarricades: this.predictiveBarricades,
      totalScore: Math.max(0, totalScore),
      grade,
    };
  }

  /**
   * Renders the Fear-vs-Time line graph with event markers using vendored Chart.js.
   */
  renderFearChart(canvas) {
    if (!canvas) return;
    if (this.chartInstance) {
      this.chartInstance.destroy();
      this.chartInstance = null;
    }

    const labels = this.samples.map((s) => {
      const m = Math.floor(s.t / 60);
      const sec = String(s.t % 60).padStart(2, '0');
      return `${m}:${sec}`;
    });
    const fearData = this.samples.map((s) => s.fear);
    const noiseData = this.samples.map((s) => s.noise);

    // Map markers onto sample indices for scatter overlay points
    const markerPoints = this.samples.map(() => null);
    const markerColors = this.samples.map(() => 'transparent');
    const markerLabels = this.samples.map(() => '');

    for (const mk of this.markers) {
      let bestIdx = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < this.samples.length; i++) {
        const d = Math.abs(this.samples[i].t - mk.t);
        if (d < bestDiff) {
          bestDiff = d;
          bestIdx = i;
        }
      }
      if (this.samples.length > 0) {
        markerPoints[bestIdx] = mk.fear;
        markerLabels[bestIdx] = mk.label;
        markerColors[bestIdx] =
          mk.type === 'panic'
            ? '#ff3b5c'
            : mk.type === 'barricade'
            ? '#ffb703'
            : mk.type === 'calmed'
            ? '#22e58a'
            : '#00e5ff';
      }
    }

    if (typeof window.Chart !== 'undefined') {
      this.chartInstance = new window.Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: 'Tiger Fear (0-100)',
              data: fearData,
              borderColor: '#ff7b00',
              backgroundColor: 'rgba(255, 123, 0, 0.16)',
              borderWidth: 2.5,
              fill: true,
              tension: 0.3,
              pointRadius: 0,
            },
            {
              label: 'Room Noise (%)',
              data: noiseData,
              borderColor: 'rgba(0, 229, 255, 0.55)',
              borderWidth: 1.5,
              borderDash: [4, 4],
              fill: false,
              tension: 0.25,
              pointRadius: 0,
            },
            {
              label: 'Key Events',
              data: markerPoints,
              borderColor: 'transparent',
              backgroundColor: markerColors,
              pointRadius: markerPoints.map((v) => (v !== null ? 6 : 0)),
              pointHoverRadius: 8,
              showLine: false,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: {
              labels: { color: '#cbd5e1', font: { size: 11 } },
            },
            tooltip: {
              callbacks: {
                afterLabel: (ctx) => {
                  if (ctx.datasetIndex === 2 && markerLabels[ctx.dataIndex]) {
                    return `Event: ${markerLabels[ctx.dataIndex]}`;
                  }
                  return '';
                },
              },
            },
          },
          scales: {
            x: {
              ticks: { color: '#94a3b8', maxTicksLimit: 8 },
              grid: { color: 'rgba(255,255,255,0.06)' },
            },
            y: {
              min: 0,
              max: 100,
              ticks: { color: '#94a3b8' },
              grid: { color: 'rgba(255,255,255,0.06)' },
            },
          },
        },
      });
    } else {
      // Pure Canvas fallback if Chart.js is absent
      const ctx = canvas.getContext('2d');
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = '#ff7b00';
      ctx.lineWidth = 2;
      ctx.beginPath();
      fearData.forEach((f, i) => {
        const x = (i / Math.max(1, fearData.length - 1)) * w;
        const y = h - (f / 100) * (h - 20) - 10;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
  }

  /**
   * Draws a miniature replay map showing the tiger's color-coded path from start to finish.
   */
  renderMiniReplayMap(canvas, map, trailHistory) {
    if (!canvas || !map) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const tileW = w / map.cols;
    const tileH = h / map.rows;
    const T = CONFIG.TILE;

    ctx.fillStyle = '#060a14';
    ctx.fillRect(0, 0, w, h);

    for (let y = 0; y < map.rows; y++) {
      for (let x = 0; x < map.cols; x++) {
        const t = map.grid[y][x];
        if (t === T.BUILDING) ctx.fillStyle = '#141f38';
        else if (t === T.PARK) ctx.fillStyle = '#113a31';
        else if (t === T.WATER) ctx.fillStyle = '#0a2544';
        else if (t === T.ENCLOSURE) ctx.fillStyle = '#22e58a';
        else if (t === T.BOUNDARY_GATE) ctx.fillStyle = '#ff3b5c';
        else ctx.fillStyle = '#0c1324';
        ctx.fillRect(x * tileW, y * tileH, Math.ceil(tileW), Math.ceil(tileH));
      }
    }

    if (trailHistory.length > 1) {
      for (let i = 1; i < trailHistory.length; i++) {
        const a = trailHistory[i - 1];
        const b = trailHistory[i];
        const fear = b.fear || 20;
        ctx.strokeStyle =
          fear > 80 ? '#ff3b5c' : fear > 45 ? '#ffb703' : '#22e58a';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo((a.x + 0.5) * tileW, (a.y + 0.5) * tileH);
        ctx.lineTo((b.x + 0.5) * tileW, (b.y + 0.5) * tileH);
        ctx.stroke();
      }
    }

    // Start & end markers
    const first = trailHistory[0];
    const last = trailHistory[trailHistory.length - 1];
    if (first) {
      ctx.fillStyle = '#00e5ff';
      ctx.beginPath();
      ctx.arc((first.x + 0.5) * tileW, (first.y + 0.5) * tileH, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (last) {
      ctx.fillStyle = '#ff7b00';
      ctx.beginPath();
      ctx.arc((last.x + 0.5) * tileW, (last.y + 0.5) * tileH, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
