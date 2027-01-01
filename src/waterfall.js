import * as THREE from 'three';
import { mulberry32, toon } from './toon.js';

const SHEET_VERT = /* glsl */ `
  uniform float uTime;
  attribute vec3 aBillow;
  attribute vec3 aFlow;
  attribute float aShade;
  attribute float aSeed;
  varying vec3 vFlow;
  varying float vShade;
  varying float vSeed;
  #include <common>
  #include <fog_pars_vertex>
  void main() {
    vFlow = aFlow;
    vShade = aShade;
    vSeed = aSeed;
    float phase = (aFlow.z - uTime) * 6.0 + aSeed * 37.0;
    float wave = sin(phase + aFlow.x * 17.0) + 0.45 * sin(phase * 2.3 - aFlow.x * 29.0);
    vec4 mvPosition = modelViewMatrix * vec4(position + aBillow * wave, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const SHEET_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec3 vFlow;
  varying float vShade;
  varying float vSeed;
  #include <common>
  #include <fog_pars_fragment>
  float hash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise2d(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f *= f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
  }
  void main() {
    float t = vFlow.y;
    float travel = vFlow.z - uTime;
    float x = vFlow.x + vSeed * 21.0;
    float fold = noise2d(vec2(x * 7.0, travel * 2.6));
    float edge = abs(vFlow.x - 0.5) * 2.0;
    float u = x + (fold - 0.5) * (0.03 + t * 0.06);
    float ribbon = noise2d(vec2(u * 15.0, travel * 3.8));
    float detail = noise2d(vec2(u * 48.0, travel * 8.0));
    float rim = 1.04 - 0.11 * t + (detail - 0.5) * 0.17;
    if (edge > rim) discard;
    // Secondary streams have seeds above one.
    if (vSeed > 1.0) {
      float beads = noise2d(vec2(x * 11.0, travel * 14.0));
      if (beads + 0.3 * detail < smoothstep(0.26, 0.94, t) * 0.79) discard;
    }

    vec3 color = mix(vec3(0.008, 0.20, 0.41), vec3(0.065, 0.72, 0.78), fold);
    float strands = ribbon * 0.72 + detail * 0.28;
    color = mix(color, vec3(0.38, 0.91, 0.99), smoothstep(0.32, 0.66, strands));
    float foam = smoothstep(0.62, 0.71, strands) + 0.46 * smoothstep(0.69, 0.84, detail);
    foam += smoothstep(rim - 0.16, rim - 0.025, edge);
    foam += smoothstep(0.72, 1.08, t + (fold - 0.5) * 0.27);
    foam += (1.0 - smoothstep(0.0, 0.12, abs(t - 0.045))) * ribbon;
    color = mix(color, vec3(0.94, 1.0, 1.0), clamp(foam, 0.0, 1.0));
    gl_FragColor = vec4(color * vShade, 1.0);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const PUFF = new THREE.SphereGeometry(1, 12, 8);

const ROWS = 44;
const COLS = 32;
const DEPTH = 0.38;
const SINK = 0.35;
const CREST = 0.15;
const MAX_DEPTH = 2.4;
const CHURN = 30;
const LIP = 5;
const MIST = 7;
const DROPS = 105;
const MIST_RANGE = 260;

function fallPath({ top, foot, dx, dz }, t) {
  const out = Math.min(1, t * 5) * 0.6;
  return [top.x + (foot.x - top.x) * t + dx * out, top.y + 0.5 - (top.y + 0.5 - foot.y) * t * t, top.z + (foot.z - top.z) * t + dz * out];
}

function streamGeometry(spec, seed) {
  const { dx, dz } = spec;
  const across = new THREE.Vector3(-dz, 0, dx);
  const rows = spec.rows ?? ROWS;
  const path = spec.path ?? fallPath;
  const points = Array.from({ length: rows + 1 }, (_, r) => new THREE.Vector3(...path(spec, r / rows)));
  const crest = points[0].y + CREST;
  const roundness = (t) => {
    if (!spec.bulge) return 1;
    let sum = 0;
    for (let k = -3; k <= 3; k++) sum += Math.min(1, spec.bulge(Math.min(1, Math.max(0, t + k * 0.012))) / 0.35);
    return sum / 7;
  };
  const positions = [];
  const flows = [];
  const billows = [];
  const shades = [];
  const seeds = [];
  const indices = [];
  const along = new THREE.Vector3();
  const out = new THREE.Vector3();
  // Integrate flight time so the same foam patterns stretch as they accelerate.
  let travel = 0;
  let speed = 7;
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const c = points[r];
    if (r) {
      const drop = Math.max(0, spec.top.y - c.y);
      const next = Math.sqrt(49 + 2 * 18 * drop);
      travel += 2 * c.distanceTo(points[r - 1]) / (speed + next);
      speed = next;
    }
    along.subVectors(points[Math.min(rows, r + 1)], points[Math.max(0, r - 1)]).normalize();
    out.crossVectors(across, along).normalize();
    const free = roundness(t);
    const w = spec.width * (0.91 - 0.17 * Math.sin(t * Math.PI) + 0.62 * t * t * (spec.spread ?? 1)) * 0.5;
    const deep = Math.min(w * DEPTH, MAX_DEPTH) * free;
    for (let k = 0; k <= COLS; k++) {
      const a = (k / COLS) * Math.PI * 2;
      const side = Math.cos(a) * w;
      const flute = 0.14 * Math.sin(5 * a + seed * 23) + 0.09 * Math.cos(9 * a + t * 3);
      const lift = (Math.sin(a) + 1 - SINK + flute) * deep;
      const amplitude = free * t * Math.min(w * 0.075, 0.46);
      billows.push(amplitude * (out.x + across.x * Math.cos(a)), amplitude * out.y,
        amplitude * (out.z + across.z * Math.cos(a)));
      positions.push(c.x + across.x * side + out.x * lift, Math.min(crest, c.y + out.y * lift), c.z + across.z * side + out.z * lift);
      flows.push(0.5 + 0.49 * Math.cos(a), t, travel);
      shades.push((spec.shade ? spec.shade(t) : 1) * (0.86 + 0.14 * Math.sin(a)));
      seeds.push(seed);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < COLS; k++) {
      const i = r * (COLS + 1) + k;
      indices.push(i, i + COLS + 1, i + 1, i + 1, i + COLS + 1, i + COLS + 2);
    }
  }
  // Narrow streams peel off the sides of tall falls, then dissolve into spray.
  if (!spec.path) {
    for (const sign of [-1, 1]) {
      const start = positions.length / 3;
      const offset = seed + sign * 0.18;
      for (let r = 0; r <= rows; r++) {
        const t = r / rows;
        const c = points[r];
        const flight = flows[r * (COLS + 1) * 3 + 2];
        const side = sign * spec.width * (0.34 + (0.40 + offset * 0.18) * t);
        const forward = t * (1.3 + offset * 1.8);
        const radius = spec.width * (0.074 - t * 0.032) * (1 + 0.28 * Math.sin(17 * t + offset));
        for (let k = 0; k <= 6; k++) {
          const a = k * Math.PI / 3;
          const lateral = side + radius * Math.cos(a);
          const depth = forward + radius * Math.sin(a);
          positions.push(c.x + across.x * lateral + dx * depth, c.y, c.z + across.z * lateral + dz * depth);
          billows.push(across.x * t * 0.17, 0, across.z * t * 0.17);
          flows.push(0.5 + sign * (0.41 + 0.048 * Math.cos(a) + 0.038 * t), t, flight);
          shades.push(0.9 + 0.1 * Math.sin(a));
          seeds.push(2 + seed + 0.36 * sign);
          if (r < rows && k < 6) {
            const j = start + r * 7 + k;
            indices.push(j, j + 7, j + 1, j + 1, j + 7, j + 8);
          }
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('aBillow', new THREE.Float32BufferAttribute(billows, 3));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flows, 3));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(shades, 1));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  g.setIndex(indices);
  g.computeBoundingSphere();
  return g;
}

// One surface patch per impact, with broken wave fronts travelling out through the foam.
function impactFoam(specs, time) {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: time },
    transparent: true,
    depthWrite: false,
    fog: true,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vLocal;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vLocal = position.xz;
        vec4 p = instanceMatrix * vec4(position, 1.0);
        p.y += 0.45 * sin(p.x * 0.06 + uTime * 1.3)
               + 0.35 * sin(p.z * 0.08 - uTime * 1.1)
               + 0.2 * sin((p.x + p.z) * 0.13 + uTime * 2.0);
        vec4 mvPosition = modelViewMatrix * p;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vLocal;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        vec2 p = vLocal;
        float r = length(p);
        float a = atan(p.y, p.x);
        float swirl = sin(7.0 * a + uTime + 2.0 * sin(4.0 * a - uTime));
        float d = r + 0.035 * swirl + 0.022 * sin(17.0 * a - uTime * 2.0);
        float front = d * 3.6 - uTime * 1.15;
        float wave = 1.0 - smoothstep(0.025, 0.11, abs(fract(front) - 0.5));
        float churn = sin(p.x * 42.0 + swirl + front * 3.0) * sin(p.y * 37.0 + front * 4.0);
        float froth = 1.0 - smoothstep(0.31, 0.59, d + churn * 0.13);
        float lace = wave * smoothstep(-0.65, 0.1, swirl + churn);
        float white = max(froth, lace);
        vec3 color = mix(vec3(0.12, 0.79, 0.78), vec3(0.93, 1.0, 1.0), white);
        float alpha = (1.0 - smoothstep(0.52, 0.98, r)) * (0.32 + 0.67 * white);
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const patch = new THREE.PlaneGeometry(2, 2, 18, 18).rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(patch, material, specs.length);
  const transform = new THREE.Object3D();
  specs.forEach(({ foot, dx, dz, width }, i) => {
    transform.position.set(foot.x + dx * 2.4, foot.y, foot.z + dz * 2.4);
    transform.rotation.y = Math.atan2(dx, dz);
    if (specs[i].cascade && foot.y > 2) {
      transform.position.y += 1.12;
      transform.scale.set(10, 1, 7);
    } else transform.scale.set(width * 2.28, 1, width * 1.65);
    transform.updateMatrix();
    pools.setMatrixAt(i, transform.matrix);
  });
  return pools;
}

export function createWaterfalls(specs, rand) {
  const group = new THREE.Group();
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: SHEET_VERT,
    fragmentShader: SHEET_FRAG,
    side: THREE.DoubleSide,
    fog: true,
  });
  for (const spec of specs) {
    const seed = rand();
    group.add(new THREE.Mesh(streamGeometry(spec, seed), material));
  }

  const puffCount = specs.length * (CHURN + LIP);
  const puffs = new THREE.InstancedMesh(PUFF, toon(0xffffff), puffCount);
  const drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1), new THREE.MeshBasicMaterial({ color: 0xe7fcff }), specs.length * DROPS);
  const pools = impactFoam(specs, material.uniforms.uTime);
  group.add(pools);
  const spray = new THREE.MeshBasicMaterial({ color: 0xebffff, transparent: true, opacity: 0.46, depthWrite: false });
  spray.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying float vMist;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec3 n = normalize(normalMatrix * mat3(instanceMatrix) * normal);
      vMist = pow(max(dot(n, normalize(-mvPosition.xyz)), 0.0), 2.5);`,
    );
    shader.fragmentShader = 'varying float vMist;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', 'diffuseColor.a *= vMist;\n#include <opaque_fragment>',
    );
  };
  const veil = new THREE.InstancedMesh(PUFF, spray, specs.length * MIST);
  veil.renderOrder = 3;
  for (const mesh of [puffs, drops, veil]) {
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
  }

  const random = mulberry32(7139);
  const falls = specs.map(({ top, foot, dx, dz, width, path }) => ({
    lipless: !!path,
    top,
    foot,
    dx,
    dz,
    width,
    drops: Array.from({ length: DROPS }, () => ({
      phase: random(), angle: random() * Math.PI * 2, lat: random() - 0.5,
      size: 0.068 + random() * 0.13, reach: 3 + random() * 6, height: 1.2 + random() ** 2 * 5.2,
    })),
    churn: Array.from({ length: CHURN }, () => ({ phase: rand(), lat: (rand() - 0.5) * 2, size: 0.45 + rand() * 0.6, reach: 1.5 + rand() * 3.5, rate: 0.7 + rand() * 0.6, lift: 0.4 + rand() * 1 })),
    lip: Array.from({ length: LIP }, (_, k) => ({ lat: (k / (LIP - 1) - 0.5) * 0.8, size: 0.6 + rand() * 0.35, phase: rand() * 6 })),
    mist: Array.from({ length: MIST }, () => ({ phase: rand(), lat: (rand() - 0.5) * 1.6, drift: 1 + rand() * 3, rate: 0.3 + rand() * 0.2, size: 0.8 + rand() * 0.6 })),
  }));

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const velocity = new THREE.Vector3();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const place = (mesh, i, x, y, z, sx, sy, sz) => mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q, s.set(sx, sy, sz)));

  return {
    group,
    update(t, camera) {
      material.uniforms.uTime.value = t;
      let i = 0;
      let k = 0;
      let v = 0;
      for (const f of falls) {
        const tx = -f.dz;
        const tz = f.dx;
        const w = f.width * 1.35;
        for (const c of f.churn) {
          const life = (t * c.rate + c.phase) % 1;
          const swell = Math.sin(Math.PI * life);
          const out = 1 + life * c.reach;
          const size = c.size * swell * 0.78;
          place(puffs, i++, f.foot.x + f.dx * out + tx * c.lat * w * (0.6 + life * 0.6), f.foot.y - 0.1 + swell * c.lift, f.foot.z + f.dz * out + tz * c.lat * w * (0.6 + life * 0.6), size * 1.7, size * 0.76, size * 1.7);
        }
        for (const c of f.lip) {
          const bob = 1 + Math.sin(t * 3 + c.phase) * 0.12;
          const size = f.lipless ? 0 : c.size * bob;
          place(puffs, i++, f.top.x - f.dx * 0.2 + tx * c.lat * f.width, f.top.y + 0.6, f.top.z - f.dz * 0.2 + tz * c.lat * f.width, size * 1.25, size * 0.36, size * 1.35);
        }
        for (const c of f.mist) {
          const life = (t * c.rate + c.phase) % 1;
          const size = f.width * c.size * (0.5 + life) * Math.sin(Math.PI * Math.min(1, life * 1.4));
          place(veil, v++, f.foot.x + f.dx * (1.5 + life * c.drift) + tx * c.lat * w, f.foot.y + 0.4 + life * 5, f.foot.z + f.dz * (1.5 + life * c.drift) + tz * c.lat * w, size, size * 0.8, size);
        }
        if (Math.hypot(camera.position.x - f.foot.x, camera.position.z - f.foot.z) > MIST_RANGE) continue;
        for (const d of f.drops) {
          const life = (t / Math.sqrt(8 * d.height / 18) + d.phase) % 1;
          const vx = Math.cos(d.angle) * d.reach + f.dx * 3.2;
          const vz = Math.sin(d.angle) * d.reach + f.dz * 3.2;
          const x = f.foot.x + f.dx * 2 + tx * d.lat * w + vx * life;
          const z = f.foot.z + f.dz * 2 + tz * d.lat * w + vz * life;
          const y = f.foot.y + 4 * d.height * life * (1 - life);
          const size = d.size * Math.sin(Math.PI * life);
          q.setFromUnitVectors(up, velocity.set(vx, 4 * d.height * (1 - 2 * life), vz).normalize());
          place(drops, k++, x, y, z, size, size * (1 + 2 * Math.abs(1 - 2 * life)), size);
        }
        q.identity();
      }
      drops.count = k;
      puffs.instanceMatrix.needsUpdate = true;
      drops.instanceMatrix.needsUpdate = true;
      veil.instanceMatrix.needsUpdate = true;
    },
  };
}
