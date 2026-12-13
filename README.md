# Tidebreak (Phase 1 + Phase 2 + Phase 3)

**Tidebreak** is an original, mobile-first 3D arcade jet-ski racing game for the browser, built with **Vite**, **Three.js**, and plain **JavaScript ES modules** (no TypeScript).

## Features

### Phase 1 — Core Ocean, Ride & Mobile Controls
- **Animated Ocean & Scenery (`src/water.js`, `src/scene.js`)**: Custom GLSL ocean shader (4-wave sine-sum vertex displacement, per-fragment analytical wave normals, Fresnel color blend, wake foam), shared pure-JS `getWaveHeight`/`getWaveNormal`, sky dome, horizon fog, low-poly tropical islands, and wave-bobbing buoys. Renderer DPR capped at `1.5`.
- **Low-Poly Jet-Ski, Arcade Physics & Chase Camera (`src/jetski.js`, `src/camera.js`)**: Procedural low-poly jet-ski + rider, constant forward thrust, smoothed steering, drift/slide physics, 2.0s BOOST + 5.0s cooldown, 5-point wave heaving/pitching/banking, speed-based FOV chase camera, and zero-allocation wake spray capped strictly at `150` particles.
- **Mobile-First Landscape Controls & HUD (`src/input.js`, `src/hud.js`, `index.html`, `src/style.css`)**: Multi-touch Pointer Events (`pointerId`-isolated left-thumb drag steering + optional `DeviceOrientation` tilt toggle with iOS permission flow, right-thumb **BOOST** & **TRICK** buttons), desktop keyboard fallback (Arrows/WASD, Shift, Space), portrait **"Rotate your phone"** lock, and scroll/zoom/context-menu prevention.

### Phase 2 — Racing Circuit, AI Rivals, Ramps, Tricks & Garage
- **3-Lap Race Circuit & Checkpoints (`src/track.js`)**: Closed-loop 10-gate circuits with checkered Start/Finish arch, pulsing cyan directional overhead beacon on the active gate, anti-tunneling checkpoint crossing detection, lap timing, and continuous progress ranking.
- **3 AI Rivals (`src/ai.js`)**: **KAI**, **MARA**, and **VEX** sharing the same arcade jet-ski physics with closed-loop look-ahead steering, personal lane offsets, straight-line boosting, gentle arcade rubber-banding, and airborne tricks.
- **Floating Ramps & Airborne Tricks (`src/ramps.js`, `src/jetski.js`)**: 4 wave-anchored floating jump ramps per circuit launching boats into airborne gravity physics; pressing **TRICK** / `Space` mid-air performs rotating tricks (**360 SPIN**, **BARREL ROLL**, **BACKFLIP**, **TIDAL WHIP**) that award points and refill boost on clean splashdown.
- **Persistent Garage & Upgrades (`src/garage.js`, `src/hud.js`)**: Earn credits from race placement + trick score (saved in `localStorage`) and upgrade 4 five-level stats (**Acceleration**, **Top Speed**, **Handling**, **Boost System**) feeding directly into `computeBoatStats()`.

### Phase 3 — Web Audio Engine, Multi-Circuit Themes, Hull Liveries & Collisions
- **Synthesized Web Audio Engine (`src/audio.js`)**: Pure Web Audio API (zero external audio files, safe headless fallback) featuring continuous speed/boost/airborne-modulated hydrojet engine hum, carving-reactive wake spray noise, and synthesized SFX for boost surge, ramp launches, trick starts/landings, water splashdowns, checkpoint/lap/victory chimes, collisions, and Garage clicks/upgrades — paired with a persistent **SFX ON / MUTED** toggle (`#mute-btn`).
- **3 Selectable Themed Circuits (`src/config.js`, `src/scene.js`, `src/water.js`)**: Switch live on the Start screen with real-time sky dome, sun, fog, ocean shader, wave energy, gate layout, and ramp swaps + per-circuit best times and credit multipliers:
  - **Coral Bay** (`EASY`, `1.0×` credits) — bright tropical turquoise bay
  - **Sunset Atoll** (`MEDIUM`, `1.15×` credits) — warm golden-hour skies & wider sweepers
  - **Storm Cove** (`PRO`, `1.3×` credits) — moody slate-blue storm skies, heavy chop & tight slalom
- **Hull Paint / Livery Customization (`src/garage.js`, `src/jetski.js`)**: 5 dual-tone hull liveries (**Solar Flare**, **Glacier Pulse**, **Viper Volt**, **Crimson Tide**, **Midnight Gold**) unlockable with credits in the Garage with instant live 3D recoloring (`applyJetSkiPalette`) and `localStorage` persistence.
- **Island & Boat Collision Polish (`src/collision.js`)**: Smooth elastic island shoreline deflection and pairwise boat-to-boat bumper separation (skipping mid-air jumps).

