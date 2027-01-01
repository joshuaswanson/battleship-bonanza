import * as THREE from 'three';

let surface = null;

export function setSurface(next) {
  surface = next;
}

export const seaWaves = (x, z, t) =>
  0.45 * Math.sin(x * 0.06 + t * 1.3) +
  0.35 * Math.sin(z * 0.08 - t * 1.1) +
  0.2 * Math.sin((x + z) * 0.13 + t * 2.0);

export function waveHeight(x, z, t) {
  if (!surface) return seaWaves(x, z, t);
  const { level, amp } = surface.sample(x, z);
  return level + amp * seaWaves(x, z, t);
}

export function isWater(x, z) {
  return !surface || surface.sample(x, z).amp > 0;
}

// Bake distance to shore and projected cliff shade once on the sea grid.
function shadeLagoon(mesh, shores, size, segments) {
  const stride = segments + 1;
  const data = new Float32Array(stride * stride * 2);
  const step = size / segments;
  for (const { x, z, rx, rz, top = 24 } of shores) {
    const radius = (rx + rz) * 0.43;
    const cast = Math.min(34, top * 0.38);
    const reach = Math.ceil((radius + cast + 26) / step);
    const cx = Math.round(x / step + segments / 2);
    const cz = Math.round((z - mesh.position.z) / step + segments / 2);
    for (let j = Math.max(0, cz - reach); j <= Math.min(segments, cz + reach); j++) {
      for (let i = Math.max(0, cx - reach); i <= Math.min(segments, cx + reach); i++) {
        const dx = i * step - size / 2 - x;
        const dz = j * step - size / 2 - z + mesh.position.z;
        const d = Math.hypot(dx, dz) - radius;
        const t = THREE.MathUtils.clamp(-0.83 * dx - 0.55 * dz, 0, cast);
        const shadow = Math.hypot(dx + 0.83 * t, dz + 0.55 * t) - radius * 0.82;
        const k = 2 * (j * stride + i);
        data[k] = Math.max(data[k], 0.78 - d / 30);
        data[k + 1] = Math.max(data[k + 1], 1 - THREE.MathUtils.smoothstep(shadow, -3, 5));
      }
    }
  }
  mesh.geometry.setAttribute('aCoast', new THREE.BufferAttribute(data, 2));
}

const NOISE = /* glsl */ `
    float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float fNoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(fHash(i), fHash(i + vec2(1.0, 0.0)), u.x), mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), u.x), u.y);
    }
`;

const LAGOON_TINT = /* glsl */ `
  vec3 lagoonColor(vec3 world, float h, vec3 normal, vec3 sun, vec2 coast) {
    vec2 p = world.xz;
    float swell = fNoise(p * 0.042 + uTime * vec2(0.06, -0.035));
    float chop = fNoise(p * vec2(0.29, 0.52) + vec2(uTime * 0.34, swell * 3.0));
    float surf = coast.x + 0.12 * (chop - 0.5) + 0.035 * sin(uTime * 2.2 + swell * 14.0);
    vec3 color = mix(vec3(0.006, 0.18, 0.47), vec3(0.012, 0.64, 0.72), smoothstep(0.12, 0.94, h * 0.56 + swell * 0.44));
    color = mix(color, vec3(0.06, 0.86, 0.65), smoothstep(0.02, 0.74, surf) * 0.84);
    color *= mix(vec3(1.0), vec3(0.27, 0.49, 0.63), coast.y);
    vec3 viewDir = normalize(cameraPosition - world);
    vec3 sparkle = normalize(normal + vec3(chop - 0.5, 0.0, swell - 0.5) * 0.8);
    color += vec3(1.0, 0.95, 0.72) * pow(max(dot(reflect(-viewDir, sparkle), sun), 0.0), 70.0);
    float glint = smoothstep(0.83, 0.91, chop + 0.18 * (h - 0.5));
    float lace = smoothstep(0.73, 0.81, surf + 0.065 * (chop - 0.5)) + 0.58 * (1.0 - smoothstep(0.008, 0.026, abs(surf - 0.59))) * chop;
    color = mix(color, vec3(0.905, 0.965, 1.0), clamp(lace + glint * 0.44, 0.0, 0.94));
    float grazing = 1.0 - clamp(normalize(cameraPosition - world).y, 0.0, 1.0);
    color = mix(color, vec3(0.49, 0.86, 1.0), pow(grazing, 8.0) * 0.32);
    return color;
  }
`;

export const LAGOON_GLSL = NOISE + LAGOON_TINT;

