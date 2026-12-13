# Tidebreak (Phase 1)

**Tidebreak** is an original, mobile-first 3D arcade jet-ski racing game for the browser, built with **Vite**, **Three.js**, and plain **JavaScript ES modules** (no TypeScript).

## Features (Phase 1)

- **Animated Ocean & Scenery (`src/water.js`, `src/scene.js`)**
  - Custom lightweight GLSL ocean shader with 4-component sine-sum vertex waves, per-fragment analytical wave normals, teal-to-deep-blue Fresnel shading, crest highlights, and hull wake/foam trails.
  - Shared pure-JS wave height (`getWaveHeight`) and normal (`getWaveNormal`) functions so boat physics and floating buoys ride the exact same waves as the shader.
  - Bright daytime sky, soft horizon fog, directional sun + hemisphere fill lighting, low-poly tropical islands with palms, and wave-bobbing marker buoys.
  - Renderer pixel ratio capped at `1.5` (`CONFIG.renderer.maxPixelRatio`).
- **Low-Poly Jet-Ski, Arcade Physics & Chase Camera (`src/jetski.js`, `src/camera.js`)**
  - Procedural low-poly jet-ski built from Three.js primitives (orange hull, dark seat, angled translucent windshield, steerable handlebars, thruster glow, and leaning rider silhouette).
  - Arcade water physics: constant forward thrust, turn-rate smoothing, lateral drift/slide feel, speed cap, **BOOST** (raises speed cap for 2.0s with a 5.0s cooldown meter), and 5-point wave heaving/pitching/banking.
  - Smooth chase camera with drift lateral lag, look-ahead targeting, and speed-based FOV widening.
  - Lightweight wake spray particle system capped strictly at `150` pre-allocated particles.
- **Mobile-First Landscape Controls & HUD (`src/input.js`, `src/hud.js`, `index.html`, `src/style.css`)**
  - Multi-touch Pointer Events (`pointerId`-isolated): left-thumb steering drag pad with configurable deadzone + optional **Tilt** toggle (`DeviceOrientationEvent` with iOS permission request); right-thumb large **BOOST** button and **TRICK** button (Phase 1 hook).
  - Desktop keyboard fallback: **Arrow Keys / A & D** to steer, **Shift** to boost, **Space** for trick.
  - Live speed readout (`km/h`) and boost meter (`READY` / `BOOST!` / `CHARGING`).
  - Title start screen (`Play` button), portrait-mode **"Rotate your phone"** overlay, and scroll/zoom/long-press prevention.
- **Central Configuration (`src/config.js`)**
  - All tunable physics, ocean wave, scenery, camera, spray, input, renderer, and upgrade-scaling parameters live in `src/config.js`.

## Project Structure

```text
tidebreak/
├── index.html           # Mobile-locked viewport, canvas, start screen, HUD, rotate overlay
├── package.json         # Vite + Three.js dependencies and scripts
├── vite.config.js       # Vite configuration
├── src/
│   ├── config.js        # All tunable numbers & Phase 2 garage upgrade scaling
│   ├── main.js          # Game loop, Phase 2 hooks, telemetry, and initialization
│   ├── water.js         # Shared JS getWaveHeight/getWaveNormal + custom GLSL ocean shader
│   ├── scene.js         # Renderer (DPR <= 1.5), sky, lighting, fog, islands, bobbing buoys
│   ├── jetski.js        # Pure arcade physics, upgrade stat scaling, 3D mesh, spray (<= 150)
│   ├── camera.js        # Smooth chase camera with speed-based FOV widening
│   ├── input.js         # Multi-touch pointer controls, DeviceOrientation tilt, keyboard fallback
│   ├── hud.js           # Start screen, speed readout, boost meter, control visual feedback
│   └── style.css        # Landscape responsive layout & portrait lock overlay
└── tests/
    ├── water.test.js    # Pure Node unit tests for wave height & normals (no WebGL)
    └── jetski.test.js   # Pure Node unit tests for speed, boost, steering, drift, waves & upgrades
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

3. **Build for production (local verification only):**
   ```bash
   npm run build
   npm run preview
   ```

## Controls

| Action | Mobile (Landscape) | Desktop |
| --- | --- | --- |
| **Steer** | Drag left-thumb steering zone (or toggle **TILT**) | `←` / `→` or `A` / `D` |
| **Boost** | Tap right-thumb **BOOST** button | `Shift` |
| **Trick** *(Phase 2 hook)* | Tap right-thumb **TRICK** button | `Space` |

## How to Test

Run the pure Node unit tests (no WebGL or browser required):

```bash
npm test
```
Or directly with Node's native test runner:
```bash
node --test tests/*.test.js
```

### Phase 1 Verification Summary

- **Pure Node Tests**: 14/14 passing (`tests/water.test.js` and `tests/jetski.test.js`).
- **Browser Checks** (`844×390` phone landscape & `1280×720` desktop):
  - **60.0 FPS** measured at `844×390` and `58.7–60.0 FPS` at `1280×720` (`water.segments = 96`, `renderer.maxPixelRatio = 1.5`, spray cap `150`).
  - Zero console errors, verified steering/boost/trick responsiveness, zero HUD clipping or overlap, and verified portrait-mode `"Rotate your phone"` prompt at `390×844`.

## What Phase 2 Will Add

The codebase is structured with extension points in `src/config.js`, `src/jetski.js`, and `src/main.js` for Phase 2:

1. **Race Track & Checkpoints**: Spline-based course layout with buoy checkpoint gates, lap counter, race timer, and `gameHooks.onCheckpoint` callbacks (`CONFIG.phases.track`, `gameState.track`).
2. **AI Rivals**: Autonomous opponent jet-skis sharing the same `createJetSkiState` / `stepJetSkiPhysics` pipeline and racing along the track spline (`CONFIG.phases.aiRivals`, `gameState.rivals`).
3. **Ramps & Aerial Tricks**: Wave ramps (`CONFIG.phases.ramps`, `gameHooks.getExtraSurfaceHeight`) launching the jet-ski airborne and triggering trick animations, score multipliers, and bonus boost refill via the existing **TRICK** button / `Space` key (`gameHooks.onTrick`).
4. **Garage & Upgrade System**: Unlockable upgrades across `acceleration`, `topSpeed`, `handling`, and `boost` (0–5 levels) that feed directly into `computeBoatStats(upgrades, CONFIG.jetski)` and `applyGarageUpgrades(...)`.
