/**
 * map.js
 * -----------------------------------------------------------------------------
 * Procedural Chennai-inspired night city map generator & renderer.
 *
 * Key features:
 *   - Seeded random generator (Mulberry32) so any match seed can be replayed.
 *   - Tile types: ROAD, BUILDING (blocked), PARK (cover), WATER (blocked),
 *     ENCLOSURE (glowing zoo safe zone), BOUNDARY_GATE (city exit).
 *   - Validates connectivity with A* pathfinding so the tiger can ALWAYS
 *     reach the zoo enclosure (regenerates automatically if blocked).
 *   - Caches static city geometry on an offscreen canvas for 60 FPS speed.
 */

import { CONFIG } from './config.js';
import { findPath } from './pathfinding.js';

/** Fast deterministic seeded PRNG (Mulberry32). */
export function createRNG(seed) {
  let a = (seed >>> 0) || 1337;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class CityMap {
  constructor(seed = Math.floor(Math.random() * 900000) + 100000) {
    this.cols = CONFIG.GRID_COLS;
    this.rows = CONFIG.GRID_ROWS;
    this.seed = seed;
    this.grid = [];
    this.windowSeeds = []; // Deterministic lit windows on buildings
    this.treeOffsets = []; // Deterministic tree positions inside parks
    this.enclosureCenter = { x: this.cols - 2, y: Math.floor(this.rows / 2) };
    this.tigerSpawn = { x: 4, y: Math.floor(this.rows / 2) };
    this.vetSpawn = { x: this.cols - 4, y: Math.floor(this.rows / 2) };
    this.boundaryGates = [];
    this.roadTiles = [];
    this.parkTiles = [];

    // Offscreen cache for static background tiles
    this.staticCanvas = document.createElement('canvas');
    this.staticTileSize = 0;

    this.generateValidMap(seed);
  }

  /**
   * Generates maps until A* confirms the tiger spawn can reach the enclosure
   * and at least two boundary gates exist.
   */
  generateValidMap(initialSeed) {
    for (let attempt = 0; attempt < CONFIG.MAX_MAP_ATTEMPTS; attempt++) {
      const attemptSeed = (initialSeed + attempt * 7919) >>> 0;
      this.buildLayout(attemptSeed);

      const pathToZoo = findPath(this, this.tigerSpawn, this.enclosureCenter, {
        ignoreInfluence: true,
        allowBoundaryGate: false,
      });

      const reachableGate = this.boundaryGates.some(
        (g) =>
          findPath(this, this.tigerSpawn, g, {
            ignoreInfluence: true,
            allowBoundaryGate: true,
          }).length > 0
      );

      if (pathToZoo.length > 0 && reachableGate) {
        // Keep the initial seed label if attempt === 0, otherwise store working seed
        this.effectiveSeed = attemptSeed;
        this.staticTileSize = 0; // Force cache rebuild
        return;
      }
    }
  }

  buildLayout(seed) {
    const rng = createRNG(seed);
    const { cols, rows } = this;
    const T = CONFIG.TILE;

    // 1. Start with all BUILDINGS
    this.grid = Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => T.BUILDING)
    );
    this.windowSeeds = Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => rng())
    );
    this.treeOffsets = Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => ({
        ox: (rng() - 0.5) * 0.3,
        oy: (rng() - 0.5) * 0.3,
        r: 0.24 + rng() * 0.14,
      }))
    );

    // 2. Carve Chennai-inspired main avenues (2-tile wide arteries) + smaller lanes
    const hRoads = [
      3 + Math.floor(rng() * 2),
      Math.floor(rows * 0.38) + Math.floor(rng() * 2),
      Math.floor(rows * 0.65) + Math.floor(rng() * 2),
      rows - 4 - Math.floor(rng() * 2),
    ];
    const vRoads = [
      4 + Math.floor(rng() * 2),
      Math.floor(cols * 0.28) + Math.floor(rng() * 2),
      Math.floor(cols * 0.52) + Math.floor(rng() * 2),
      Math.floor(cols * 0.74) + Math.floor(rng() * 2),
      cols - 5,
    ];

    for (const ry of hRoads) {
      for (let x = 1; x < cols - 1; x++) {
        this.grid[ry][x] = T.ROAD;
        if (rng() < 0.75 && ry + 1 < rows - 1) this.grid[ry + 1][x] = T.ROAD;
      }
    }
    for (const rx of vRoads) {
      for (let y = 1; y < rows - 1; y++) {
        this.grid[y][rx] = T.ROAD;
        if (rng() < 0.55 && rx + 1 < cols - 1) this.grid[y][rx + 1] = T.ROAD;
      }
    }

    // Add winding side lanes across city blocks
    const extraLanes = 9;
    for (let i = 0; i < extraLanes; i++) {
      if (rng() < 0.5) {
        const y = 2 + Math.floor(rng() * (rows - 4));
        const x1 = 2 + Math.floor(rng() * (cols - 12));
        const len = 6 + Math.floor(rng() * 14);
        for (let x = x1; x < Math.min(cols - 2, x1 + len); x++) {
          this.grid[y][x] = T.ROAD;
        }
      } else {
        const x = 2 + Math.floor(rng() * (cols - 5));
        const y1 = 2 + Math.floor(rng() * (rows - 10));
        const len = 5 + Math.floor(rng() * 10);
        for (let y = y1; y < Math.min(rows - 2, y1 + len); y++) {
          this.grid[y][x] = T.ROAD;
        }
      }
    }

    // 3. Carve parks / tree cover pockets (tiger hiding spots)
    const parkCount = 6 + Math.floor(rng() * 3);
    for (let p = 0; p < parkCount; p++) {
      const px = 3 + Math.floor(rng() * (cols - 9));
      const py = 2 + Math.floor(rng() * (rows - 5));
      const pw = 2 + Math.floor(rng() * 4);
      const ph = 2 + Math.floor(rng() * 3);
      for (let y = py; y < Math.min(rows - 2, py + ph); y++) {
        for (let x = px; x < Math.min(cols - 3, px + pw); x++) {
          if (rng() < 0.85) this.grid[y][x] = T.PARK;
        }
      }
    }

    // 4. Carve a Chennai lake / river bend (WATER - blocked)
    const lakeOnTop = rng() < 0.5;
    const lx = Math.floor(cols * (0.28 + rng() * 0.34));
    const ly = lakeOnTop ? 3 + Math.floor(rng() * 4) : rows - 8 + Math.floor(rng() * 3);
    const lw = 4 + Math.floor(rng() * 3);
    const lh = 3 + Math.floor(rng() * 2);
    for (let y = ly; y < Math.min(rows - 2, ly + lh); y++) {
      for (let x = lx; x < Math.min(cols - 5, lx + lw); x++) {
        // Keep a ring of walkable road/park around the lake so it doesn't wall off the map
        const distEdge = Math.min(x - lx, lx + lw - 1 - x, y - ly, ly + lh - 1 - y);
        if (distEdge >= 0 && rng() < 0.82) {
          this.grid[y][x] = T.WATER;
        }
      }
    }
    // Ensure a road border right outside the lake
    for (let y = Math.max(1, ly - 1); y <= Math.min(rows - 2, ly + lh); y++) {
      for (let x = Math.max(1, lx - 1); x <= Math.min(cols - 3, lx + lw); x++) {
        if (this.grid[y][x] === T.BUILDING) {
          this.grid[y][x] = rng() < 0.35 ? T.PARK : T.ROAD;
        }
      }
    }

    // 5. Place ZOO ENCLOSURE at fixed right edge (safe zone)
    const eyMid = Math.floor(rows / 2);
    for (let y = eyMid - 2; y <= eyMid + 1; y++) {
      for (let x = cols - 3; x <= cols - 1; x++) {
        this.grid[y][x] = T.ENCLOSURE;
      }
    }
    // Connect enclosure cleanly to nearby vertical road
    for (let x = cols - 6; x < cols - 3; x++) {
      this.grid[eyMid - 1][x] = T.ROAD;
      this.grid[eyMid][x] = T.ROAD;
    }
    this.enclosureCenter = { x: cols - 2, y: eyMid };
    this.vetSpawn = { x: cols - 5, y: eyMid };

    // 6. Place BOUNDARY GATES (city escape exits on top, bottom, and left edges)
    this.boundaryGates = [];
    const candidateGates = [
      { x: 0, y: hRoads[0], ix: 1, iy: hRoads[0] },
      { x: 0, y: hRoads[2], ix: 1, iy: hRoads[2] },
      { x: vRoads[0], y: 0, ix: vRoads[0], iy: 1 },
      { x: vRoads[2], y: 0, ix: vRoads[2], iy: 1 },
      { x: vRoads[1], y: rows - 1, ix: vRoads[1], iy: rows - 2 },
      { x: vRoads[3], y: rows - 1, ix: vRoads[3], iy: rows - 2 },
    ];
    for (const g of candidateGates) {
      this.grid[g.y][g.x] = T.BOUNDARY_GATE;
      this.grid[g.iy][g.ix] = T.ROAD;
      this.boundaryGates.push({ x: g.x, y: g.y });
    }

    // 7. Collect walkable tile lists and pick Tiger spawn in a left-side park
    this.roadTiles = [];
    this.parkTiles = [];
    const spawnCandidates = [];

    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 3; x++) {
        const t = this.grid[y][x];
        if (t === T.ROAD) this.roadTiles.push({ x, y });
        if (t === T.PARK) this.parkTiles.push({ x, y });
        const distZoo = Math.abs(x - this.enclosureCenter.x) + Math.abs(y - this.enclosureCenter.y);
        if ((t === T.PARK || t === T.ROAD) && x <= 14 && distZoo >= CONFIG.MIN_SPAWN_DISTANCE) {
          spawnCandidates.push({ x, y, isPark: t === T.PARK });
        }
      }
    }

    const parkSpawns = spawnCandidates.filter((c) => c.isPark);
    const pool = parkSpawns.length > 0 ? parkSpawns : spawnCandidates;
    if (pool.length > 0) {
      const pick = pool[Math.floor(rng() * pool.length)];
      this.tigerSpawn = { x: pick.x, y: pick.y };
    } else {
      this.tigerSpawn = { x: 4, y: hRoads[1] };
      this.grid[this.tigerSpawn.y][this.tigerSpawn.x] = T.PARK;
    }
  }

  /** Helper: checks if tile is inside the Zoo Enclosure safe zone. */
  isEnclosure(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.cols || iy >= this.rows) return false;
    return this.grid[iy][ix] === CONFIG.TILE.ENCLOSURE;
  }

  /** Helper: checks if tile is a city boundary exit gate. */
  isBoundaryGate(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.cols || iy >= this.rows) return false;
    return this.grid[iy][ix] === CONFIG.TILE.BOUNDARY_GATE;
  }

  /** Helper: checks if a player can place a barricade on (x, y). */
  canPlaceBarricade(x, y) {
    if (x < 1 || y < 1 || x >= this.cols - 1 || y >= this.rows - 1) return false;
    const t = this.grid[y][x];
    return t === CONFIG.TILE.ROAD || t === CONFIG.TILE.PARK;
  }

  /**
   * Pre-renders static city tiles onto an offscreen canvas whenever tileSize changes.
   */
  ensureStaticCache(tileSize) {
    if (this.staticTileSize === tileSize && this.staticCanvas.width > 0) return;

    this.staticTileSize = tileSize;
    this.staticCanvas.width = this.cols * tileSize;
    this.staticCanvas.height = this.rows * tileSize;
    const ctx = this.staticCanvas.getContext('2d');
    const T = CONFIG.TILE;
    const C = CONFIG.COLORS;

    ctx.fillStyle = C.BG;
    ctx.fillRect(0, 0, this.staticCanvas.width, this.staticCanvas.height);

    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const t = this.grid[y][x];
        const px = x * tileSize;
        const py = y * tileSize;

        if (t === T.ROAD || t === T.BOUNDARY_GATE) {
          ctx.fillStyle = C.ROAD;
          ctx.fillRect(px, py, tileSize, tileSize);
          // Subtle lane dashed markings
          ctx.strokeStyle = C.ROAD_LINE;
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 0.5, py + 0.5, tileSize - 1, tileSize - 1);
        } else if (t === T.PARK) {
          ctx.fillStyle = C.PARK;
          ctx.fillRect(px, py, tileSize, tileSize);
          const tree = this.treeOffsets[y][x];
          ctx.fillStyle = C.PARK_TREE;
          ctx.beginPath();
          ctx.arc(
            px + (0.5 + tree.ox) * tileSize,
            py + (0.5 + tree.oy) * tileSize,
            tree.r * tileSize,
            0,
            Math.PI * 2
          );
          ctx.fill();
          ctx.fillStyle = 'rgba(34, 229, 138, 0.12)';
          ctx.beginPath();
          ctx.arc(
            px + (0.45 + tree.ox) * tileSize,
            py + (0.42 + tree.oy) * tileSize,
            tree.r * tileSize * 0.55,
            0,
            Math.PI * 2
          );
          ctx.fill();
        } else if (t === T.WATER) {
          ctx.fillStyle = C.WATER;
          ctx.fillRect(px, py, tileSize, tileSize);
        } else if (t === T.ENCLOSURE) {
          ctx.fillStyle = C.ENCLOSURE;
          ctx.fillRect(px, py, tileSize, tileSize);
        } else {
          // BUILDING block with 3D-style roof inset and tiny warm lit windows
          ctx.fillStyle = C.BUILDING;
          ctx.fillRect(px, py, tileSize, tileSize);
          const pad = Math.max(2, tileSize * 0.1);
          ctx.fillStyle = C.BUILDING_TOP;
          ctx.fillRect(px + pad, py + pad, tileSize - pad * 2, tileSize - pad * 2);

          const ws = this.windowSeeds[y][x];
          if (ws > 0.45) {
            ctx.fillStyle = ws > 0.78 ? 'rgba(255, 209, 102, 0.55)' : 'rgba(0, 229, 255, 0.18)';
            const wSize = Math.max(2, tileSize * 0.14);
            ctx.fillRect(px + pad * 2, py + pad * 2, wSize, wSize);
            if (ws > 0.65) {
              ctx.fillRect(px + tileSize - pad * 2 - wSize, py + pad * 2, wSize, wSize);
            }
          }
        }
      }
    }
  }

  /**
   * Renders the map, animated water shimmer, glowing zoo enclosure,
   * boundary escape gates, and player barricades.
   */
  draw(ctx, tileSize, offsetX, offsetY, timeSec, barricades) {
    this.ensureStaticCache(tileSize);
    ctx.drawImage(this.staticCanvas, offsetX, offsetY);

    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.0);
    const T = CONFIG.TILE;

    // Animated water shimmer & enclosure glow
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const t = this.grid[y][x];
        const px = offsetX + x * tileSize;
        const py = offsetY + y * tileSize;

        if (t === T.WATER) {
          const wave = Math.sin(timeSec * 2.2 + x * 0.8 + y * 0.6);
          if (wave > 0.35) {
            ctx.fillStyle = 'rgba(0, 229, 255, 0.08)';
            ctx.fillRect(px + tileSize * 0.2, py + tileSize * 0.45, tileSize * 0.6, 2);
          }
        } else if (t === T.ENCLOSURE) {
          ctx.fillStyle = `rgba(34, 229, 138, ${(0.08 + pulse * 0.1).toFixed(3)})`;
          ctx.fillRect(px, py, tileSize, tileSize);
        }
      }
    }

    // Draw Zoo Enclosure border + label
    const ex = offsetX + (this.cols - 3) * tileSize;
    const ey = offsetY + (Math.floor(this.rows / 2) - 2) * tileSize;
    const ew = 3 * tileSize;
    const eh = 4 * tileSize;
    ctx.save();
    ctx.strokeStyle = CONFIG.COLORS.ENCLOSURE_GLOW;
    ctx.lineWidth = 2.5;
    ctx.shadowColor = CONFIG.COLORS.ENCLOSURE_GLOW;
    ctx.shadowBlur = 12 + pulse * 8;
    ctx.strokeRect(ex + 1, ey + 1, ew - 2, eh - 2);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#a7f3d0';
    ctx.font = `700 ${Math.max(9, Math.floor(tileSize * 0.34))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ZOO', ex + ew / 2, ey + eh / 2 - tileSize * 0.25);
    ctx.fillText('SAFE', ex + ew / 2, ey + eh / 2 + tileSize * 0.25);
    ctx.restore();

    // Draw Boundary Exit Gates (red hazard stripes so player knows escape edges)
    ctx.save();
    for (const g of this.boundaryGates) {
      const gx = offsetX + g.x * tileSize;
      const gy = offsetY + g.y * tileSize;
      ctx.fillStyle = `rgba(255, 59, 92, ${(0.22 + pulse * 0.18).toFixed(3)})`;
      ctx.fillRect(gx + 2, gy + 2, tileSize - 4, tileSize - 4);
      ctx.strokeStyle = CONFIG.COLORS.GATE;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(gx + 2, gy + 2, tileSize - 4, tileSize - 4);
    }
    ctx.restore();

    // Draw Player Barricades (glowing amber/cyan light-lines)
    if (barricades && barricades.size > 0) {
      ctx.save();
      for (const key of barricades) {
        const [bxStr, byStr] = key.split(',');
        const bx = Number(bxStr);
        const by = Number(byStr);
        const px = offsetX + bx * tileSize;
        const py = offsetY + by * tileSize;

        ctx.fillStyle = 'rgba(255, 183, 3, 0.22)';
        ctx.fillRect(px + 2, py + 2, tileSize - 4, tileSize - 4);

        ctx.strokeStyle = CONFIG.COLORS.AMBER;
        ctx.lineWidth = 2.5;
        ctx.shadowColor = CONFIG.COLORS.AMBER;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.moveTo(px + 4, py + tileSize / 2);
        ctx.lineTo(px + tileSize - 4, py + tileSize / 2);
        ctx.moveTo(px + tileSize / 2, py + 4);
        ctx.lineTo(px + tileSize / 2, py + tileSize - 4);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
