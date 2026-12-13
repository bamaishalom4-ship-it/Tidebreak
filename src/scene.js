import * as THREE from 'three';
import { CONFIG } from './config.js';
import { createWater, getWaveHeight, getWaveNormal } from './water.js';

function createRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createSkyDome(sceneCfg) {
  const skyGeo = new THREE.SphereGeometry(460, 18, 12);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTopColor: { value: new THREE.Color(sceneCfg.skyColor) },
      uHorizonColor: { value: new THREE.Color(sceneCfg.horizonColor) },
      uSunColor: { value: new THREE.Color(sceneCfg.sunColor) },
      uSunDir: {
        value: new THREE.Vector3(
          sceneCfg.sunPosition.x,
          sceneCfg.sunPosition.y,
          sceneCfg.sunPosition.z
        ).normalize(),
      },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uTopColor, pow(max(h, 0.0001), 0.55));
        float sunDot = max(dot(d, uSunDir), 0.0001);
        col += uSunColor * (pow(sunDot, 24.0) * 0.22 + pow(sunDot, 180.0) * 0.55);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.frustumCulled = false;
  return mesh;
}

function perturbRadialGeometry(geometry, rng, amount) {
  const pos = geometry.attributes.position;
  const phase = rng() * Math.PI * 2;
  const phase2 = rng() * Math.PI * 2;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.01) {
      const angle = Math.atan2(z, x);
      const jitter =
        1.0 +
        Math.sin(angle * 3.0 + phase) * amount +
        Math.cos(angle * 5.0 + phase2) * (amount * 0.5);
      pos.setX(i, x * jitter);
      pos.setZ(i, z * jitter);
    }
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function createPalmTree(materials, rng, scale = 1) {
  const palm = new THREE.Group();
  const leanAngle = 0.12 + rng() * 0.16;
  const leanDir = rng() * Math.PI * 2;
  const leanX = Math.cos(leanDir) * leanAngle;
  const leanZ = Math.sin(leanDir) * leanAngle;

  // 3-segment gently curved trunk
  const segHeights = [1.55, 1.5, 1.45];
  const segRadii = [
    [0.24, 0.3],
    [0.19, 0.24],
    [0.14, 0.19],
  ];
  let curX = 0;
  let curY = 0;
  let curZ = 0;

  for (let i = 0; i < segHeights.length; i++) {
    const h = segHeights[i];
    const geo = new THREE.CylinderGeometry(segRadii[i][0], segRadii[i][1], h, 6);
    const seg = new THREE.Mesh(geo, materials.trunk);
    const tiltFactor = (i + 1) * 0.9;
    const rx = leanZ * tiltFactor;
    const rz = -leanX * tiltFactor;
    seg.rotation.set(rx, 0, rz);
    seg.position.set(
      curX + leanX * tiltFactor * h * 0.45,
      curY + h * 0.48,
      curZ + leanZ * tiltFactor * h * 0.45
    );
    palm.add(seg);

    curX += leanX * tiltFactor * h * 0.88;
    curY += h * 0.94;
    curZ += leanZ * tiltFactor * h * 0.88;
  }

  // Crown of low-poly arched fronds
  const crown = new THREE.Group();
  crown.position.set(curX, curY + 0.05, curZ);

  const frondCount = 6;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2 + rng() * 0.25;
    const frondPivot = new THREE.Group();
    frondPivot.rotation.y = angle;

    const frondGeo = new THREE.ConeGeometry(0.42, 2.35, 4);
    frondGeo.scale(1.0, 1.0, 0.24);
    frondGeo.rotateX(Math.PI / 2);
    frondGeo.translate(0, 0, 1.15);

    const frond = new THREE.Mesh(frondGeo, materials.frond);
    frond.rotation.x = 0.28 + rng() * 0.18;
    frondPivot.add(frond);
    crown.add(frondPivot);
  }

  // Tiny cluster of coconuts
  const cocoGeo = new THREE.DodecahedronGeometry(0.18, 0);
  for (let c = 0; c < 2; c++) {
    const coco = new THREE.Mesh(cocoGeo, materials.coconut);
    const a = c * 2.4 + rng();
    coco.position.set(Math.cos(a) * 0.18, -0.15, Math.sin(a) * 0.18);
    crown.add(coco);
  }

  palm.add(crown);
  palm.scale.setScalar(scale);
  return palm;
}