const VERT = /* glsl */ `
  #ifdef LAGOON
    varying vec2 vCoast;
  #endif
  uniform float uTime;
  uniform float uAmp;
  varying vec3 vWorld;
  #ifdef LAGOON
    attribute vec2 aCoast;
  #endif
  varying float vHeight;
  varying vec3 vNormalW;
  #ifdef USE_SHADE
    attribute vec3 aShade;
    varying vec3 vShade;
  #endif
  #ifdef USE_FLOW
    attribute vec2 aFlow;
    attribute float aFoam;
    varying vec2 vFlow;
    varying float vFoam;
    uniform float uFlowSpeed;
    uniform float uRapids;
  #endif
  #include <common>
  #include <fog_pars_vertex>
  void main() {
    #ifdef USE_SHADE
      vShade = aShade;
    #endif
    #ifdef USE_FLOW
      vFlow = aFlow;
      vFoam = aFoam;
    #endif
    vec4 world = modelMatrix * vec4(position, 1.0);
    #ifdef SCATTER
      float a = dot(world.xz, vec2(0.051, 0.027)) + uTime * 1.3 + 1.4 * sin(world.z * 0.013 + world.x * 0.007);
      float b = dot(world.xz, vec2(-0.033, 0.071)) - uTime * 1.1 + 1.2 * sin(world.x * 0.011 - world.z * 0.006);
      float c = dot(world.xz, vec2(0.107, 0.061)) + uTime * 2.0;
      float h = (0.45 * sin(a) + 0.35 * sin(b) + 0.2 * sin(c)) * uAmp;
      float dx = (0.023 * cos(a) - 0.012 * cos(b) + 0.021 * cos(c)) * uAmp;
      float dz = (0.012 * cos(a) + 0.025 * cos(b) + 0.012 * cos(c)) * uAmp;
    #else
      float a = world.x * 0.06 + uTime * 1.3;
      float b = world.z * 0.08 - uTime * 1.1;
      float c = (world.x + world.z) * 0.13 + uTime * 2.0;
      float h = (0.45 * sin(a) + 0.35 * sin(b) + 0.2 * sin(c)) * uAmp;
      float dx = (0.027 * cos(a) + 0.026 * cos(c)) * uAmp;
      float dz = (0.028 * cos(b) + 0.026 * cos(c)) * uAmp;
    #endif
    #ifdef USE_FLOW
      float surge = aFlow.x * 0.45 - uTime * uFlowSpeed * 9.0;
      float chop = sin(surge + aFlow.y * 2.3) * 0.6 + sin(surge * 1.7 - aFlow.y * 4.1 + 1.3) * 0.4;
      h += chop * (0.12 + aFoam * uRapids) * (1.0 - aFlow.y * aFlow.y * 0.6);
    #endif
    world.y += h;
    #ifdef LAGOON
      vCoast = aCoast;
    #endif
    vHeight = h;
    vWorld = world.xyz;
    vNormalW = normalize(vec3(-dx, 1.0, -dz));
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FRAG = /* glsl */ `
  #ifdef LAGOON
    varying vec2 vCoast;
  #endif
  uniform float uTime;
  uniform float uAmp;
  uniform vec3 uHole;
  uniform float uHoleFade;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uFoam;
  uniform vec3 uSunDir;
  varying vec3 vWorld;
  varying float vHeight;
  varying vec3 vNormalW;
  #ifdef USE_SHADE
    varying vec3 vShade;
  #endif
  #ifdef USE_FLOW
    varying vec2 vFlow;
    varying float vFoam;
    uniform float uFlowSpeed;
  #endif
  #if defined(USE_FLOW) || defined(SCATTER) || defined(LAGOON)
${NOISE}  #endif
  #ifdef LAGOON
