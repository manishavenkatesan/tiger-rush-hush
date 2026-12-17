# TIGER RUSH: HUSH

> **"The tiger hears the real world."**  
> A projector-ready, offline-capable HTML5 Canvas game inspired by the December 2026 Chennai tiger rescue operation. Zero violence — only scout, guide, calm, and bring the tiger safely home.

---

## 1. How to Run (Works Offline)

Because modern browsers block ES Modules (`<script type="module">`) and webcam/microphone permissions on `file://` URLs, serve the folder with any one-line static server:

### Option A — Python (recommended)
```bash
cd tiger-rush-hush
python -m http.server 8000
```
Then open **http://localhost:8000** in Chrome or Edge.

### Option B — Node (`npx serve`)
```bash
cd tiger-rush-hush
npx serve .
```
Then open the printed `http://localhost:...` URL.

> **Offline Vendor Assets Included:**  
> All third-party libraries (`@mediapipe/tasks-vision`, WASM runtime, `hand_landmarker.task`, and `chart.umd.min.js`) are already saved inside `./vendor/`. **No internet connection is required during the demo.**

---

## 2. Controls & Fallbacks

| Action | Primary Control (Live Demo) | Fallback / Keyboard |
| :--- | :--- | :--- |
| **Steer Thermal Drone** | Move **Hand** in front of Webcam | Move **Mouse** |
| **Boost Scan** (wider view, more noise & battery) | **Pinch** Thumb + Index Finger | **SPACE** (when mic live), **B**, or **Right-Click**? *(Right-Click sends Vet)* |
| **Make / Simulate Noise** | **Speak / Clap** into Laptop Mic | Hold **SPACE** (in Mic Fallback) or **N** (anytime) |
| **Place Barricade (6 max)** | **Left-Click** on Road or Park | Key **1** selects Barricade tool |
| **Send Vet Team** | **Right-Click** anywhere walkable | Key **2** (or **V**) then **Left-Click** |
| **Clear Civilians** | **Left-Click** on a civilian dot | — |
| **Influence Heatmap Overlay** | Key **H** or HUD button | Shows real-time threat/noise diffusion |
| **Demo Debug Mode** | Key **D** | Shows FPS, exact fear, state, noise vs threshold |
| **Mute Procedural Audio** | Key **M** or HUD button | Mutes synthesized Web Audio |

> **Note on SPACE key:** When a live microphone is active, `SPACE` toggles **Boost Scan**. When microphone permission is denied/unavailable (`MIC: fallback`), holding `SPACE` simulates room noise so you can still demo and test fear spikes! (`B` always toggles Boost Scan.)

---

## 3. How Each Technology Is Used

1. **HTML5 `<canvas>` (60 FPS):** Renders the procedural 40×26 Chennai night-time city, offscreen-cached static city blocks, dynamic water shimmer, thermal radar sweep, scanlines, tiger animations, fading footprints, particles, and the real-time Influence Heatmap.
2. **Web Audio API (Input + Procedural Sound):**
   - *Input:* `MediaStreamAudioSourceNode` → `AnalyserNode` computes live RMS room loudness. A 3-second *"Stay Silent"* calibration measures baseline room noise and sets the threshold above it.
   - *Output:* Zero `.mp3`/`.wav` files. Oscillators and filters synthesize a dynamic **heartbeat** (BPM rises with tiger fear), **drone buzz**, **night crickets**, **barricade thuds**, **panic sting**, **success chime**, and **fail sting**.
3. **MediaPipe Tasks Vision (`HandLandmarker`):** Runs locally from `./vendor/mediapipe/` via WebAssembly. Tracks 21 hand landmarks from the webcam at 30+ FPS; landmark `#9` (palm center) steers the drone and thumb-index distance (`#4` to `#8`) detects a pinch for Boost Scan.
4. **A\* Pathfinding + 2D Influence Map:**
   - The **Influence Map** is a 40×26 floating-point grid where noise sources inject threat that diffuses to neighbors and decays over time.
   - **A\*** computes paths with dynamic tile weights (`PARK` = cheap cover, `ROAD` = moderate, `Influence` = high penalty, `BARRICADE` = blocked), so the tiger naturally hugs parks, avoids noisy rooms, and reroutes around barricades.
5. **Chart.js (Vendored locally):** Draws the post-match **Fear vs. Time** line graph with plotted event markers (barricades, boost scans, panic spikes, calmed moment).

---

## 4. File-by-File Explanation (For Hackathon Judges)