function createIslandMesh(spec, materials) {
  const rng = createRng(spec.seed || 1);
  const group = new THREE.Group();
  group.position.set(spec.x, 0, spec.z);

  const r = spec.radius || 22;
  const h = spec.height || 15;

  // Sandy beach base extending below wave troughs so shoreline never floats
  const sandGeo = perturbRadialGeometry(
    new THREE.CylinderGeometry(r * 0.72, r * 1.12, 3.8, 10, 1),
    rng,
    0.09
  );
  const sandMesh = new THREE.Mesh(sandGeo, materials.sand);
  sandMesh.position.y = -0.35;
  group.add(sandMesh);

  // Mid-level grassy terrace
  const grassGeo = perturbRadialGeometry(
    new THREE.ConeGeometry(r * 0.7, h * 0.58, 9, 1),
    rng,
    0.1
  );
  const grassMesh = new THREE.Mesh(grassGeo, materials.grass);
  grassMesh.position.y = 1.2 + h * 0.26;
  group.add(grassMesh);

  // Main rocky/verdant peak
  const peakGeo = perturbRadialGeometry(
    new THREE.ConeGeometry(r * 0.44, h * 0.92, 7, 1),
    rng,
    0.11
  );
  const peakMesh = new THREE.Mesh(peakGeo, materials.peak);
  peakMesh.position.set(
    (rng() - 0.5) * r * 0.18,
    1.2 + h * 0.44,
    (rng() - 0.5) * r * 0.18
  );
  group.add(peakMesh);

  // Secondary shoulder hill for interesting silhouette
  const shoulderGeo = perturbRadialGeometry(
    new THREE.ConeGeometry(r * 0.34, h * 0.55, 7, 1),
    rng,
    0.08
  );
  const shoulderMesh = new THREE.Mesh(shoulderGeo, materials.grass);
  const shoulderAngle = rng() * Math.PI * 2;
  shoulderMesh.position.set(
    Math.cos(shoulderAngle) * r * 0.32,
    1.1 + h * 0.24,
    Math.sin(shoulderAngle) * r * 0.32
  );
  group.add(shoulderMesh);

  // A few low-poly coastal boulders near the waterline
  const rockCount = 3;
  for (let i = 0; i < rockCount; i++) {
    const rockRadius = 1.1 + rng() * 1.6;
    const rockGeo = new THREE.DodecahedronGeometry(rockRadius, 0);
    const rock = new THREE.Mesh(rockGeo, materials.rock);
    const a = (i / rockCount) * Math.PI * 2 + rng() * 1.2;
    const dist = r * (0.76 + rng() * 0.16);
    rock.position.set(Math.cos(a) * dist, 0.35 + rng() * 0.5, Math.sin(a) * dist);
    rock.scale.set(1.2, 0.75 + rng() * 0.4, 1.0);
    rock.rotation.set(rng() * 2, rng() * 3, rng() * 2);
    group.add(rock);
  }

  // Stylized low-poly palm trees around the sandy shoreline
  const palmCount = spec.palms ?? 3;
  for (let i = 0; i < palmCount; i++) {
    const a = (i / Math.max(1, palmCount)) * Math.PI * 2 + rng() * 0.7;
    const dist = r * (0.56 + rng() * 0.18);
    const palmScale = 0.85 + rng() * 0.45;
    const palm = createPalmTree(materials, rng, palmScale);
    palm.position.set(Math.cos(a) * dist, 1.35, Math.sin(a) * dist);
    palm.rotation.y = rng() * Math.PI * 2;
    group.add(palm);
  }

  return group;
}

