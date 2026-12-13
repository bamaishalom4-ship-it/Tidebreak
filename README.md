# Tidebreak (Phase 1 + Phase 2)

**Tidebreak** is an original, mobile-first 3D arcade jet-ski racing game for the browser, built with **Vite**, **Three.js**, and plain **JavaScript ES modules** (no TypeScript).

## Features

### Phase 1 — Core Ocean, Ride & Mobile Controls
- **Animated Ocean & Scenery (`src/water.js`, `src/scene.js`)**: Custom GLSL ocean shader (4-wave sine-sum vertex displacement, per-fragment analytical wave normals, teal-to-deep-blue Fresnel blend, wake foam), shared pure-JS `getWaveHeight`/`getWaveNormal`, bright daytime sky, soft horizon fog, low-poly tropical islands, and wave-bobbing buoys. Renderer DPR capped at `1.5`.
- **Low-Poly Jet-Ski, Arcade Physics & Chase Camera (`src/jetski.js`, `src/camera.js`)**: Procedural low-poly jet-ski + rider, constant forward thrust, smoothed steering, drift/slide physics, 2.0s BOOST + 5.0s cooldown, 5-point wave heaving/pitching/banking, speed-based FOV chase camera, and zero-allocation wake spray capped strictly at `150` particles.
- **Mobile-First Landscape Controls & HUD (`src/input.js`, `src/hud.js`, `index.html`, `src/style.css`)**: Multi-touch Pointer Events (`pointerId`-isolated left-thumb drag steering + optional `DeviceOrientation` tilt toggle with iOS permission flow, right-thumb **BOOST** & **TRICK** buttons), desktop keyboard fallback (Arrows/WASD, Shift, Space), portrait **"Rotate your phone"** lock, and scroll/zoom/context-menu prevention.

### Phase 2 — Racing Circuit, AI Rivals, Ramps, Tricks & Garage
- **3-Lap Race Circuit & Checkpoints (`src/track.js`)**: Closed-loop **Coral Bay Circuit** with 10 floating twin-buoy checkpoint gates, checkered Start/Finish arch, glowing cyan directional beacon over the active gate, anti-tunneling gate crossing detection, lap timing, and continuous race progress ranking.
- **3 AI Rivals (`src/ai.js`)**: Distinct colored opponents (**KAI**, **MARA**, **VEX**) sharing the same arcade jet-ski physics with closed-loop look-ahead steering, personal lane offsets, straight-line boost logic, gentle arcade rubber-banding, and airborne tricks.
- **Floating Ramps & Airborne Tricks (`src/ramps.js`, `src/jetski.js`)**: 4 wave-anchored floating jump ramps launching boats airborne into gravity physics; pressing **TRICK** / `Space` mid-air performs rotating tricks (**360 SPIN**, **BARREL ROLL**, **BACKFLIP**, **TIDAL WHIP**) that award points and refill boost on clean splashdown.
- **Persistent Garage & Upgrades (`src/garage.js`, `src/hud.js`)**: Earn credits from race placement + trick score, saved to `localStorage`, and spend them across 4 five-level upgrades (**Acceleration**, **Top Speed**, **Handling**, **Boost System**) that feed directly into `computeBoatStats()`.
- **Race HUD & Finish Screen**: Live position (`1ST/4`), lap (`LAP 1/3`), timer, trick score, rotating **Next Gate** compass, trick/lap callout toasts, airborne **TRICK** glow, and post-race reward summary.

## Project Structure

```text
tidebreak/
├── index.html           # Start screen, Garage modal, Race HUD, Finish screen, portrait lock
├── package.json         # Vite + Three.js dependencies and scripts
├── vite.config.js       # Vite configuration
├── src/
│   ├── config.js        # All tunable Phase 1 + Phase 2 parameters
│   ├── main.js          # Race loop, rivals, checkpoints, ramps, garage wiring & telemetry
│   ├── water.js         # Shared JS getWaveHeight/getWaveNormal + custom GLSL ocean shader
│   ├── scene.js         # Renderer (DPR <= 1.5), sky, lighting, fog, islands, buoys
│   ├── jetski.js        # Pure arcade + airborne trick physics, upgrade scaling, 3D mesh, spray (<= 150)
│   ├── camera.js        # Smooth chase camera with airborne framing & speed-based FOV
│   ├── track.js         # Closed-loop waypoints, checkpoint crossing, ranking & 3D gate meshes
│   ├── ramps.js         # Floating ramp elevation/launch math & 3D wedge ramp meshes
│   ├── ai.js            # Pure AI rival drivers with look-ahead steering & rubber-banding
│   ├── garage.js        # Pure upgrade economy, race rewards & localStorage persistence
│   ├── input.js         # Multi-touch pointer controls, DeviceOrientation tilt, keyboard fallback
│   ├── hud.js           # Start/Garage/HUD/Finish DOM controller & compass/callout updates
│   └── style.css        # Responsive landscape mobile + desktop UI & portrait lock
└── tests/
    ├── water.test.js    # Pure Node tests: wave height & analytical normals
    ├── jetski.test.js   # Pure Node tests: speed, boost, drift, waves, upgrades & airborne tricks
    ├── track.test.js    # Pure Node tests: checkpoints, laps, finish & race rankings
    ├── ramps.test.js    # Pure Node tests: ramp contact, slope & lip launch
    ├── ai.test.js       # Pure Node tests: rival grid setup, steering, boost & rubber-banding
    └── garage.test.js   # Pure Node tests: upgrade costs, purchases, rewards & physics integration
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

## How to Test

Run all pure Node unit tests (no WebGL or browser required):

```bash
npm test
```
Or directly with Node's native test runner:
```bash
node --test tests/*.test.js
```

### Verification Summary (Phase 2)

- **Pure Node Tests**: **36/36 passing** across `water`, `jetski`, `track`, `ramps`, `ai`, and `garage` test suites.
- **Production Build**: `vite build` passes with 0 errors.
- **Browser Checks** (`844×390` phone landscape & `1280×720` desktop):
  - **59.3–60.0 FPS** at `844×390` and **58.1–60.0 FPS** at `1280×720` (`water.segments = 96`, `renderer.maxPixelRatio = 1.5`, spray cap `150`).
  - Zero console errors, zero HUD or Garage clipping/overlap, persistent Garage upgrade verified (`250 CR → 100 CR`, cruise speed `84 → 89 KM/H`), ramp jump + `360 SPIN +250 · BOOST!` landing verified, checkpoint progression and 3 AI rivals verified.

## Ideas for Phase 3

- Synthesized Web Audio engine (hydrojet hum, splash landings, boost surge, checkpoint chime, trick fanfare) with mute toggle.
- Multiple selectable circuits (e.g. Sunset Atoll, Storm Cove) and time-trial ghost replays.
- Boat hull paint/livery customization in the Garage and wave-buoy collision polish.
