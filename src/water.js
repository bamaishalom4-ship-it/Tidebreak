import * as THREE from 'three';
import { CONFIG } from './config.js';

/**
 * Pure wave height function shared identically between JS physics/buoys
 * and the ocean vertex shader. Zero DOM/WebGL dependencies.
 *
 * @param {number} x
 * @param {number} z
 * @param {number} time
 * @param {Array} [waves]
 * @returns {number}
 */
export function getWaveHeight(x, z, time, waves = CONFIG.water.waves) {
  if (!waves || waves.length === 0) {
    return 0;
  }
  let height = 0;
  for (let i = 0; i < waves.length; i++) {
    const w = waves[i];
    height +=
      w.amplitude *
      Math.sin(w.dirX * x * w.freq + w.dirZ * z * w.freq + time * w.speed + w.phase);
  }
  return height;
}

/**
 * Analytical unit surface normal derived from partial derivatives dh/dx and dh/dz.
 * Zero DOM/WebGL dependencies.
 *
 * @param {number} x
 * @param {number} z
 * @param {number} time
 * @param {Array} [waves]
 * @returns {{ x: number, y: number, z: number }}
 */
export function getWaveNormal(x, z, time, waves = CONFIG.water.waves) {
  if (!waves || waves.length === 0) {
    return { x: 0, y: 1, z: 0 };
  }
  let dhdx = 0;
  let dhdz = 0;
  for (let i = 0; i < waves.length; i++) {
    const w = waves[i];
    const theta =
      w.dirX * x * w.freq + w.dirZ * z * w.freq + time * w.speed + w.phase;
    const d = w.amplitude * Math.cos(theta) * w.freq;
    dhdx += d * w.dirX;
    dhdz += d * w.dirZ;
  }
  const nx = -dhdx;
  const ny = 1.0;
  const nz = -dhdz;
  const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
  return {
    x: nx * invLen,
    y: ny * invLen,
    z: nz * invLen,
  };
}