function createBuoyMesh(spec, sharedGeos, sharedMats) {
  const group = new THREE.Group();
  group.position.set(spec.x, 0, spec.z);

  const colorMat = new THREE.MeshLambertMaterial({
    color: spec.color ?? 0xff4d30,
    flatShading: true,
  });

  // Wide floating collar at waterline
  const collar = new THREE.Mesh(sharedGeos.buoyCollar, sharedMats.buoyWhite);
  collar.position.y = 0.12;
  group.add(collar);

  // Colored tapered body
  const body = new THREE.Mesh(sharedGeos.buoyBody, colorMat);
  body.position.y = 0.95;
  group.add(body);

  // High-contrast white stripe band
  const stripe = new THREE.Mesh(sharedGeos.buoyStripe, sharedMats.buoyWhite);
  stripe.position.y = 1.15;
  group.add(stripe);

  // Top beacon mast & glowing tip
  const mast = new THREE.Mesh(sharedGeos.buoyMast, sharedMats.buoyDark);
  mast.position.y = 2.0;
  group.add(mast);

  const tip = new THREE.Mesh(sharedGeos.buoyTip, colorMat);
  tip.position.y = 2.48;
  group.add(tip);

  return group;
}

/**
 * Builds the complete Tidebreak 3D world: renderer, daytime sky & lighting,
 * animated ocean shader, low-poly islands, and bobbing marker buoys.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {typeof CONFIG} [config]
 */