${LAGOON_TINT}
  #endif
  #include <common>
  #include <fog_pars_fragment>
  void main() {
    float holeEdge = distance(vWorld.xz, uHole.xy) - uHole.z;
    if (uHole.z > 0.0 && holeEdge < 0.0) discard;
    float h = clamp(vHeight / max(uAmp, 0.01) * 0.5 + 0.5, 0.0, 1.0);
    vec3 color = mix(uDeep, uShallow, smoothstep(0.25, 0.85, h));

    #if !defined(SCATTER) && !defined(LAGOON)
      float light = dot(normalize(vNormalW), normalize(uSunDir));
      color *= mix(0.9, 1.06, step(0.62, light));
    #endif

    #ifdef USE_FLOW
      float along = vFlow.x - uTime * uFlowSpeed * 22.0;
      vec2 q = vec2(vFlow.y * 5.0, along * 0.11);
      float streak = fNoise(vec2(q.x * 1.6, q.y * 0.55)) * 0.65 + fNoise(vec2(q.x * 4.0 + 7.0, q.y * 1.4)) * 0.35;
      color = mix(color, uFoam, smoothstep(0.66, 0.74, streak) * 0.55);
      float froth = fNoise(vec2(vFlow.y * 9.0, along * 0.32)) * 0.6 + fNoise(vec2(vFlow.y * 21.0 + 3.0, along * 0.8)) * 0.4;
      float cells = smoothstep(0.5, 0.58, froth + vFoam * 0.28 - 0.14);
      color = mix(color, mix(uShallow, uFoam, 0.55), smoothstep(0.2, 0.7, vFoam) * 0.35);
      color = mix(color, uFoam, cells * smoothstep(0.05, 0.5, vFoam) * 0.92);
      color = mix(color, uFoam, smoothstep(0.86, 0.98, abs(vFlow.y)) * 0.35);
    #elif defined(SCATTER)
      vec2 p = mat2(0.83, -0.56, 0.56, 0.83) * vWorld.xz * 0.05;
      vec2 q = mat2(0.54, 0.84, -0.84, 0.54) * vWorld.xz * 0.13;
      float tone = fNoise(p * 0.22 + vec2(uTime * 0.02, -uTime * 0.015)) * 0.6 + fNoise(q * 0.3 - vec2(uTime * 0.03, uTime * 0.02)) * 0.4;
      color = mix(uDeep, uShallow, smoothstep(0.32, 0.68, tone));
      float caps = fNoise(p + vec2(uTime * 0.14, uTime * 0.09)) * 0.55 + fNoise(q - vec2(uTime * 0.2, -uTime * 0.11)) * 0.45;
      color = mix(color, uFoam, smoothstep(0.69, 0.74, caps) * 0.5);
    #elif defined(LAGOON)
      color = lagoonColor(vWorld, h, vNormalW, normalize(uSunDir), vCoast);
    #else
      vec2 p = vWorld.xz * 0.11;
      float warpA = sin(p.y * 1.7 + uTime * 0.9) * 1.4;
      float warpB = sin(p.x * 1.9 - uTime * 0.7) * 1.4;
      float ripple = sin(p.x * 2.6 + warpA + uTime * 0.6) * sin(p.y * 2.6 + warpB - uTime * 0.5);
      color = mix(color, uFoam, smoothstep(0.8, 0.86, ripple) * 0.45);
    #endif
    #if !defined(SCATTER) && !defined(LAGOON)
      color = mix(color, uFoam, smoothstep(0.9, 0.96, h) * 0.7);
    #endif

    #ifdef USE_SHADE
      color *= vShade;
    #endif
    float fade = uHoleFade > 0.0 ? smoothstep(0.0, uHoleFade, holeEdge) : 1.0;
    gl_FragColor = vec4(color, fade);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const SEA = { deep: 0x0f8fb8, shallow: 0x35d6e0 };

export function createWater({ size = 1800, segments = 240, geometry = null, flat = false, amp = 1, deep = SEA.deep, shallow = SEA.shallow, foam = 0xf4fbff, flowSpeed = 0.35, rapids = 0, hole = null, holeFade = 0, lagoon = false, scatter = false } = {}) {
  geometry ??= new THREE.PlaneGeometry(size, size, segments, segments);
  if (!flat) geometry.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uAmp: { value: amp },
        uDeep: { value: new THREE.Color(deep) },
        uShallow: { value: new THREE.Color(shallow) },
        uFoam: { value: new THREE.Color(foam) },
        uSunDir: { value: new THREE.Vector3(0.4, 1, 0.3) },
        uFlowSpeed: { value: flowSpeed },
        uRapids: { value: rapids },
        uHole: { value: new THREE.Vector3(...(hole ?? [0, 0, 0])) },
        uHoleFade: { value: holeFade },
      },
    ]),
    vertexShader: VERT,
    fragmentShader: FRAG,
    defines: { ...(lagoon ? { LAGOON: '' } : {}), ...(scatter ? { SCATTER: '' } : {}), ...(geometry.hasAttribute('aShade') ? { USE_SHADE: '' } : {}), ...(geometry.hasAttribute('aFlow') ? { USE_FLOW: '' } : {}) },
    fog: true,
    transparent: holeFade > 0,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    setShores: (shores) => shadeLagoon(mesh, shores, size, segments),
    update(t) {
      material.uniforms.uTime.value = t;
    },
  };
}
