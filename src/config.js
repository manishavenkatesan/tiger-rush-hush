/**
 * config.js
 * -----------------------------------------------------------------------------
 * Central configuration file for "TIGER RUSH: HUSH".
 * ALL tunable numbers (timings, grid size, fear rates, speeds, colors, scoring)
 * live here so you can balance the game easily or explain every rule to judges.
 */

export const CONFIG = {
  // ---------------------------------------------------------------------------
  // 1. MATCH TIMING & PHASES (in seconds)
  // ---------------------------------------------------------------------------
  MATCH_DURATION: 180,          // Hard cap: 3 minutes (180 seconds)
  CALIBRATION_SECONDS: 3,       // 3-second "stay silent" room calibration
  PHASE_SEARCH_END: 30,         // 0:00 - 0:30: Search phase (tiger hidden, calm)
  PHASE_GUIDE_END: 150,         // 0:30 - 2:30: Guide phase (civilians & events)
  // 2:30 - 3:00 (150s - 180s) is the Final 30s high-tension sprint!

  // ---------------------------------------------------------------------------
  // 2. GRID & MAP GENERATION (40 x 26 tiles)
  // ---------------------------------------------------------------------------
  GRID_COLS: 40,
  GRID_ROWS: 26,
  MIN_ENCLOSURE_TILES: 6,       // Size of the zoo safe zone on the right edge
  MIN_SPAWN_DISTANCE: 22,       // Minimum Manhattan tile distance from tiger spawn to enclosure
  MAX_MAP_ATTEMPTS: 30,         // Retries if random generator makes an unreachable map

  // Tile type IDs
  TILE: {
    ROAD: 0,
    BUILDING: 1,
    PARK: 2,
    WATER: 3,
    ENCLOSURE: 4,
    BOUNDARY_GATE: 5, // Edge road exit where panicked tiger can escape
  },

  // ---------------------------------------------------------------------------
  // 3. TIGER AI, FEAR & PATHFINDING
  // ---------------------------------------------------------------------------
  TIGER: {
    START_FEAR: 18,
    MAX_FEAR: 100,
    MIN_FEAR: 0,

    // Fear thresholds that drive the Finite State Machine (FSM)
    CALM_THRESHOLD: 30,         // < 30: HIDING / calm & slow, seeks parks
    ALERT_THRESHOLD: 60,        // 30 - 60: ALERT, moves away from noise
    ERRATIC_THRESHOLD: 85,      // 60 - 85: fast, erratic fleeing
    PANIC_THRESHOLD: 85,        // > 85: PANIC! Races toward city boundary

    // Panic duration before dropping back to ALERT (if noise stops)
    PANIC_MIN_DURATION: 5.0,
    PANIC_RECOVERY_FEAR: 56,    // Fear value after panic subsides

    // Movement speeds (tiles per second)
    SPEED_CALM: 1.45,
    SPEED_EXPLORE: 1.85,
    SPEED_ALERT: 2.75,
    SPEED_ERRATIC: 3.65,
    SPEED_PANIC: 4.9,
    SPEED_RETURNING: 2.5,
    FINAL_30S_SPEED_MULT: 1.22, // Tiger gets bolder & faster in final 30s

    // Fear rise / fall rates (per second)
    FEAR_RISE_MIC: 26.0,        // Added per second scaled by noise excess above threshold
    FEAR_RISE_DRONE_CLOSE: 9.5, // When drone hovers close (< 4.5 tiles)
    FEAR_RISE_BOOST_CLOSE: 16.0,// When boosted drone hovers close
    FEAR_RISE_FAST_HAND: 8.0,   // Fast erratic hand movement near tiger
    FEAR_RISE_CIVILIAN: 7.0,    // Civilians nearby shouting/panicking
    FEAR_SPIKE_BARRICADE_SPAM: 14.0, // Instant spike if placing barricades too fast

    FEAR_DECAY_SILENCE: 5.5,    // Base calm-down rate when room is quiet
    FEAR_DECAY_COVER_BONUS: 4.0,// Extra calm-down rate when tiger is inside a park/tree cover

    // Pathfinding A* weights
    COST_ROAD: 1.3,
    COST_PARK: 0.85,            // Tiger prefers hiding in parks/trees
    COST_ENCLOSURE: 1.0,
    COST_INFLUENCE_MULT: 4.2,   // High noise/threat tiles strongly repel the tiger
    REPATH_INTERVAL: 0.45,      // Seconds between automatic path recalculations
    FOOTPRINT_INTERVAL: 0.25,   // How often tiger leaves fading footprints
    FOOTPRINT_LIFETIME: 5.5,    // Seconds before footprints fade away
  },

  // ---------------------------------------------------------------------------
  // 4. INFLUENCE MAP (2D threat/noise diffusion grid)
  // ---------------------------------------------------------------------------
  INFLUENCE: {
    DIFFUSION_RATE: 0.38,       // How fast threat spreads to neighbor tiles each step
    DECAY_RATE: 1.65,           // How fast threat fades per second
    MAX_VALUE: 10.0,
    STEP_HZ: 15,                // Update influence diffusion 15 times per second

    // Noise injection strengths
    MIC_INJECT: 4.5,            // Threat injected near tiger / city center on loud mic noise
    DRONE_INJECT: 1.6,          // Subtle buzz threat around drone position
    DRONE_BOOST_INJECT: 3.8,    // Wider/louder buzz on boost scan
    BARRICADE_INJECT: 6.5,      // Sharp local threat spike when barricade drops
    VET_INJECT: 0.5,            // Tiny presence from vet vehicle
    CIVILIAN_INJECT: 2.2,       // Civilians create local noise threat
  },

  // ---------------------------------------------------------------------------
  // 5. PLAYER TOOLS: DRONE, BARRICADES, VET TEAM, CIVILIANS
  // ---------------------------------------------------------------------------
  DRONE: {
    NORMAL_RADIUS_TILES: 4.8,   // Thermal vision circle radius
    BOOST_RADIUS_TILES: 7.8,    // Boost scan (SPACE or pinch) radius
    MAX_BATTERY: 100,
    DRAIN_IDLE: 0.50,           // % per second while hovering normally
    DRAIN_BOOST: 4.2,           // % per second while boost scanning
    RECHARGE_WHEN_LOW_POWER_MODE: 0, // Battery is precious; manage scans!
    DRONE_NOISE_NORMAL: 0.08,   // Small constant buzz
    DRONE_NOISE_BOOST: 0.28,    // Louder buzz when boosted
    SMOOTHING: 0.24,            // Hand/mouse smoothing factor (lower = smoother)
    FAST_MOVE_THRESHOLD: 18,    // Tiles/sec hand speed counted as "fast hand movement"
    POWER_CUT_DURATION: 5.0,    // Seconds drone goes offline during power cut event
    LAST_SEEN_PING_LIFE: 7.0,   // How long last known position ping stays visible
  },

  BARRICADE: {
    MAX_STOCK: 6,
    COOLDOWN_SPAM_WINDOW: 3.5,  // Placing 2+ barricades within 3.5s scares the tiger
    NOISE_SPIKE: 0.42,          // Temporary noise bar bump on placement
  },

  VET: {
    SPEED: 2.9,                 // Tiles per second along roads/parks
    CALM_RADIUS_TILES: 3.2,     // Must be within ~3 tiles of tiger
    MAX_TIGER_FEAR_TO_CALM: 40, // Tiger fear must be < 40
    CALM_DURATION: 5.0,         // Seconds of quiet proximity to calm the tiger
    CALM_DECAY_WHEN_LOUD: 1.4,  // Progress drops if room gets noisy or tiger panics
  },

  CIVILIANS: {
    START_TIME: 40,             // Civilians start appearing at 0:40
    MAX_COUNT: 9,
    SPAWN_INTERVAL: 13.0,       // New civilian every ~13s (adapted by difficulty)
    SPEED: 1.35,
    ENDANGER_RADIUS_TILES: 2.4, // Distance to panicked tiger that triggers incident
    INCIDENT_COOLDOWN: 6.0,     // Grace period between incidents
    MAX_INCIDENTS: 3,           // 3 incidents = LOSE
    ALERT_NOISE_SPIKE: 0.22,    // Clicking civilian to "clear area" makes a small shout
    ALERT_FLEE_SPEED: 3.1,
  },

  // ---------------------------------------------------------------------------
  // 6. MICROPHONE & FALLBACK NOISE SYSTEM
  // ---------------------------------------------------------------------------
  AUDIO: {
    DEFAULT_SENSITIVITY: 1.25,  // User slider scales from 0.4 to 3.0
    MIN_THRESHOLD: 0.035,       // Minimum RMS threshold so ultra-quiet rooms still work
    CALIBRATION_MARGIN: 0.045,  // Added above measured room baseline
    RMS_SMOOTHING: 0.18,        // Exponential smoothing for stable UI bar
    SPACE_FALLBACK_LEVEL: 0.65, // Simulated loudness when holding SPACE (no-mic mode)
    NOISE_SPIKE_DECAY: 0.85,    // How quickly in-game noise spikes (barricade, dog) fade
  },

  // ---------------------------------------------------------------------------
  // 7. RANDOM EVENTS (0:30 onward)
  // ---------------------------------------------------------------------------
  EVENTS: {
    BASE_INTERVAL: 24.0,        // Average seconds between events
    MIN_INTERVAL: 14.0,
    DOG_BARK_DURATION: 3.5,     // "Stray dog barking" noise spike
    CROWD_DURATION: 12.0,       // "Crowd gathering" spawns extra noise source
    POWER_CUT_DURATION: 5.0,    // "Power cut" temporarily disables drone thermal view
  },

  // ---------------------------------------------------------------------------
  // 8. SKILL MULTIPLIER & SCORING
  // ---------------------------------------------------------------------------
  SCORING: {
    SILENT_STREAK_STEP: 5.0,    // Every 5s of quiet discipline increases skill multiplier
    MAX_MULTIPLIER: 3.0,
    PREDICTIVE_BARRICADE_BONUS: 150, // Placing barricade directly in tiger's predicted path
    QUIET_VET_BONUS: 250,
    WIN_BASE_SCORE: 1000,
    TIME_BONUS_PER_SEC: 8,
  },

  // ---------------------------------------------------------------------------
  // 9. VISUAL PALETTE (Cinematic Chennai Night + Thermal Cyan/Orange)
  // ---------------------------------------------------------------------------
  COLORS: {
    BG: '#060a14',
    ROAD: '#111a2e',
    ROAD_LINE: '#1d2b48',
    BUILDING: '#0b1120',
    BUILDING_TOP: '#16223b',
    BUILDING_WINDOW: '#ffd166',
    PARK: '#0d2622',
    PARK_TREE: '#134037',
    WATER: '#071b33',
    WATER_SHIMMER: '#103866',
    ENCLOSURE: '#0a332b',
    ENCLOSURE_GLOW: '#22e58a',
    GATE: '#ff5252',
    CYAN: '#00e5ff',
    ORANGE: '#ff7b00',
    AMBER: '#ffb703',
    RED: '#ff3b5c',
    GREEN: '#22e58a',
    VET: '#38bdf8',
    CIVILIAN: '#f8fafc',
  },
};