export function createWorld(canvas, config = CONFIG) {
  const rendererCfg = config.renderer || CONFIG.renderer;
  const sceneCfg = config.scene || CONFIG.scene;
  const sceneryCfg = config.scenery || CONFIG.scenery;
  const waterCfg = config.water || CONFIG.water;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: rendererCfg.antialias ?? true,
    powerPreference: rendererCfg.powerPreference ?? 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = false;

  function applyPixelRatio() {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    renderer.setPixelRatio(Math.min(dpr, rendererCfg.maxPixelRatio ?? 1.5));
  }
  applyPixelRatio();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(sceneCfg.skyColor);
  scene.fog = new THREE.Fog(
    sceneCfg.horizonColor,
    sceneCfg.fogNear ?? 90,
    sceneCfg.fogFar ?? 340
  );

  // Subtle vertical sky gradient dome matching the fog horizon
  const skyDome = createSkyDome(sceneCfg);
  scene.add(skyDome);

  // Bright daytime lighting
  const hemiLight = new THREE.HemisphereLight(
    sceneCfg.hemiSkyColor,
    sceneCfg.hemiGroundColor,
    sceneCfg.hemiIntensity ?? 0.85
  );
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(
    sceneCfg.sunColor,
    sceneCfg.sunIntensity ?? 1.9
  );
  sunLight.position.set(
    sceneCfg.sunPosition.x,
    sceneCfg.sunPosition.y,
    sceneCfg.sunPosition.z
  );
  scene.add(sunLight);

  // Animated ocean
  const water = createWater(config);
  scene.add(water.mesh);
  let currentWaves = waterCfg.waves;

  // Scenery group (islands + floating marker buoys)
  const sceneryGroup = new THREE.Group();
  scene.add(sceneryGroup);

  const islandMaterials = {
    sand: new THREE.MeshLambertMaterial({ color: 0xf4d89b, flatShading: true }),
    grass: new THREE.MeshLambertMaterial({ color: 0x3ea84f, flatShading: true }),
    peak: new THREE.MeshLambertMaterial({ color: 0x2c7e42, flatShading: true }),
    rock: new THREE.MeshLambertMaterial({ color: 0x7b8790, flatShading: true }),
    trunk: new THREE.MeshLambertMaterial({ color: 0x8e613c, flatShading: true }),
    frond: new THREE.MeshLambertMaterial({
      color: 0x32a852,
      flatShading: true,
      side: THREE.DoubleSide,
    }),
    coconut: new THREE.MeshLambertMaterial({ color: 0x5c3a21, flatShading: true }),
  };

  const islands = [];
  for (const spec of sceneryCfg.islands || []) {
    const islandMesh = createIslandMesh(spec, islandMaterials);
    sceneryGroup.add(islandMesh);
    islands.push({ spec, mesh: islandMesh });
  }

  const buoyGeos = {
    buoyCollar: new THREE.CylinderGeometry(0.95, 1.08, 0.55, 8),
    buoyBody: new THREE.CylinderGeometry(0.45, 0.82, 1.45, 8),
    buoyStripe: new THREE.CylinderGeometry(0.6, 0.68, 0.28, 8),
    buoyMast: new THREE.CylinderGeometry(0.08, 0.1, 0.95, 6),
    buoyTip: new THREE.SphereGeometry(0.22, 6, 5),
  };

  const buoyMats = {
    buoyWhite: new THREE.MeshLambertMaterial({ color: 0xf8fbff, flatShading: true }),
    buoyDark: new THREE.MeshLambertMaterial({ color: 0x2a3642, flatShading: true }),
  };

  const buoys = [];
  const buoySpecs = sceneryCfg.buoys || [];
  for (let i = 0; i < buoySpecs.length; i++) {
    const spec = buoySpecs[i];
    const buoyMesh = createBuoyMesh(spec, buoyGeos, buoyMats);
    sceneryGroup.add(buoyMesh);
    buoys.push({
      spec,
      mesh: buoyMesh,
      x: spec.x,
      z: spec.z,
      phaseOffset: i * 0.9,
    });
  }

  const scenery = {
    group: sceneryGroup,
    islands,
    buoys,
  };

  function applyTheme(sceneTheme, waterTheme) {
    if (sceneTheme) {
      if (sceneTheme.skyColor !== undefined) {
        if (scene.background && typeof scene.background.set === 'function') {
          scene.background.set(sceneTheme.skyColor);
        } else {
          scene.background = new THREE.Color(sceneTheme.skyColor);
        }
        skyDome.material.uniforms.uTopColor.value.set(sceneTheme.skyColor);
      }
      if (sceneTheme.horizonColor !== undefined) {
        if (scene.fog) {
          scene.fog.color.set(sceneTheme.horizonColor);
        }
        skyDome.material.uniforms.uHorizonColor.value.set(sceneTheme.horizonColor);
      }
      if (scene.fog) {
        if (sceneTheme.fogNear !== undefined) {
          scene.fog.near = sceneTheme.fogNear;
        }
        if (sceneTheme.fogFar !== undefined) {
          scene.fog.far = sceneTheme.fogFar;
        }
      }
      if (sceneTheme.sunColor !== undefined) {
        sunLight.color.set(sceneTheme.sunColor);
        skyDome.material.uniforms.uSunColor.value.set(sceneTheme.sunColor);
      }
      if (sceneTheme.sunIntensity !== undefined) {
        sunLight.intensity = sceneTheme.sunIntensity;
      }
      if (sceneTheme.sunPosition) {
        sunLight.position.set(
          sceneTheme.sunPosition.x,
          sceneTheme.sunPosition.y,
          sceneTheme.sunPosition.z
        );
        skyDome.material.uniforms.uSunDir.value
          .set(
            sceneTheme.sunPosition.x,
            sceneTheme.sunPosition.y,
            sceneTheme.sunPosition.z
          )
          .normalize();
      }
      if (sceneTheme.hemiSkyColor !== undefined) {
        hemiLight.color.set(sceneTheme.hemiSkyColor);
      }
      if (sceneTheme.hemiGroundColor !== undefined) {
        hemiLight.groundColor.set(sceneTheme.hemiGroundColor);
      }
      if (sceneTheme.hemiIntensity !== undefined) {
        hemiLight.intensity = sceneTheme.hemiIntensity;
      }
    }

    if (water && typeof water.applyTheme === 'function') {
      water.applyTheme(waterTheme, sceneTheme);
    }

    currentWaves = waterTheme?.waves || currentWaves;
  }

  function resize(width, height) {
    applyPixelRatio();
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);
  }

  function update(time, dt, jetSkiState) {
    water.update(time, jetSkiState);

    if (jetSkiState) {
      skyDome.position.x = jetSkiState.x || 0;
      skyDome.position.z = jetSkiState.z || 0;
    }

    const waves = currentWaves;
    for (let i = 0; i < buoys.length; i++) {
      const b = buoys[i];
      const waveY = getWaveHeight(b.x, b.z, time, waves);
      const normal = getWaveNormal(b.x, b.z, time, waves);

      b.mesh.position.y = waveY - 0.08;
      b.mesh.rotation.x = normal.z * 0.78;
      b.mesh.rotation.z = -normal.x * 0.78;
      b.mesh.rotation.y = Math.sin(time * 0.7 + b.phaseOffset) * 0.18;
    }
  }

  function render(camera) {
    renderer.render(scene, camera);
  }

  return {
    renderer,
    scene,
    water,
    scenery,
    resize,
    update,
    render,
    applyTheme,
  };
}