- `index.html` — Page layout, full-screen canvas, top/bottom HUD, tutorial screen, 3-second calibration modal, webcam preview box, and post-match debrief modal.
- `styles.css` — Dark Chennai-night theme with neon cyan/orange accents, pulsing red edge alerts on panic, responsive cards, and clean typography for projectors.
- `src/config.js` — **Single source of truth** for all tunable numbers (timers, grid size, fear rise/decay rates, A* costs, drone drain, civilian timing, colors).
- `src/map.js` — Seeded procedural Chennai city generator (`Mulberry32` PRNG) creating roads, buildings, parks, a lake, the glowing Zoo Safe Enclosure, and boundary escape gates. Validates reachability with A* before starting.
- `src/pathfinding.js` — Fast typed-array 8-directional A* pathfinder (prevents corner clipping) that combines tile terrain costs with live Influence Map threat values.
- `src/influence.js` — 2D double-buffered threat/noise diffusion & decay grid, safest-tile evaluator, and toggleable real-time heatmap renderer (`H` key).
- `src/tiger.js` — Tiger Finite State Machine (`HIDING`, `EXPLORING`, `ALERT`, `PANIC`, `CALMED`, `RETURNING`), fear calculation, A* goal selection, fading footprints, predicted path preview, and non-violent animated rendering.
- `src/drone.js` — Smooth target-following thermal scout drone, battery drain, Boost Scan mode, hand-speed tracking, and Power Cut handling.
- `src/audio.js` — Microphone RMS reader, 3-second baseline calibration, `SPACE` fallback simulator, and procedural Web Audio synthesizer.
- `src/handtracking.js` — Offline MediaPipe `HandLandmarker` loader, webcam preview landmark drawer, mirrored palm mapping, pinch detector, and automatic mouse fallback.
- `src/ui.js` — Updates all HUD meters, phase badges, event toasts, demo debug panel (`D`), and debrief stats.
- `src/analytics.js` — Records 1-second telemetry samples and event markers, computes Calm Score / Noise Discipline / S-A-B-C grade, renders the Chart.js Fear-vs-Time chart, and draws the mini tiger path replay map.
- `src/main.js` — Master 60 FPS `requestAnimationFrame` loop tying together player input, Vet Team calming, civilians, random events, adaptive difficulty, particles, screen shake, and Win/Lose conditions.

---

## 5. 2-Minute Live Demo Script

- **0:00 – 0:20 (Hook & Setup):**  
  *"In December 2026, a tiger wandered into Chennai and rescue teams spent days bringing it home safely—with zero harm. In **TIGER RUSH: HUSH**, the tiger hears THIS room."*  
  Point to the single-screen tutorial, click **START MISSION**, and tell the audience: **"Everyone stay silent for 3 seconds while we calibrate!"**
- **0:20 – 0:50 (Hand Drone + Heatmap):**  
  Raise your hand in front of the webcam to sweep the thermal drone across the dark city. Point out the **HAND CAM** dots. Press **H** to reveal the live **Influence Map** and show how the drone's buzz leaves a faint heat trail.
- **0:50 – 1:20 (Audience Noise Mechanic + AI Thinking):**  
  Ask the audience to **clap or cheer for 2 seconds**! Point at the **ROOM NOISE** bar crossing the white calibration line, the tiger's **FEAR** climbing, its state label switching from `HIDING` → `ALERT` → `PANIC`, the heartbeat speeding up, and the tiger sprinting toward a red boundary gate. Then say **"SHHH!"** and watch the room go silent as the fear drops.
- **1:20 – 1:45 (Barricades & Vet Rescue):**  
  Spot the tiger's dashed predicted path, drop a **Barricade** ahead of it (show A* rerouting live!), and **Right-Click** to drive the blue **VET** van within 3 tiles. Keep the room silent for 5 seconds as the green calming ring fills, then watch the tiger calmly walk (`RETURNING`) into the glowing **ZOO SAFE** zone!
- **1:45 – 2:00 (Debrief Analytics):**  
  Show the **Mission Debrief**: S/A/B/C grade, Noise Discipline %, and the **Fear vs. Time** Chart.js graph showing the exact spike when the audience clapped!

---

## 6. Five Judge Design Questions & Answers

1. **Who are the players and what is their role?**  
   A solo rescue commander on stage—and **the entire audience/room** acting as the noisy city environment via the live laptop microphone.
2. **Where does the tension come from?**  
   Three competing pressures: a strict 3:00 clock, dwindling drone battery & 6-barricade limit, and the real-world microphone where even an excited gasp can reset a 5-second Vet calming progress bar.
3. **How do the first 30 seconds differ from the last 30 seconds?**  
   - **0:00–0:30 (Search):** Quiet night, no civilians, tiger calm/hiding in parks—rewards careful scouting.  
   - **2:30–3:00 (Final 30s):** Tiger is tired/hungry so bolder and faster (`1.22×`), civilians wander the roads, drone battery & barricades are scarce, screen edges pulse, heartbeat tempo rises, and a large countdown ticks down.
4. **How do you win or lose?**  
   - **Win:** Calm the tiger with the Vet Team (within 3 tiles, fear < 40, room quiet for 5s) and keep the corridor silent until it walks into the Zoo Enclosure before 3:00.  
   - **Lose (3 ways):** (a) Panicked tiger escapes through a red city boundary gate, (b) 3 civilian endangerment incidents, or (c) 3:00 timer expires.
5. **What creates the skill gap?**  
   Beginners hover constantly with Boost Scan, spam barricades, and make noise—pushing fear into `PANIC` and wasting battery. Skilled players scout in short bursts, read the Influence Heatmap (`H`), place **predictive barricades** ahead of the tiger's dashed A* path (+150 bonus), clear civilians early, and time the Vet Van's approach during silence for up to a `3.0x` multiplier.