## Project Structure

```text
tidebreak/
├── index.html           # Start screen (track selector), Garage (liveries + upgrades), HUD, Finish, portrait lock
├── package.json         # Vite + Three.js dependencies and scripts
├── vite.config.js       # Vite configuration
├── src/
│   ├── config.js        # All tunable parameters, 3 circuits, 5 liveries, collisions & audio defaults
│   ├── main.js          # Multi-circuit race loop, audio cues, collisions, rivals, ramps, garage & telemetry
│   ├── water.js         # Shared JS getWaveHeight/getWaveNormal + custom GLSL shader + live theme switching
│   ├── scene.js         # Renderer (DPR <= 1.5), sky dome, lighting, fog, islands, buoys & live themes
│   ├── jetski.js        # Pure arcade + airborne trick physics, upgrade scaling, 3D mesh, live recoloring, spray (<= 150)
│   ├── camera.js        # Smooth chase camera with airborne framing & speed-based FOV
│   ├── track.js         # Closed-loop waypoints, checkpoint crossing, ranking & 3D gate meshes
│   ├── ramps.js         # Floating ramp elevation/launch math & 3D wedge ramp meshes
│   ├── ai.js            # Pure AI rival drivers with look-ahead steering & rubber-banding
│   ├── collision.js     # Pure island shoreline deflection & boat-to-boat bumper separation
│   ├── audio.js         # Pure Web Audio synthesizer (hydrojet, wake, 9 SFX) + safe headless fallback
│   ├── garage.js        # Pure upgrade/livery economy, track records, mute state & localStorage persistence
│   ├── input.js         # Multi-touch pointer controls, DeviceOrientation tilt, keyboard fallback
│   ├── hud.js           # Start/Track/Garage/Livery/HUD/Mute/Finish DOM controller
│   └── style.css        # Responsive landscape mobile + desktop UI & portrait lock
└── tests/
    ├── water.test.js    # Pure Node tests: wave height & analytical normals
    ├── jetski.test.js   # Pure Node tests: speed, boost, drift, waves, upgrades & airborne tricks
    ├── track.test.js    # Pure Node tests: checkpoints, laps, finish, rankings & all 3 circuits' island clearance
    ├── ramps.test.js    # Pure Node tests: ramp contact, slope & lip launch
    ├── ai.test.js       # Pure Node tests: rival grid setup, steering, boost & rubber-banding
    ├── garage.test.js   # Pure Node tests: upgrades, liveries, track/mute persistence & rewards
    ├── collision.test.js# Pure Node tests: island repulsion & boat-to-boat collisions
    └── audio.test.js    # Pure Node tests: headless audio safety & mocked AudioContext lifecycle
```

## How to Run

1. **Install dependencies:**
   ```bash
   npm install
   ```
   *(On Windows PowerShell if script execution policy blocks `npm.ps1`, use `npm.cmd install`.)*

2. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open the local URL printed by Vite (default `http://127.0.0.1:5173/`).

3. **Build for production (local verification):**
   ```bash
   npm run build
   npm run preview
   ```

## Controls

| Action | Mobile (Landscape) | Desktop |
| --- | --- | --- |
| **Steer** | Drag left-thumb steering zone (or toggle **TILT**) | `←` / `→` or `A` / `D` |
| **Boost** | Tap right-thumb **BOOST** button | `Shift` |
| **Trick** *(airborne off ramps)* | Tap glowing right-thumb **TRICK** button | `Space` |
| **Audio** | Tap **SFX ON / MUTED** button | Click **SFX ON / MUTED** |

## How to Test

Run all pure Node unit tests (no WebGL or browser required):

```bash
npm test
```
Or directly with Node's native test runner:
```bash
node --test tests/*.test.js
```

### Verification Summary (Phase 3)

- **Pure Node Tests**: **46/46 passing** across all 8 test suites (`water`, `jetski`, `track`, `ramps`, `ai`, `garage`, `collision`, `audio`).
- **Production Build**: `vite build` passes with 0 errors.
- **Browser Checks** (`844×390` phone landscape & `1280×720` desktop):
  - **60.0 FPS** (`rolling: 60.0 FPS`) at both `844×390` (Sunset Atoll) and `1280×720` (Storm Cove) with `DPR: 1.5`, `particles: 150`, and `water.segments: 96`.
  - Zero console errors, zero Start/Garage/HUD clipping or overlaps, live golden-hour & storm theme swaps verified, Glacier Pulse hull livery unlock + live 3D recolor + persistence verified, and `#mute-btn` toggle verified.