const WATER_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec4 uWaveA[4]; // (dirX, dirZ, amplitude, freq)
  uniform vec4 uWaveB[4]; // (speed, phase, 0, 0)

  varying vec3 vWorldPos;
  varying float vWaveHeight;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);

    float h = 0.0;
    for (int i = 0; i < 4; i++) {
      vec4 wa = uWaveA[i];
      vec4 wb = uWaveB[i];
      float theta = wa.x * worldPos.x * wa.w + wa.y * worldPos.z * wa.w + uTime * wb.x + wb.y;
      h += wa.z * sin(theta);
    }

    worldPos.y += h;

    vWorldPos = worldPos.xyz;
    vWaveHeight = h;

    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec4 uWaveA[4]; // (dirX, dirZ, amplitude, freq)
  uniform vec4 uWaveB[4]; // (speed, phase, 0, 0)
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uFoamColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform vec3 uHorizonColor;
  uniform float uFresnelPower;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uHalfSize;
  uniform vec3 uJetSkiPos;
  uniform float uJetSkiHeading;
  uniform float uJetSkiSpeed;
  uniform float uWakeFoamRadius;
  uniform float uWakeTrailLength;

  varying vec3 vWorldPos;
  varying float vWaveHeight;

  void main() {
    // Per-pixel analytical wave normal matching the exact 4-wave sum (eliminates vertex-grid specular artifacts)
    float dhdx = 0.0;
    float dhdz = 0.0;
    for (int i = 0; i < 4; i++) {
      vec4 wa = uWaveA[i];
      vec4 wb = uWaveB[i];
      float theta = wa.x * vWorldPos.x * wa.w + wa.y * vWorldPos.z * wa.w + uTime * wb.x + wb.y;
      float d = wa.z * cos(theta) * wa.w;
      dhdx += d * wa.x;
      dhdz += d * wa.y;
    }
    vec3 N = normalize(vec3(-dhdx, 1.0, -dhdz));
    vec3 toCam = cameraPosition - vWorldPos;
    float camDist = length(toCam);
    vec3 V = toCam / max(camDist, 0.0001);

    // Fresnel blend between bright shallow turquoise and deep ocean blue
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(max(1.0 - ndotv, 0.0001), uFresnelPower);

    float crestFactor = clamp((vWaveHeight + 0.55) / 1.15, 0.0, 1.0);
    float shallowMix = clamp((1.0 - fresnel) * 0.58 + crestFactor * 0.42, 0.0, 1.0);
    vec3 waterColor = mix(uDeepColor, uShallowColor, shallowMix);

    // Subtle sunlit directional shading and sky reflection at grazing angles
    float ndotl = max(dot(N, uSunDir), 0.0);
    waterColor *= (0.76 + 0.34 * ndotl);
    waterColor = mix(waterColor, uHorizonColor, fresnel * 0.38);

    // Crisp sun specular highlight
    vec3 H = normalize(uSunDir + V);
    float ndoth = max(dot(N, H), 0.0001);
    float specSharp = pow(ndoth, 96.0) * 0.85;
    float specBroad = pow(ndoth, 16.0) * 0.14;
    vec3 color = waterColor + uSunColor * (specSharp + specBroad);

    // Lightweight animated wave crest foam
    float crest = smoothstep(0.36, 0.78, vWaveHeight);
    float shimmer = 0.5 + 0.5 * sin(vWorldPos.x * 1.1 + uTime * 2.1) * cos(vWorldPos.z * 1.2 - uTime * 1.7);
    float crestFoam = crest * smoothstep(0.28, 0.76, shimmer) * 0.52;

    // Jet-ski wake ring + V-shaped trailing foam (forward at heading=0 is -Z)
    vec2 fwd = vec2(-sin(uJetSkiHeading), -cos(uJetSkiHeading));
    vec2 right = vec2(cos(uJetSkiHeading), -sin(uJetSkiHeading));
    vec2 rel = vWorldPos.xz - uJetSkiPos.xz;
    float distToSki = length(rel);
    float speedFactor = clamp(uJetSkiSpeed / 26.0, 0.0, 1.4);

    // Immediate hull foam ring (gentle at idle, stronger when planing)
    float ringRadius = max(1.0, uWakeFoamRadius * 0.48);
    float hullRing = (1.0 - smoothstep(0.55, ringRadius, distToSki)) * (0.28 + 0.52 * speedFactor);

    // Trailing V-wake & center jet wash behind the hull
    float behind = -dot(rel, fwd);
    float side = abs(dot(rel, right));
    float trailT = clamp(behind / max(1.0, uWakeTrailLength), 0.0, 1.0);
    float inTrail = smoothstep(0.0, 1.1, behind) * (1.0 - trailT);
    float vHalfWidth = 0.65 + behind * 0.23;
    float armSpread = 0.42 + trailT * 0.85;
    float armDelta = (side - vHalfWidth) / armSpread;
    float vArm = exp(-(armDelta * armDelta));
    float centerDelta = side / (0.52 + trailT * 0.65);
    float centerWash = exp(-(centerDelta * centerDelta)) * (1.0 - trailT * 0.55);
    float ripple = 0.68 + 0.32 * sin(behind * 2.3 - uTime * 8.5 + side * 1.5);
    float wakeFoam = inTrail * (vArm * 0.72 + centerWash * 0.58) * ripple * speedFactor;

    float totalFoam = clamp(crestFoam + hullRing + wakeFoam, 0.0, 0.9);
    color = mix(color, uFoamColor, totalFoam);

    // Horizon fog + seamless edge blend so distant ocean vanishes smoothly into sky
    float edgeFade = smoothstep(uHalfSize * 0.58, uHalfSize * 0.96, distToSki);
    float fogFactor = max(smoothstep(uFogNear, uFogFar, camDist), edgeFade);
    color = mix(color, uHorizonColor, fogFactor);

    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

function packWaveUniforms(waves) {
  const waveA = [];
  const waveB = [];
  for (let i = 0; i < 4; i++) {
    const w = waves && waves[i];
    if (w) {
      waveA.push(new THREE.Vector4(w.dirX, w.dirZ, w.amplitude, w.freq));
      waveB.push(new THREE.Vector4(w.speed, w.phase, 0, 0));
    } else {
      waveA.push(new THREE.Vector4(0, 0, 0, 0));
      waveB.push(new THREE.Vector4(0, 0, 0, 0));
    }
  }
  return { waveA, waveB };
}

/**
 * Creates the endless snapped ocean mesh and lightweight custom ShaderMaterial.
 *
 * @param {typeof CONFIG} [config]
 * @returns {{ mesh: THREE.Mesh, material: THREE.ShaderMaterial, update: (time: number, jetSkiState?: object) => void, applyTheme: (waterTheme?: object, sceneTheme?: object) => void }}
 */
export function createWater(config = CONFIG) {
  const waterCfg = config.water || CONFIG.water;
  const sceneCfg = config.scene || CONFIG.scene;

  const size = waterCfg.size;
  const segments = waterCfg.segments;
  const cellSize = size / Math.max(1, segments);

  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const { waveA, waveB } = packWaveUniforms(waterCfg.waves);

  const sunPos = sceneCfg.sunPosition || CONFIG.scene.sunPosition;
  const sunDir = new THREE.Vector3(sunPos.x, sunPos.y, sunPos.z).normalize();

  const material = new THREE.ShaderMaterial({
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uWaveA: { value: waveA },
      uWaveB: { value: waveB },
      uDeepColor: { value: new THREE.Color(waterCfg.deepColor) },
      uShallowColor: { value: new THREE.Color(waterCfg.shallowColor) },
      uFoamColor: { value: new THREE.Color(waterCfg.foamColor) },
      uSunColor: { value: new THREE.Color(sceneCfg.sunColor) },
      uSunDir: { value: sunDir },
      uHorizonColor: { value: new THREE.Color(sceneCfg.horizonColor) },
      uFresnelPower: { value: waterCfg.fresnelPower ?? 2.6 },
      uFogNear: { value: sceneCfg.fogNear ?? 90 },
      uFogFar: { value: sceneCfg.fogFar ?? 340 },
      uHalfSize: { value: size * 0.5 },
      uJetSkiPos: { value: new THREE.Vector3(0, 0, 0) },
      uJetSkiHeading: { value: 0 },
      uJetSkiSpeed: { value: 0 },
      uWakeFoamRadius: { value: waterCfg.wakeFoamRadius ?? 5.5 },
      uWakeTrailLength: { value: waterCfg.wakeTrailLength ?? 18.0 },
    },
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  function update(time, jetSkiState) {
    material.uniforms.uTime.value = time;

    if (jetSkiState) {
      const x = jetSkiState.x || 0;
      const y = jetSkiState.y || 0;
      const z = jetSkiState.z || 0;

      // Snap plane to exact grid cell increments so world-space vertices never swim
      mesh.position.x = Math.round(x / cellSize) * cellSize;
      mesh.position.z = Math.round(z / cellSize) * cellSize;

      material.uniforms.uJetSkiPos.value.set(x, y, z);
      material.uniforms.uJetSkiHeading.value = jetSkiState.heading || 0;
      material.uniforms.uJetSkiSpeed.value = jetSkiState.speed || 0;
    }
  }

  function applyTheme(waterTheme, sceneTheme) {
    if (waterTheme) {
      if (waterTheme.deepColor !== undefined) {
        material.uniforms.uDeepColor.value.set(waterTheme.deepColor);
      }
      if (waterTheme.shallowColor !== undefined) {
        material.uniforms.uShallowColor.value.set(waterTheme.shallowColor);
      }
      if (waterTheme.foamColor !== undefined) {
        material.uniforms.uFoamColor.value.set(waterTheme.foamColor);
      }
      if (waterTheme.fresnelPower !== undefined) {
        material.uniforms.uFresnelPower.value = waterTheme.fresnelPower;
      }
      if (waterTheme.waves) {
        const packed = packWaveUniforms(waterTheme.waves);
        material.uniforms.uWaveA.value = packed.waveA;
        material.uniforms.uWaveB.value = packed.waveB;
      }
    }

    if (sceneTheme) {
      if (sceneTheme.horizonColor !== undefined) {
        material.uniforms.uHorizonColor.value.set(sceneTheme.horizonColor);
      }
      if (sceneTheme.sunColor !== undefined) {
        material.uniforms.uSunColor.value.set(sceneTheme.sunColor);
      }
      if (sceneTheme.sunPosition) {
        material.uniforms.uSunDir.value
          .set(
            sceneTheme.sunPosition.x,
            sceneTheme.sunPosition.y,
            sceneTheme.sunPosition.z
          )
          .normalize();
      }
      if (sceneTheme.fogNear !== undefined) {
        material.uniforms.uFogNear.value = sceneTheme.fogNear;
      }
      if (sceneTheme.fogFar !== undefined) {
        material.uniforms.uFogFar.value = sceneTheme.fogFar;
      }
    }
  }

  return { mesh, material, update, applyTheme };
}
