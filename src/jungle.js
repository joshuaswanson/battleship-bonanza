import * as THREE from 'three';
import { createWater } from './water.js';
import { toon, glow, mulberry32 } from './toon.js';
import { groundHit } from './terrain.js';
import { frame, STONES } from './alpine.js';
import { Chopper } from './chop.js';
import { Batcher, cullChunks, slicer, COLORS, mat, CONE, ROCK, addPalm, createSky, createCloud, createArch, SUN_DIR } from './world.js';

const CELL = 3;
const MARGIN = 340;
const RIVER_AMP = 0.4;
export const SKY_GREEN = 0xd2f2dc;

export const JUNGLE_COLORS = {
  ...COLORS,
  bark: 0x7a5230,
  barkLight: 0x9c7046,
  barkPale: 0xb3a487,
  moss: 0x4f9a3a,
  leaf: 0x2f9a45,
  leafLight: 0x56c04f,
  leafDark: 0x1d7a3e,
  leafLime: 0x8ccf45,
  leafTeal: 0x1b8a5e,
  monstera: 0x1f7f45,
  caveRock: 0x6a5c4f,
  caveRockDark: 0x4e4238,
  caveRockLight: 0x84735f,
  caveIn: 0x302822,
  caveInDark: 0x241e19,
  caveInLight: 0x3d342c,
  tikiWood: 0x9a6a3e,
  tikiLight: 0xb8865a,
  tikiDark: 0x4a3020,
  tikiStone: 0x7d7468,
  eyeWhite: 0xf6f0de,
  mouth: 0x2a1610,
  tongue: 0xd8484a,
  flowerPink: 0xff7ab8,
  flowerYellow: 0xffd23f,
  flowerWhite: 0xffffff,
  flowerRed: 0xe8344a,
  tooth: 0xf4ead0,
  paintTeal: 0x2fb5a3,
  paintYellow: 0xffc93c,
  paintRed: 0xe0503a,
  torchWood: 0x7a4a26,
  torchIron: 0x2f3338,
  fern: 0x4cbf5a,
  vine: 0x3f7a2c,
  banana: 0x62d04c,
  bananaDark: 0x3aa843,
  rock: 0x9a958c,
  pillar: 0x5b4636,
  railYellow: 0xffd23f,
  railDark: 0x2b3440,
};

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function noise(x, z) {
  return (
    0.5 +
    0.25 * Math.sin(x * 0.021 + Math.sin(z * 0.013) * 2) +
    0.15 * Math.sin(z * 0.034 + x * 0.011) +
    0.1 * Math.sin((x - z) * 0.057)
  );
}

export async function riverSurface(track, tick) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const seg of track.segments) {
    for (let i = seg.start; i <= seg.end; i++) {
      minX = Math.min(minX, track.px[i]);
      maxX = Math.max(maxX, track.px[i]);
      minZ = Math.min(minZ, track.pz[i]);
      maxZ = Math.max(maxZ, track.pz[i]);
    }
  }
  minX -= MARGIN;
  minZ -= MARGIN;
  maxX += MARGIN;
  maxZ += MARGIN;
  const cols = Math.ceil((maxX - minX) / CELL) + 1;
  const rows = Math.ceil((maxZ - minZ) / CELL) + 1;
  const nearest = new Int32Array(cols * rows);
  const { px, pz, tx, tz, wrap, sAt, sScale } = track;
  const step = 4;
  const segOf = (i) => track.segments.find((seg) => i >= seg.start && i <= seg.end);
  for (let r = 0; r < rows; r++) {
    await tick();
    const z = minZ + r * CELL;
    for (let c = 0; c < cols; c++) {
      const x = minX + c * CELL;
      let best = 0;
      let bestD = Infinity;
      for (const seg of track.segments) {
        for (let i = seg.start; i <= seg.end; i += step) {
          const d = (x - px[i]) ** 2 + (z - pz[i]) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
      const seg = segOf(best);
      for (let k = best - step; k <= best + step; k++) {
        const i = seg.ring ? wrap(k) : Math.min(seg.end, Math.max(seg.start, k));
        const d = (x - px[i]) ** 2 + (z - pz[i]) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      nearest[r * cols + c] = best;
    }
  }

  const out = { level: 0, amp: 0, s: 0, dist: 0 };
  return {
    bounds: { minX, maxX, minZ, maxZ },
    sample(x, z) {
      const c = Math.min(cols - 1, Math.max(0, Math.round((x - minX) / CELL)));
      const r = Math.min(rows - 1, Math.max(0, Math.round((z - minZ) / CELL)));
      const i = nearest[r * cols + c];
      const along = (x - px[i]) * tx[i] + (z - pz[i]) * tz[i];
      const s = sAt[i] + along * sScale[i];
      out.s = s;
      out.idx = i;
      out.level = track.level(s);
      out.amp = track.offWater(s) ? 0 : track.inTunnel(s) ? 0.2 : RIVER_AMP;
      out.dist = Math.hypot(x - px[i], z - pz[i]);
      out.edge = out.dist - track.hw[i];
      return out;
    },
  };
}

export const ARCH_TOP = 16;
export const ARCH_FLOOR = -5;
export const LID = 18;

export function highLevel(track, s) {
  let d = track.ahead(track.river.seam, s);
  if (d > track.length / 2) d -= track.length;
  return track.river.top - track.river.slope * d;
}

export function tunnelMask(track, s) {
  if (track.inTunnel(s)) return 1;
  const r = track.river;
  const toEntrance = track.ahead(s, r.tunnelIn);
  const fromExit = track.ahead(r.tunnelOut, s);
  return Math.max(0, 1 - smooth(0, 60, toEntrance), 1 - smooth(0, 60, fromExit), track.mineMask(s));
}

export function isHole(surface, track, x, z) {
  const { s, dist } = surface.sample(x, z);
  return (track.inTunnel(s) || track.inMine(s)) && dist < track.halfWidth + 10;
}

const tikiHollows = [];

function tikiSpots(track) {
  const k = Math.round(track.river.tunnelIn / track.spacing);
  const i = track.wrap(k);
  const ahead = track.wrap(i - Math.round(14 / track.spacing));
  return [-1, 1].map((side) => track.point(ahead, side * (track.hw[ahead] + 9.5)));
}

const FORK_REACH = 46;
const FLIGHT_BEFORE = 30;
const FLIGHT_SPAN = 270;
const FLIGHT_CLEAR = 34;

function forkBounds(track) {
  const fork = track.river.fork;
  if (!fork) return null;
  if (!fork.box) {
    const xs = fork.samples.map((p) => p.x);
    const zs = fork.samples.map((p) => p.z);
    fork.box = { minX: Math.min(...xs) - FORK_REACH, maxX: Math.max(...xs) + FORK_REACH, minZ: Math.min(...zs) - FORK_REACH, maxZ: Math.max(...zs) + FORK_REACH };
  }
  return fork.box;
}

function forkAt(track, x, z) {
  const box = forkBounds(track);
  if (!box || x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ) return null;
  const near = track.branchNear(x, z);
  return near.dist < FORK_REACH ? near : null;
}

function terrainHeight(surface, track, x, z) {
  const height = rawHeight(surface, track, x, z);
  const fork = forkAt(track, x, z);
  if (!fork) return height;
  const hw = track.river.fork.halfWidth;
  const bed = fork.level - 4 + smooth(hw - 4, hw + 7, fork.dist) * 8.5 + smooth(hw + 7, FORK_REACH, fork.dist) * 7;
  const { edge, s } = surface.sample(x, z);
  const keep = track.landAmount(s) > 0 ? 1 - smooth(1, 9, edge) : 0;
  return height + (Math.min(height, bed) - height) * (1 - keep);
}

function rawHeight(surface, track, x, z) {
  const { level, edge, s } = surface.sample(x, z);
  const hw = track.halfWidth;
  const dist = edge + hw;
  const bank = smooth(hw - 4, hw + 7, dist);
  const hills = smooth(hw + 7, hw + 70, dist) * (2 + 7 * noise(x, z));
  const mountains = smooth(140, 330, dist) * 70 * (0.5 + 0.6 * noise(x * 1.7 + 300, z * 1.7));
  const land = track.landAmount(s);
  const normal = level - 4 * (1 - land) + bank * (4.5 + 4 * (1 - land)) + hills + mountains;
  const mask = tunnelMask(track, s);
  if (mask <= 0) return normal;
  const ledges = 2.2 * Math.round(Math.sin(x * 0.09 + z * 0.07) * 1.5 + noise(x * 4, z * 4) * 2) + 3 * noise(x * 6.1, z * 6.1);
  const ridge = highLevel(track, s) + LID + 4 + 14 * noise(x * 2.3, z * 2.3) * smooth(hw + 10, hw + 40, dist) + ledges * smooth(hw + 8, hw + 20, dist);
  let weight = mask * smooth(hw + 6, hw + 11, dist);
  for (const h of tikiHollows) {
    const d = Math.hypot(x - h.x, z - h.z);
    weight *= smooth(h.r * 0.75, h.r * 1.5, d);
  }
  return normal + (Math.max(normal, ridge) - normal) * weight;
}

async function buildTerrain(surface, track, tick) {
  const { minX, maxX, minZ, maxZ } = surface.bounds;
  const step = 4;
  const cols = Math.ceil((maxX - minX) / step) + 1;
  const rows = Math.ceil((maxZ - minZ) / step) + 1;
  const heights = new Float32Array(cols * rows);
  const levels = new Float32Array(cols * rows);
  const holes = new Uint8Array(cols * rows);
  const shade = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    await tick();
    for (let c = 0; c < cols; c++) {
      const x = minX + c * step;
      const z = minZ + r * step;
      heights[r * cols + c] = terrainHeight(surface, track, x, z);
      const sampled = surface.sample(x, z);
      levels[r * cols + c] = sampled.level;
      const fork = forkAt(track, x, z);
      if (fork) levels[r * cols + c] = Math.min(sampled.level, fork.level);
      shade[r * cols + c] = smooth(9, 26, sampled.edge) * smooth(track.river.fork ? track.river.fork.halfWidth + 2 : -1, track.river.fork ? track.river.fork.halfWidth + 18 : 0, fork ? fork.dist : 99);
      holes[r * cols + c] = isHole(surface, track, x, z) ? 1 : 0;
    }
  }
  const positions = [];
  const colors = [];
  const grass = new THREE.Color(0x6fc94f);
  const grassDark = new THREE.Color(0x4fae45);
  const mud = new THREE.Color(0xc9a46b);
  const floor = new THREE.Color(0x2c6b33);
  const rock = new THREE.Color(0xa69b8f);
  const rockDark = new THREE.Color(0x8b8076);
  const tint = new THREE.Color();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c3 = new THREE.Vector3();
  const n = new THREE.Vector3();
  const tri = (i0, i1, i2, cIdx) => {
    if (holes[i0] || holes[i1] || holes[i2]) return;
    for (const [v, idx] of [[a, i0], [b, i1], [c3, i2]]) {
      const rr = Math.floor(idx / cols);
      const cc = idx % cols;
      v.set(minX + cc * step, heights[idx], minZ + rr * step);
    }
    n.subVectors(b, a).cross(c3.clone().sub(a)).normalize();
    const lvl = levels[cIdx];
    const steep = 1 - Math.abs(n.y);
    const lush = noise(a.x * 3, a.z * 3) > 0.55 ? grassDark : grass;
    for (const v of [a, b, c3]) {
      if (steep > 0.45) {
        const band = Math.sin(v.y * 0.9 + noise(v.x * 3, v.z * 3) * 4) * 0.5 + 0.5;
        tint.copy(rock).lerp(rockDark, band * (steep > 0.7 ? 0.9 : 0.5));
        if (noise(v.x * 5 + 40, v.z * 5) > 0.68 && steep < 0.8) tint.lerp(grassDark, 0.75);
        tint.multiplyScalar(0.9 + 0.15 * noise(v.x * 9, v.z * 9));
      }
      else tint.copy(mud).lerp(lush, smooth(lvl + 0.4, lvl + 2.4, v.y)).lerp(floor, shade[cIdx] * 0.8);
      positions.push(v.x, v.y, v.z);
      colors.push(tint.r, tint.g, tint.b);
    }
  };
  for (let r = 0; r < rows - 1; r++) {
    await tick();
    for (let c = 0; c < cols - 1; c++) {
      const i = r * cols + c;
      tri(i, i + cols, i + 1, i);
      tri(i + 1, i + cols, i + cols + 1, i);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, toon(0xffffff, { vertexColors: true }));
}

export function ribbon(track, from, to, levelAt, positions, shades, shadeAt = () => [1, 1, 1], flow = null) {
  const hw = track.halfWidth + 8;
  const lanes = 10;
  const at = (k, lane) => {
    const i = track.wrap(k);
    const lat = -hw + (2 * hw * lane) / lanes;
    return [track.px[i] + track.nx[i] * lat, track.pz[i] + track.nz[i] * lat];
  };
  for (let k = from; k < to; k++) {
    const s0 = k * track.spacing;
    const s1 = (k + 1) * track.spacing;
    if (track.river.drops.some((d) => track.ahead(s0, d.s) < track.spacing)) continue;
    const y0 = levelAt(s0);
    const y1 = levelAt(s1);
    for (let lane = 0; lane < lanes; lane++) {
      const [ax, az] = at(k, lane);
      const [bx, bz] = at(k, lane + 1);
      const [cx, cz] = at(k + 1, lane);
      const [dx, dz] = at(k + 1, lane + 1);
      const l0 = (2 * lane) / lanes - 1;
      const l1 = (2 * (lane + 1)) / lanes - 1;
      const quad = [[ax, y0, az, k, l0], [cx, y1, cz, k + 1, l0], [bx, y0, bz, k, l1], [bx, y0, bz, k, l1], [cx, y1, cz, k + 1, l0], [dx, y1, dz, k + 1, l1]];
      for (const [x, y, z, kk, lat] of quad) {
        positions.push(x, y, z);
        shades.push(...shadeAt(x, y, z, kk));
        flow?.push(kk * track.spacing, lat);
      }
    }
  }
}

function forkRibbon(track, positions, shades, flow) {
  const { samples, step, level, halfWidth } = track.river.fork;
  const hw = halfWidth + 8;
  const lanes = 10;
  const rows = samples.map((p, k) => {
    const a = samples[Math.max(0, k - 1)];
    const b = samples[Math.min(samples.length - 1, k + 1)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: p.x, z: p.z, nx: (b.z - a.z) / len, nz: -(b.x - a.x) / len, y: level - track.river.slope * k * step - 0.04, s: k * step };
  });
  const at = (row, lane) => {
    const u = lane / lanes;
    const lat = -hw + 2 * hw * u;
    return [row.x + row.nx * lat, row.y, row.z + row.nz * lat, row.s, u * 2 - 1];
  };
  for (let k = 0; k < rows.length - 1; k++) {
    for (let lane = 0; lane < lanes; lane++) {
      for (const [row, l] of [[k, lane], [k + 1, lane], [k, lane + 1], [k, lane + 1], [k + 1, lane], [k + 1, lane + 1]]) {
        const [x, y, z, s, lat] = at(rows[row], l);
        positions.push(x, y, z);
        shades.push(1, 1, 1);
        flow.push(s, lat);
      }
    }
  }
}

const TRAIL_VERT = /* glsl */ `
  attribute vec3 aTrail;
  varying vec3 vTrail;
  varying vec3 vWorld;
  #include <common>
  #include <fog_pars_vertex>
  void main() {
    vTrail = aTrail;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const TRAIL_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec3 vTrail;
  varying vec3 vWorld;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 3.0) * 0.3 + noise(p * 4.3 + 7.0) * 0.15; }
  vec3 cells(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float first = 8.0;
    float second = 8.0;
    float id = 0.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y));
        vec2 o = vec2(hash(i + g), hash(i + g + 19.0));
        float d = length(g + o - f);
        if (d < first) {
          second = first;
          first = d;
          id = hash(i + g + 41.0);
        } else if (d < second) second = d;
      }
    }
    return vec3(first, second - first, id);
  }
  float mudField(float s, float lat) {
    return 0.5 + 0.26 * sin(s * 0.047 + 1.3) * sin(lat * 0.19 + 0.7) + 0.16 * sin(s * 0.113 + lat * 0.09 + 2.1) + 0.08 * sin(s * 0.23 - lat * 0.27);
  }
  #include <common>
  #include <fog_pars_fragment>
  void main() {
    float s = vTrail.x;
    float lat = vTrail.y;
    float half_ = vTrail.z;
    vec2 p = vec2(lat, s);
    float big = fbm(p * 0.085);
    float fine = fbm(p * 0.6);
    vec3 dark = vec3(0.56, 0.38, 0.22);
    vec3 mid = vec3(0.72, 0.52, 0.31);
    vec3 pale = vec3(0.86, 0.68, 0.44);
    vec3 color = mix(dark, mid, smoothstep(0.38, 0.43, big));
    color = mix(color, pale, smoothstep(0.55, 0.59, big + fine * 0.1));
    color *= 0.95 + 0.1 * step(0.52, noise(p * 2.7));

    vec3 crack = cells(p * 0.42);
    float dry = smoothstep(0.5, 0.6, big);
    color = mix(color, vec3(0.42, 0.28, 0.17), (1.0 - smoothstep(0.02, 0.07, crack.y)) * dry * 0.8);

    float sway = 2.4 * sin(s * 0.021) + 1.3 * sin(s * 0.053 + 1.0);
    float rut = 0.0;
    float treadMark = 0.0;
    float lip = 0.0;
    for (int k = -1; k <= 1; k++) {
      float center = float(k) * half_ * 0.5 + sway * (1.0 - 0.3 * abs(float(k)));
      for (int w = -1; w <= 1; w += 2) {
        float x = lat - center - float(w) * 2.3 + 0.18 * sin(s * 0.4 + float(k));
        float groove = 1.0 - smoothstep(0.6, 0.86, abs(x));
        rut = max(rut, groove);
        treadMark = max(treadMark, groove * step(0.5, fract(s * 1.05 + abs(x) * 1.4)));
        lip = max(lip, smoothstep(0.86, 1.0, abs(x)) * (1.0 - smoothstep(1.0, 1.45, abs(x))) * step(0.42, noise(vec2(s * 0.7, x * 2.0))));
      }
    }
    color = mix(color, pale * 1.04, lip * 0.75);
    color = mix(color, vec3(0.43, 0.29, 0.17), rut * 0.85);
    color = mix(color, vec3(0.31, 0.2, 0.12), treadMark * 0.7);

    float swerve = lat - (half_ * 0.28 * sin(s * 0.016 + 2.0) + 6.0 * sin(s * 0.043));
    float skid = (1.0 - smoothstep(0.3, 0.75, abs(swerve))) * smoothstep(0.55, 0.6, noise(vec2(s * 0.024, 3.0)));
    color = mix(color, vec3(0.27, 0.17, 0.1), skid * 0.75);

    vec3 stone = cells(p * 1.5);
    float pebble = (1.0 - smoothstep(0.11, 0.15, stone.x)) * step(0.72, stone.z);
    color = mix(color, mix(vec3(0.75, 0.72, 0.66), vec3(0.47, 0.44, 0.4), step(0.86, stone.z)), pebble * (1.0 - rut));
    vec3 grit = cells(p * 5.0);
    color *= 1.0 - (1.0 - smoothstep(0.1, 0.16, grit.x)) * step(0.55, grit.z) * 0.22;

    float mud = mudField(s, lat) + (fine - 0.5) * 0.09;
    float wet = smoothstep(0.585, 0.605, mud);
    float gloss = sin(lat * 0.9 + sin(s * 0.5) * 1.4) * sin(s * 0.8 + sin(lat * 0.7) * 1.5);
    vec3 muck = mix(vec3(0.33, 0.21, 0.13), vec3(0.47, 0.32, 0.2), step(0.5, fine));
    muck = mix(muck, vec3(0.74, 0.62, 0.48), smoothstep(0.62, 0.7, gloss) * 0.55);
    color = mix(color, vec3(0.38, 0.25, 0.15), smoothstep(0.55, 0.585, mud) * 0.6);
    color = mix(color, muck, wet);
    float pool = smoothstep(0.685, 0.7, mud);
    if (pool > 0.0) {
      vec2 q = p * 0.72;
      float a = sin(q.y * 1.7 + uTime * 1.1) * 1.4;
      float b = sin(q.x * 1.9 - uTime * 0.9) * 1.4;
      float ripple = sin(q.x * 2.6 + a + uTime * 0.8) * sin(q.y * 2.6 + b - uTime * 0.7);
      vec3 sky = mix(vec3(0.24, 0.2, 0.13), vec3(0.4, 0.42, 0.28), smoothstep(0.3, 0.7, noise(q * 0.5 + uTime * 0.06)));
      vec3 pond = mix(sky, vec3(0.78, 0.84, 0.7), smoothstep(0.74, 0.82, ripple) * 0.6);
      pond = mix(pond, vec3(0.6, 0.47, 0.31), 1.0 - smoothstep(0.7, 0.722, mud));
      color = mix(color, pond, pool);
    }

    float litter = step(0.9, grit.z) * (1.0 - smoothstep(0.14, 0.2, grit.x)) * smoothstep(0.55, 0.95, abs(lat) / half_);
    color = mix(color, step(0.95, grit.z) > 0.5 ? vec3(0.9, 0.62, 0.2) : vec3(0.42, 0.62, 0.2), litter);

    float shade = noise(vWorld.xz * 0.05 + vec2(uTime * 0.018, -uTime * 0.012)) + noise(vWorld.xz * 0.13 - uTime * 0.02) * 0.3;
    color *= mix(0.8, 1.0, smoothstep(0.62, 0.68, shade));

    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

function buildTrail(track) {
  const { launch, lip } = track.river.land;
  const k0 = Math.round((launch + 20) / track.spacing);
  const k1 = Math.round(lip / track.spacing);
  const lanes = 14;
  const positions = [];
  const trail = [];
  const index = [];
  for (let k = k0; k <= k1; k++) {
    const i = track.wrap(k);
    const s = k * track.spacing;
    const half = track.hw[i] - 1;
    const y = track.level(s) + 0.1;
    for (let lane = 0; lane <= lanes; lane++) {
      const lat = -half + (2 * half * lane) / lanes;
      positions.push(track.px[i] + track.nx[i] * lat, y, track.pz[i] + track.nz[i] * lat);
      trail.push(s, lat, half);
    }
  }
  const row = lanes + 1;
  for (let k = 0; k < k1 - k0; k++) {
    for (let lane = 0; lane < lanes; lane++) {
      const a = k * row + lane;
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aTrail', new THREE.Float32BufferAttribute(trail, 3));
  geometry.setIndex(index);
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
    vertexShader: TRAIL_VERT,
    fragmentShader: TRAIL_FRAG,
    fog: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.update = (t) => {
    material.uniforms.uTime.value = t;
  };
  return mesh;
}

function routeRibbon(track, route, positions, shades, flow = null) {
  const chain = [route.from];
  for (let i = route.first; i <= route.last; i++) chain.push(i);
  chain.push(route.to);
  const lanes = 8;
  const at = (i, lane) => {
    const hw = track.hw[i] + 8;
    const lat = -hw + (2 * hw * lane) / lanes;
    return [track.px[i] + track.nx[i] * lat, track.pz[i] + track.nz[i] * lat];
  };
  for (let k = 0; k < chain.length - 1; k++) {
    const i = chain[k];
    const j = chain[k + 1];
    const y0 = track.level(track.sAt[i]);
    const y1 = track.level(track.sAt[j]);
    if (Math.abs(y1 - y0) > 1.5) continue;
    for (let lane = 0; lane < lanes; lane++) {
      const [ax, az] = at(i, lane);
      const [bx, bz] = at(i, lane + 1);
      const [cx, cz] = at(j, lane);
      const [dx, dz] = at(j, lane + 1);
      const l0 = (2 * lane) / lanes - 1;
      const l1 = (2 * (lane + 1)) / lanes - 1;
      const si = track.sAt[i];
      const sj = si + Math.hypot(track.px[j] - track.px[i], track.pz[j] - track.pz[i]) * track.sScale[i];
      for (const [x, y, z, sv, lat] of [[ax, y0, az, si, l0], [cx, y1, cz, sj, l0], [bx, y0, bz, si, l1], [bx, y0, bz, si, l1], [cx, y1, cz, sj, l0], [dx, y1, dz, sj, l1]]) {
        positions.push(x, y, z);
        shades.push(1, 1, 1);
        flow?.push(sv, lat);
      }
    }
  }
}

export function caveWaterShade(torches, ends) {
  const p = new THREE.Vector3();
  return (x, y, z, k) => {
    const day = Math.max(0, 1 - Math.min(...ends.map((e) => Math.abs(k - e))) / 14);
    const lit = Math.min(1, torchLight(p.set(x, y, z), torches));
    const dark = 0.13 + 0.87 * day;
    return [dark + 0.75 * lit, dark + 0.45 * lit, dark + 0.12 * lit];
  };
}

export const lowLevel = (track) => (s) => track.level(s, track.pastSeam(s) ? 1 : 0);
export const copyLevel = (track) => (s) => highLevel(track, s);

export function buildRiver(track, { deep = 0x1c8f86, shallow = 0x4fd6b4, flowSpeed = 0.35, foamAt = () => 0, rapids = 0 } = {}) {
  const { river, spacing, N } = track;
  const kIn = Math.round(river.tunnelIn / spacing);
  const kOut = Math.round(river.tunnelOut / spacing);
  const kSeam = Math.round(river.seam / spacing);
  const positions = [];
  const shades = [];
  const flow = [];
  const ends = [kIn, kOut];
  const base = (s) => track.baseLevel(s);
  if (river.land) {
    ribbon(track, kOut, Math.round((river.land.launch + 16) / spacing) + N, base, positions, shades, undefined, flow);
    ribbon(track, Math.round(river.land.lip / spacing) - 1 + N, kIn + N, base, positions, shades, undefined, flow);
  } else ribbon(track, kOut, kIn + N, base, positions, shades, undefined, flow);
  ribbon(track, kIn, kOut, lowLevel(track), positions, shades, caveWaterShade(caveTorches(track, kIn, kOut, lowLevel(track)), ends), flow);
  ribbon(track, kSeam - GHOST, kOut, copyLevel(track), positions, shades, caveWaterShade(caveTorches(track, kIn, kOut, copyLevel(track)), ends), flow);
  for (const r of track.routes) routeRibbon(track, r, positions, shades, flow);
  if (river.fork) forkRibbon(track, positions, shades, flow);
  const foam = [];
  for (let k = 0; k < flow.length; k += 2) foam.push(foamAt(flow[k] % track.length, flow[k + 1]));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aShade', new THREE.Float32BufferAttribute(shades, 3));
  geometry.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
  geometry.setAttribute('aFoam', new THREE.Float32BufferAttribute(foam, 1));
  return createWater({ geometry, flat: true, amp: RIVER_AMP, deep, shallow, flowSpeed, rapids });
}

export const GHOST = 45;

export const CAVE_STEPS = 30;

export function hash(a, b) {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

function rockOffset(k, j) {
  const theta = (j / CAVE_STEPS) * Math.PI;
  const lumps = 2.2 * Math.sin(k * 0.21 + j * 0.7) * Math.sin(k * 0.07 + j * 0.31 + 1.7);
  const ledges = 1.6 * Math.max(0, Math.sin(k * 0.13 + j * 1.9)) ** 3;
  const jag = 1.5 * (hash(k, j) - 0.5);
  const ceiling = Math.sin(theta) ** 2;
  let d = lumps + jag * (0.7 + ceiling) - ledges;
  if (theta < 0.3 || theta > Math.PI - 0.3) d = Math.max(d, -1.2);
  return d;
}

function profile(k, j, extra = 0) {
  const theta = (j / CAVE_STEPS) * Math.PI;
  const w = CAVE_HALF;
  const h = ARCH_TOP - ARCH_FLOOR;
  const d = rockOffset(k, j) + extra;
  const nx = Math.cos(theta) * h;
  const ny = Math.sin(theta) * w;
  const n = Math.hypot(nx, ny);
  return { lat: Math.cos(theta) * w + (d * nx) / n, up: ARCH_FLOOR + h * Math.sin(theta) + (d * ny) / n };
}

export const CAVE_HALF = 29;

export function tubePoint(track, k, j, levelAt, extra = 0) {
  const i = track.wrap(k);
  const { lat, up } = profile(k, j, extra);
  return new THREE.Vector3(track.px[i] + track.nx[i] * lat, levelAt(k * track.spacing) + up, track.pz[i] + track.nz[i] * lat);
}

export function buildTube(track, from, to, levelAt, ends, torches, palette = {}) {
  const positions = [];
  const colors = [];
  const tones = (palette.tones ?? [0x6e5d4e, 0x85725f, 0x7a6655]).map((c) => new THREE.Color(c));
  const crack = new THREE.Color(palette.crack ?? 0x3e342c);
  const wet = new THREE.Color(palette.wet ?? 0x3d4038);
  const moss = new THREE.Color(palette.moss ?? 0x4f8a3a);
  const c = new THREE.Color();
  const grid = [];
  for (let k = from; k <= to + 1; k++) {
    const row = [];
    for (let j = 0; j <= CAVE_STEPS; j++) row.push(tubePoint(track, k, j, levelAt));
    grid.push(row);
  }
  const tri = (a, b, d, k, j) => {
    const level = levelAt(k * track.spacing);
    const cy = (a.y + b.y + d.y) / 3 - level;
    const band = Math.floor((cy + 1.2 * Math.sin(k * 0.17)) / 2.4);
    c.copy(tones[((band % 3) + 3) % 3]);
    c.multiplyScalar(0.88 + hash(k * 3 + 1, j * 5 + (a === d ? 1 : 0)) * 0.24);
    if (hash(k + 0.5, j + 0.25) < 0.07) c.copy(crack);
    if (cy < 1.4) c.lerp(wet, 0.75);
    const nearMouth = Math.min(...ends.map((e) => Math.abs(k - e)));
    if (nearMouth < 16 && hash(k * 1.3, j * 0.7) < 0.55 * (1 - nearMouth / 16)) c.lerp(moss, 0.8);
    if (cy > 9) c.multiplyScalar(0.82);
    const daylight = Math.max(0, 1 - nearMouth / 14);
    for (const p of [a, b, d]) {
      positions.push(p.x, p.y, p.z);
      const lit = Math.min(1, torchLight(p, torches));
      const shade = 0.08 + 0.92 * daylight + 1.15 * lit;
      colors.push(c.r * shade + 0.2 * lit, c.g * shade + 0.09 * lit, c.b * shade);
    }
  };
  for (let r = 0; r < grid.length - 1; r++) {
    const k = from + r;
    for (let j = 0; j < CAVE_STEPS; j++) {
      const p00 = grid[r][j];
      const p10 = grid[r + 1][j];
      const p01 = grid[r][j + 1];
      const p11 = grid[r + 1][j + 1];
      if (hash(k, j) < 0.5) {
        tri(p00, p10, p01, k, j);
        tri(p01, p10, p11, k, j);
      } else {
        tri(p00, p10, p11, k, j);
        tri(p00, p11, p01, k, j);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
}

const CAVE_KEYS = ['caveRock', 'caveRockDark', 'caveRockLight'];
const INNER_KEYS = ['caveIn', 'caveInDark', 'caveInLight'];
const DRIP = new THREE.ConeGeometry(1, 1, 6).rotateX(Math.PI);

export function caveDetails(batch, track, from, to, levelAt) {
  for (let k = from; k < to; k++) {
    if (hash(k, 91) < 0.4) {
      const j = Math.round(CAVE_STEPS * (0.28 + hash(k, 17) * 0.44));
      const top = tubePoint(track, k, j, levelAt, -0.4);
      const count = 1 + Math.floor(hash(k, 23) * 3);
      for (let n = 0; n < count; n++) {
        const len = 1.6 + hash(k, 30 + n) * 4;
        const r = 0.35 + hash(k, 40 + n) * 0.6;
        const ox = (hash(k, 50 + n) - 0.5) * 2.4;
        const oz = (hash(k, 60 + n) - 0.5) * 2.4;
        batch.add(INNER_KEYS[(k + n) % 3], DRIP, mat(top.x + ox, top.y - len / 2 + 0.3, top.z + oz, r, len, r));
      }
    }
    for (const side of [0, 1]) {
      if (hash(k, 70 + side) > 0.32) continue;
      const j = side ? CAVE_STEPS - 2 - Math.floor(hash(k, 80) * 2) : 2 + Math.floor(hash(k, 81) * 2);
      const p = tubePoint(track, k, j, levelAt, -0.6);
      const size = 1 + hash(k, 90 + side) * 1.8;
      batch.add(INNER_KEYS[(k + side) % 3], ROCK, mat(p.x, Math.max(p.y, levelAt(k * track.spacing) + size * 0.2), p.z, size, size * (0.6 + hash(k, 95) * 0.6), size, hash(k, 1), hash(k, 2) * 6, hash(k, 3)));
      if (hash(k, 99 + side) < 0.3) {
        const h = 1.5 + hash(k, 100) * 2.5;
        batch.add(INNER_KEYS[(k + 1) % 3], CONE, mat(p.x, levelAt(k * track.spacing) + h / 2, p.z, 0.7, h, 0.7));
      }
    }
  }
}

function mouthRocks(batch, track, k, levelAt, toward, rand) {
  const i = track.wrap(k);
  for (let j = 0; j <= CAVE_STEPS; j += 1) {
    for (let ring = 0; ring < 2; ring++) {
      if (rand() < 0.25) continue;
      const p = tubePoint(track, k, j, levelAt, 1.2 + ring * 3 + rand() * 1.5);
      const size = 1.8 + rand() * 2.4 + ring * 0.8;
      const along = toward * (rand() * 2.5 - 0.5);
      batch.add(CAVE_KEYS[Math.floor(rand() * 3)], ROCK, mat(p.x + track.tx[i] * along, p.y, p.z + track.tz[i] * along, size, size * (0.7 + rand() * 0.5), size, rand() * 6, rand() * 6, rand() * 6));
    }
    if (j > 6 && j < CAVE_STEPS - 6 && rand() < 0.45) {
      const p = tubePoint(track, k, j, levelAt, 0.5);
      vine(batch, p.clone().add(new THREE.Vector3(track.tx[i] * toward * 1.2, 0, track.tz[i] * toward * 1.2)), 2 + rand() * 6, rand, new THREE.Vector3((rand() - 0.5) * 0.8, 0, (rand() - 0.5) * 0.8));
    }
  }
}

export function buildShell(track, from, to) {
  const positions = [];
  const hw = track.halfWidth + 10;
  const corner = (k, lat, y) => {
    const i = track.wrap(k);
    return [track.px[i] + track.nx[i] * lat, y, track.pz[i] + track.nz[i] * lat];
  };
  const lowAt = lowLevel(track);
  for (let k = from; k < to; k++) {
    const lid0 = highLevel(track, k * track.spacing) + LID;
    const lid1 = highLevel(track, (k + 1) * track.spacing) + LID;
    const base0 = lowAt(k * track.spacing) + ARCH_FLOOR - 2;
    const base1 = lowAt((k + 1) * track.spacing) + ARCH_FLOOR - 2;
    for (const side of [-1, 1]) {
      const a = corner(k, side * hw, base0);
      const b = corner(k + 1, side * hw, base1);
      const c = corner(k, side * hw, lid0);
      const d = corner(k + 1, side * hw, lid1);
      positions.push(...a, ...b, ...c, ...c, ...b, ...d);
    }
    const a = corner(k, -hw, lid0);
    const b = corner(k + 1, -hw, lid1);
    const c = corner(k, hw, lid0);
    const d = corner(k + 1, hw, lid1);
    positions.push(...a, ...b, ...c, ...c, ...b, ...d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, toon(0x8b7d6e, { side: THREE.DoubleSide }));
}

let rockMap = null;
function rockTexture() {
  if (rockMap) return rockMap.clone();
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const rand = mulberry32(99);
  g.fillStyle = '#6b5c4c';
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; ) {
    const h = 8 + rand() * 22;
    const tone = 80 + rand() * 40;
    g.fillStyle = `rgb(${tone + 14},${tone},${tone - 14})`;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 256; x += 16) g.lineTo(x, y + Math.sin(x * 0.05 + y) * 3);
    for (let x = 256; x >= 0; x -= 16) g.lineTo(x, y + h + Math.sin(x * 0.04 + y * 2) * 3);
    g.fill();
    g.strokeStyle = 'rgba(40,32,26,0.6)';
    g.lineWidth = 1.5;
    g.stroke();
    y += h;
  }
  for (let k = 0; k < 40; k++) {
    let x = rand() * 256;
    let y = rand() * 256;
    g.strokeStyle = `rgba(35,28,22,${0.4 + rand() * 0.4})`;
    g.lineWidth = 1 + rand() * 1.5;
    g.beginPath();
    g.moveTo(x, y);
    for (let n = 0; n < 4; n++) {
      x += (rand() - 0.5) * 18;
      y += 4 + rand() * 12;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  for (let k = 0; k < 60; k++) {
    g.fillStyle = `rgba(${150 + rand() * 40},${140 + rand() * 30},${120 + rand() * 30},0.35)`;
    g.fillRect(rand() * 256, rand() * 256, 2 + rand() * 6, 1 + rand() * 3);
  }
  for (let k = 0; k < 26; k++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 6 + rand() * 18;
    const moss = g.createRadialGradient(x, y, 0, x, y, r);
    moss.addColorStop(0, 'rgba(80,140,58,0.9)');
    moss.addColorStop(1, 'rgba(80,140,58,0)');
    g.fillStyle = moss;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  rockMap = new THREE.CanvasTexture(c);
  rockMap.colorSpace = THREE.SRGBColorSpace;
  rockMap.wrapS = rockMap.wrapT = THREE.RepeatWrapping;
  return rockMap.clone();
}

function cliffDetails(batch, track, k, levelAt, top, rand) {
  const i = track.wrap(k);
  const base = levelAt(k * track.spacing);
  const hw = track.halfWidth + 14;
  const at = (lat, y, out) => new THREE.Vector3(track.px[i] + track.nx[i] * lat - track.tx[i] * out, y, track.pz[i] + track.nz[i] * lat - track.tz[i] * out);
  for (const ledgeY of [base + ARCH_TOP + 6, base + ARCH_TOP + 15, base + ARCH_TOP + 26, top - 6]) {
    for (let lat = -hw + 2; lat < hw - 1; lat += 3 + rand() * 3) {
      if (rand() < 0.3) continue;
      const p = at(lat, ledgeY + (rand() - 0.5) * 2, 0.6);
      const s = 1.2 + rand() * 1.6;
      batch.add(CAVE_KEYS[Math.floor(rand() * 3)], STONES[Math.floor(rand() * STONES.length)], mat(p.x, p.y, p.z, s * 1.6, s * 0.55, s, rand() * 0.3, rand() * 6, rand() * 0.3));
      if (rand() < 0.45) addFern(batch, p.x, p.y + s * 0.3, p.z, rand);
      else if (rand() < 0.5) batch.add('moss', ROCK, mat(p.x, p.y + s * 0.35, p.z, s * 1.1, s * 0.25, s * 0.8));
    }
  }
  for (let lat = -hw + 1; lat < hw; lat += 1.6 + rand() * 2) {
    const p = at(lat, top - 1, 1);
    vine(batch, p, 6 + rand() * 20, rand, new THREE.Vector3((rand() - 0.5) * 0.6, 0, -0.6 - rand() * 0.8).applyAxisAngle(new THREE.Vector3(0, 1, 0), 0));
  }
  for (let lat = -hw; lat < hw; lat += 4 + rand() * 4) {
    const p = at(lat, top + 0.5, 1.5);
    const s = 2 + rand() * 2.5;
    batch.add(rand() < 0.5 ? 'leaf' : 'leafDark', ROCK, mat(p.x, p.y, p.z, s * 1.4, s * 0.8, s, rand(), rand() * 6, rand()));
  }
}

function slopeDetails(batch, track, k, ground, rand) {
  const hw = track.halfWidth;
  for (let n = 0; n < 260; n++) {
    const along = -(rand() * 60);
    const idx = track.wrap(k + Math.round(along / track.spacing));
    const side = rand() < 0.5 ? -1 : 1;
    const lat = hw + 8 + rand() * 34;
    const p = track.point(idx, side * lat);
    if (tikiHollows.some((h) => Math.hypot(p.x - h.x, p.z - h.z) < h.r * 1.1)) continue;
    const y = ground(p.x, p.z);
    const e = 1.5;
    const slope = Math.hypot(ground(p.x + e, p.z) - ground(p.x - e, p.z), ground(p.x, p.z + e) - ground(p.x, p.z - e)) / (2 * e);
    const roll = rand();
    if (slope > 0.9 && roll < 0.55) {
      const sz = 1.2 + rand() * 2.6;
      batch.add(CAVE_KEYS[Math.floor(rand() * 3)], STONES[Math.floor(rand() * STONES.length)], mat(p.x, y - sz * 0.25, p.z, sz * 1.5, sz * 0.7, sz, rand() * 0.4, rand() * 6, rand() * 0.4));
      if (rand() < 0.4) batch.add('moss', ROCK, mat(p.x, y + sz * 0.2, p.z, sz * 1.1, sz * 0.22, sz * 0.8, 0, rand() * 6, 0));
    } else if (roll < 0.75) {
      addFern(batch, p.x, y - 0.2, p.z, rand);
    } else if (roll < 0.88 && slope > 0.6) {
      vine(batch, new THREE.Vector3(p.x, y + 0.5, p.z), 3 + rand() * 7, rand, new THREE.Vector3((rand() - 0.5) * 0.6, 0, (rand() - 0.5) * 0.6));
    } else {
      batch.add(rand() < 0.5 ? 'leaf' : 'leafDark', ROCK, mat(p.x, y + 0.4, p.z, 1.6 + rand() * 1.6, 1 + rand(), 1.6 + rand() * 1.6, rand(), rand() * 6, rand()));
    }
  }
}

export function buildMouth(track, k, levelAt, top, tint = 0xffffff, texture = null) {
  const hw = track.halfWidth + 14;
  const i = track.wrap(k);
  const base = levelAt(k * track.spacing);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, base + ARCH_FLOOR - 2);
  shape.lineTo(hw, base + ARCH_FLOOR - 2);
  shape.lineTo(hw, top);
  shape.lineTo(-hw, top);
  shape.closePath();
  const hole = new THREE.Path();
  for (let j = 0; j <= CAVE_STEPS; j++) {
    const { lat, up } = profile(k, j);
    if (j === 0) hole.moveTo(lat, base + up);
    else hole.lineTo(lat, base + up);
  }
  shape.holes.push(hole);
  const geometry = new THREE.ShapeGeometry(shape);
  const map = texture ?? rockTexture();
  map.repeat.set(1 / 26, 1 / 26);
  const mesh = new THREE.Mesh(geometry, toon(tint, { side: THREE.DoubleSide, map }));
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(track.nx[i], 0, track.nz[i]),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(track.tx[i], 0, track.tz[i]),
  );
  mesh.applyMatrix4(basis);
  mesh.position.set(track.px[i], 0, track.pz[i]);
  return mesh;
}

export function buildCap(track, k, levelAt, color, along = 0) {
  const i = track.wrap(k + along);
  const w = track.halfWidth + 8;
  const geometry = new THREE.PlaneGeometry(w * 2, ARCH_TOP - ARCH_FLOOR + 2);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false }));
  mesh.position.set(track.px[i], levelAt(k * track.spacing) + (ARCH_TOP + ARCH_FLOOR) / 2, track.pz[i]);
  mesh.rotation.y = track.heading(i);
  return mesh;
}


export const TORCH_EVERY = 10;
const TORCH_REACH = 15;
const FLAME = new THREE.ConeGeometry(0.55, 1.7, 7).translate(0, 0.75, 0);
const FLAME_CORE = new THREE.ConeGeometry(0.3, 1.1, 6).translate(0, 0.5, 0);
const STICK = new THREE.CylinderGeometry(0.16, 0.22, 2.4, 6);
const CUP = new THREE.CylinderGeometry(0.62, 0.36, 0.7, 8);

export function torchLight(p, torches) {
  let light = 0;
  for (const t of torches) {
    const d = p.distanceTo(t.tip);
    if (d < TORCH_REACH) light += (1 - d / TORCH_REACH) ** 2;
  }
  return light;
}

export function caveTorches(track, from, to, levelAt) {
  const torches = [];
  for (let k = from + 6; k < to - 3; k++) {
    if ((k - from - 6) % TORCH_EVERY !== 0) continue;
    const side = Math.floor((k - from) / TORCH_EVERY) % 2;
    const wall = tubePoint(track, k, side ? CAVE_STEPS - 5 : 5, levelAt, -0.4);
    const i = track.wrap(k);
    const inward = new THREE.Vector3(track.px[i] - wall.x, 0, track.pz[i] - wall.z).normalize();
    torches.push(torchAt(wall, inward, 1.3));
  }
  return torches;
}

export function torchAt(wall, inward, size) {
  const dir = inward.clone().multiplyScalar(0.8).add(new THREE.Vector3(0, 1, 0)).normalize();
  const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const mid = wall.clone().addScaledVector(dir, 1.2 * size);
  const cup = wall.clone().addScaledVector(dir, 2.5 * size);
  const tip = cup.clone().add(new THREE.Vector3(0, 0.3 * size, 0));
  const one = new THREE.Vector3(size, size, size);
  return {
    tip,
    size,
    stick: new THREE.Matrix4().compose(mid, tilt, one),
    cup: new THREE.Matrix4().compose(cup, tilt, one),
  };
}

let glowTexture;
function glowSprite() {
  if (!glowTexture) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,220,150,1)');
    grad.addColorStop(0.35, 'rgba(255,150,60,0.45)');
    grad.addColorStop(1, 'rgba(255,120,40,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    glowTexture = new THREE.CanvasTexture(c);
  }
  return glowTexture;
}

export function buildTorches(batch, torches) {
  for (const t of torches) {
    if (t.bare) continue;
    batch.add('torchWood', STICK, t.stick);
    batch.add('torchIron', CUP, t.cup);
  }
  const outer = new THREE.InstancedMesh(FLAME, glow(0xff7a1a), torches.length);
  const inner = new THREE.InstancedMesh(FLAME_CORE, glow(0xffe36b), torches.length);
  const glowPoints = new THREE.BufferGeometry().setFromPoints(torches.map((t) => t.tip.clone().add(new THREE.Vector3(0, 0.8 * t.size, 0))));
  const halo = new THREE.Points(
    glowPoints,
    new THREE.PointsMaterial({ map: glowSprite(), size: 14, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  const group = new THREE.Group();
  group.add(outer, inner, halo);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  group.userData.update = (time) => {
    torches.forEach((t, n) => {
      const flick = 1 + 0.22 * Math.sin(time * 13 + n * 1.7) + 0.12 * Math.sin(time * 23 + n * 3.1);
      const w = t.size * (1 + 0.08 * Math.sin(time * 17 + n));
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.12 * Math.sin(time * 7 + n * 2.3));
      outer.setMatrixAt(n, m.compose(t.tip, q, sc.set(w, t.size * flick, w)));
      inner.setMatrixAt(n, m.compose(t.tip, q, sc.set(w, t.size * (0.85 + 0.3 * (flick - 1) + 0.1), w)));
    });
    outer.instanceMatrix.needsUpdate = true;
    inner.instanceMatrix.needsUpdate = true;
  };
  group.userData.update(0);
  return group;
}


const HEAD = new THREE.LatheGeometry(
  [[0.01, 0], [0.86, 0.04], [0.98, 0.25], [1.0, 0.55], [0.96, 0.8], [0.82, 0.95], [0.5, 1.02], [0.01, 1.03]].map(([r, y]) => new THREE.Vector2(r, y)),
  28,
);
const RING = new THREE.TorusGeometry(1, 0.22, 8, 24);
const SOFT = new THREE.SphereGeometry(1, 16, 12);
// Carved panels face local +Z. Build mirrored outlines explicitly so both
// halves keep outward normals when the batch bakes their transforms.
function carving(points, depth = 0.18, bevel = 0.045) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, {
    depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1,
  });
}

const plume = carving([[-0.22,0],[-0.75,2],[-0.38,1.9],[-0.76,2.4],[-0.61,3.8],[0,5],
  [0.61,3.8],[0.72,2.9],[0.4,2.6],[0.73,2.7],[0.62,1.7],[0.2,0]]);
const plumeTip = carving([[-0.59,3.8],[0,5],[0.59,3.8],[0,3.35]], 0.04, 0.015);
const quill = carving([[-0.09,0],[0,3.95],[0.09,0]], 0.05, 0.01);
const diamond = carving([[0,-1],[1,0],[0,1],[-1,0]]);
const tooth = carving([[-0.21,0],[-0.17,0.44],[0.15,0.44],[0.21,0]], 0.21);
const TIKI_SCALE = 3;
const TIKI_PERCH = 3;

export function tikiHead(batch, x, y, z, yaw, rand, { snarl, crown }) {
  const put = frame(batch, x, y, z, yaw, 0, 0, TIKI_SCALE);
  const V = (a, b, c) => new THREE.Vector3(a, b, c);
  const [paint, accent] = crown;
  put('tikiWood', HEAD, 0, -1.2, 0, 3.3, 10.4, 2.9);
  for (const yy of [0.2, 8.4]) put('tikiDark', RING, 0, yy, 0.05, 3.2, 2.85, 1.1, Math.PI / 2, 0, 0);
  for (const yy of [7.95, 8.88]) put('paintYellow', RING, 0, yy, 0, 3.45, 3.04, 0.52, Math.PI / 2);
  for (let k = -6; k <= 6; k++) {
    const a = k * 0.27;
    put(k % 2 ? paint : 'tooth', diamond, Math.sin(a) * 3.9, 8.42, Math.cos(a) * 3.49 + 0.06, 0.45, 0.39, 0.6, 0, a);
  }

  // Recessed jaw, with the lower row lifted on the closed-mouth guardian.
  const floor = snarl ? 0.86 : 1.14;
  const jaw = [[-2.56,2.55],[-1.88,3.25],[1.88,3.25],[2.56,2.55],[2.22,floor+0.38],
    [1.54,floor],[-1.54,floor],[-2.22,floor+0.38]];
  put('tikiDark', carving(jaw, 0.48, 0.26), 0, -0.31, 2.4, 1.09, 1.13, 1);
  put(paint, carving(jaw, 0.22, 0.14), 0, -0.16, 2.94, 1.04, 1.07, 1);
  put('mouth', carving(jaw), 0, 0, 3.13, 1, 1, 1);
  for (let k = -2; k <= 2; k++) {
    put('tooth', tooth, k * 0.52, 3.21, 3.57, 1, 1.25 - 0.12 * Math.abs(k), 1, Math.PI, 0, 0);
    put('tooth', tooth, k * 0.52, floor, 3.35, 1, 0.76 + 0.1 * Math.abs(k), 1);
  }
  for (const s of [-1, 1]) {
    const panel = (key, points, front, depth = 0.3, bevel = 0.06) =>
      put(key, carving(points.map(([u, v]) => [s * u, v]), depth, bevel), 0, 0, front - depth, 1, 1, 1);
    put('tikiDark', SOFT, s * 3.2, 5, 0.72, 0.95, 1.75, 0.92);
    for (const [radius, key, dz] of [[0.86, 'paintYellow', 1.4], [0.54, paint, 1.6]]) {
      put(key, RING, s * 3.34, 5.2, dz, radius, radius, 0.9, 0, s * 0.48);
    }
    put('paintYellow', RING, s * 3.48, 3.35, 1.22, 0.49, 0.81, 0.66);
    put('mouth', SOFT, s * 1.35, 5.45, 2.68, 1.37, 0.93, 0.58, 0, 0, s * 0.32);
    put('tikiDark', RING, s * 1.35, 5.45, 2.81, 1.21, 0.9, 1.1, 0, 0, s * 0.32);
    panel('tikiLight', [[0.8,4.52],[2,4.64],[3,5.25],[2.72,3.43],[2.25,3.12],[1.3,3.45]], 3, 1.15);
    for (let n = 0; n < 2; n++) {
      const u = 1.35 + n * 0.55;
      panel(paint, [[u,4.28],[u+0.36,4.4],[u+0.13,3.54]], 3.09, 0.08, 0.02);
    }
    panel('tikiDark', [[0.06,5.88],[0.06,6.65],[2.2,7.53],[3.22,7.24],[2.56,6.4],[0.6,5.65]], 3.44, 1.65, 0.12);
    panel('tikiLight', [[0.22,6.59],[2.22,7.39],[2.92,7.18],[2.31,7.08],[0.22,6.22]], 3.61);
    panel(paint, [[0.44,6.06],[2.37,6.86],[2.69,6.97],[2.41,6.63]], 3.61, 0.12, 0.025);
    panel('tooth', [[1.36,3.17],[1.97,3.13],[1.88,2.43],[1.53,snarl ? 1.7 : 2.02],[1.57,2.53]], 3.71);
    panel('tooth', [[1.45,floor],[1.92,floor+0.23],[2.05,floor+0.98]], 3.62);
  }
  put('paintYellow', diamond, 0, 7.31, 3.47, 0.7, 0.88, 1);
  put(paint, diamond, 0, 7.31, 3.75, 0.42, 0.56, 1);
  put('tikiWood', carving([[-0.23,6.08],[-0.49,4.74],[-1,4.17],[-0.96,3.72],[0,3.46],
    [0.96,3.72],[1,4.17],[0.49,4.74],[0.23,6.08]], 1.14, 0.14), 0, 0, 2.82, 1, 1, 1);
  put('tikiLight', diamond, 0, 4.93, 4.09, 0.31, 1.22, 1.2);
  for (const s of [-1, 1]) put('mouth', SOFT, s * 0.61, 3.89, 4.1, 0.29, 0.13, 0.07, 0, 0, s * 0.32);

  for (let k = -5; k <= 5; k++) {
    const a = k * 0.23;
    const length = (3 + Math.cos(a) * 2.2 + rand() * 0.8) * (k % 2 ? 0.82 : 1);
    const layer = (key, geo, offset) => put(key, geo, Math.sin(a) * 2.45, 8.65,
      Math.cos(a) * 1.65 + offset + (k % 2 ? 0.4 : 0), 1, length / 5, 1, -0.12, 0, -a);
    layer(k % 2 ? accent : paint, plume, 0);
    layer(k % 2 ? paint : 'paintYellow', plumeTip, 0.24);
    layer('tooth', quill, 0.32);
  }
  for (let k = 0; k < 6; k++) put('moss', SOFT, (rand() - 0.5) * 5, 9 + rand() * 0.4, (rand() - 0.5) * 3, 0.9 + rand() * 0.6, 0.35, 0.8);
  for (let k = 0; k < 5; k++) put('moss', SOFT, (rand() < 0.5 ? -1 : 1) * (2.6 + rand() * 0.5), 1 + rand() * 6, (rand() - 0.2) * 2, 0.5, 0.9 + rand(), 0.4);
  const world = (v) => v.multiplyScalar(TIKI_SCALE).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(new THREE.Vector3(x, y, z));
  return { eyes: [world(V(-1.3, 5.45, 3.26)), world(V(1.3, 5.45, 3.26))], mouth: world(V(0, 1.2, 3.5)) };
}

function buildTikis(track, k, levelAt, batch, rand, ground) {
  const i = track.wrap(k);
  const eyes = new THREE.Group();
  const eyeMat = glow(0xff3b1f);
  const coreMat = glow(0xffd36b);
  const torches = [];
  const blobs = [];
  for (const side of [-1, 1]) {
    const ahead = track.wrap(i - Math.round(14 / track.spacing));
    const lat = track.hw[ahead] + 9.5;
    const p = track.point(ahead, side * lat);
    const level = levelAt(k * track.spacing);
    const y = level - 1;
    blobs.push({ x: p.x, z: p.z, rx: 10, rz: 10, rot: 0 });
    const center = track.point(ahead - Math.round(30 / track.spacing), 0);
    const yaw = Math.atan2(center.x - p.x, center.z - p.z);
    for (let n = 0; n < 14; n++) {
      const a = (n / 14) * Math.PI * 2;
      const r = 9.5 + rand() * 2.5;
      const s = 1.6 + rand() * 2.2;
      batch.add(n % 3 ? 'caveRock' : 'caveRockDark', STONES[n % STONES.length], mat(p.x + Math.cos(a) * r, y + 0.6, p.z + Math.sin(a) * r, s, s * 0.6, s, rand(), rand() * 6, rand()));
      if (n % 3 === 0) addFern(batch, p.x + Math.cos(a) * r, y + s * 0.6, p.z + Math.sin(a) * r, rand);
    }
    const head = tikiHead(batch, p.x, y + TIKI_PERCH, p.z, yaw, rand, side < 0 ? { snarl: true, crown: ['paintRed', 'paintYellow'] } : { snarl: false, crown: ['paintTeal', 'paintRed'] });
    for (const at of head.eyes) {
      const ball = new THREE.Mesh(SOFT, eyeMat);
      ball.position.copy(at);
      ball.scale.set(0.75 * TIKI_SCALE, 0.45 * TIKI_SCALE, 0.12 * TIKI_SCALE);
      ball.rotation.order = 'YXZ';
      ball.rotation.z = (at === head.eyes[0] ? -1 : 1) * 0.3;
      ball.rotation.y = yaw;
      const core = new THREE.Mesh(SOFT, coreMat);
      core.position.copy(at).add(new THREE.Vector3(Math.sin(yaw) * 0.3, 0, Math.cos(yaw) * 0.3));
      core.scale.set(0.28 * TIKI_SCALE, 0.22 * TIKI_SCALE, 0.08 * TIKI_SCALE);
      core.rotation.y = yaw;
      eyes.add(ball, core);
    }
    for (const dx of [-2.6, -0.9, 0.9, 2.6]) {
      const tip = head.mouth.clone().add(new THREE.Vector3(Math.cos(yaw) * dx, 0, -Math.sin(yaw) * dx));
      torches.push({ tip, size: 1.9, bare: true });
    }
  }
  return { eyes, torches, blobs };
}

const BAMBOO = new THREE.CylinderGeometry(1, 1.1, 1, 8);
const BOX = new THREE.BoxGeometry(1, 1, 1);

function buildTunnel(track, ground) {
  const { river, spacing } = track;
  const kIn = Math.round(river.tunnelIn / spacing);
  const kOut = Math.round(river.tunnelOut / spacing);
  const kSeam = Math.round(river.seam / spacing);
  const low = lowLevel(track);
  const high = copyLevel(track);
  const group = new THREE.Group();
  const lowTorches = caveTorches(track, kIn, kOut, low);
  const highFrom = kSeam - GHOST;
  const highOnly = caveTorches(track, kIn, kOut, high).filter((_, n) => kIn + 6 + n * TORCH_EVERY >= highFrom);
  group.add(buildTube(track, kIn, kOut, low, [kIn, kOut], lowTorches));
  group.add(buildTube(track, highFrom, kOut, high, [kIn, kOut], highOnly));
  const batch = new Batcher();
  caveDetails(batch, track, kIn, kOut, low);
  caveDetails(batch, track, highFrom, kOut, high);
  const rand = mulberry32(4411);
  const face = buildTikis(track, kIn, low, batch, rand, ground);
  cliffDetails(batch, track, kIn, low, highLevel(track, river.tunnelIn) + LID, rand);
  slopeDetails(batch, track, kIn, ground, rand);
  mouthRocks(batch, track, kIn, low, -1, rand);
  mouthRocks(batch, track, kOut, high, 1, rand);
  const torches = [...lowTorches, ...highOnly, ...face.torches];
  const flames = buildTorches(batch, torches);
  group.add(flames, face.eyes);
  group.userData.blobs = face.blobs;
  group.userData.torches = flames;
  const details = new THREE.Group();
  group.userData.chunks = batch.build(details, 0.08, JUNGLE_COLORS);
  group.add(details);
  group.add(buildShell(track, kIn, kOut));
  group.add(buildMouth(track, kIn, low, highLevel(track, river.tunnelIn) + LID));
  group.add(buildMouth(track, kOut, high, highLevel(track, river.tunnelOut) + LID));
  group.add(buildCap(track, kOut, low, 0xdff7ec, 3));
  group.add(buildCap(track, kSeam - GHOST, high, 0x15110d));
  return group;
}

const FALL_VERT = /* glsl */ `
  varying vec2 vUv;
  #include <common>
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FALL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uAlpha;
  varying vec2 vUv;
  #include <common>
  #include <fog_pars_fragment>
  void main() {
    float col = floor(vUv.x * 46.0);
    float r = fract(sin(col * 12.9898) * 43758.5453);
    float flow = fract(vUv.y * 2.5 - uTime * (1.2 + r * 0.8) + r);
    float streak = smoothstep(0.5, 0.56, flow) * (1.0 - smoothstep(0.8, 0.9, flow));
    vec3 base = mix(vec3(0.42, 0.86, 0.84), vec3(0.75, 0.96, 0.95), vUv.y);
    vec3 color = mix(base, vec3(1.0), streak * 0.75 + smoothstep(0.82, 1.0, vUv.y) * 0.7 + smoothstep(0.08, 0.0, vUv.y) * 0.5);
    gl_FragColor = vec4(color, mix(uAlpha, 1.0, streak));
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export function fallMaterial(alpha = 1) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uAlpha: { value: alpha } }]),
    vertexShader: FALL_VERT,
    fragmentShader: FALL_FRAG,
    side: THREE.DoubleSide,
    transparent: alpha < 1,
    depthWrite: alpha >= 1,
    fog: true,
  });
}

export function buildCurtain(track, k, levelAt) {
  const i = track.wrap(k);
  const base = levelAt(k * track.spacing);
  const hw = CAVE_HALF + 6;
  const top = LID + 2;
  const cols = 28;
  const rows = 16;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let r = 0; r <= rows; r++) {
    const u = r / rows;
    const along = -1 + 3.5 * Math.sqrt(u);
    const y = base - 0.4 + top * (1 - u);
    for (let c = 0; c <= cols; c++) {
      const lat = -hw + (2 * hw * c) / cols;
      positions.push(track.px[i] + track.tx[i] * along + track.nx[i] * lat, y, track.pz[i] + track.tz[i] * along + track.nz[i] * lat);
      uvs.push(c / cols, u);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      indices.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const material = fallMaterial(0.88);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 4;
  return { mesh, material, base: { x: track.px[i] + track.tx[i] * 2.5, y: base, z: track.pz[i] + track.tz[i] * 2.5, nx: track.nx[i], nz: track.nz[i], hw: CAVE_HALF } };
}

export function buildFalls(track, drop) {
  const s = drop.s;
  const i = Math.floor(s / track.spacing);
  const px = track.px[i], pz = track.pz[i], tx = track.tx[i], tz = track.tz[i], nx = track.nx[i], nz = track.nz[i];
  const height = drop.height;
  const bottom = track.level(s + 1);
  const hw = track.halfWidth + 8;
  const cols = 24;
  const rows = 14;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let r = 0; r <= rows; r++) {
    const u = r / rows;
    const along = 1 + (height > 8 ? 9 : 3) * Math.sqrt(u);
    const y = bottom + height * (1 - u) + 0.3 * (1 - u);
    for (let c = 0; c <= cols; c++) {
      const lat = -hw + (2 * hw * c) / cols;
      positions.push(px + tx * along + nx * lat, y, pz + tz * along + nz * lat);
      uvs.push(c / cols, u);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      indices.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const material = fallMaterial();
  const mesh = new THREE.Mesh(geometry, material);
  return { mesh, material, base: { x: px + tx * 10, y: bottom, z: pz + tz * 10, nx, nz, hw: track.halfWidth }, big: height > 8, lip: { i, top: bottom + height } };
}

const CANOPY = new THREE.IcosahedronGeometry(1, 1);
const LIMB = new THREE.CylinderGeometry(0.55, 1, 1, 7).translate(0, 0.5, 0);
const LEAF = new THREE.SphereGeometry(1, 8, 4).scale(0.5, 0.07, 1.25).translate(0, 0, 1.2);
const STEM = new THREE.CylinderGeometry(0.06, 0.09, 1, 5).translate(0, 0.5, 0);
const UP = new THREE.Vector3(0, 1, 0);

const tilted = (x, y, z, sx, sy, sz, pitch, yaw) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')), new THREE.Vector3(sx, sy, sz));

const canopyKey = (rand) => ['leaf', 'leafLight', 'leafDark', 'leafTeal', 'leaf', 'leafLime'][Math.floor(rand() * 6)];

function limb(batch, key, from, to, radius) {
  const dir = to.clone().sub(from);
  const len = dir.length();
  const m = new THREE.Matrix4().compose(from, new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()), new THREE.Vector3(radius, len, radius));
  batch.add(key, LIMB, m);
}

function clump(batch, c, size, rand, flat = 0.5) {
  const key = canopyKey(rand);
  const lumps = 4 + Math.floor(rand() * 3);
  for (let i = 0; i < lumps; i++) {
    const a = (i / lumps) * Math.PI * 2 + rand();
    const off = i === 0 ? 0 : size * (0.45 + rand() * 0.35);
    const r = size * (i === 0 ? 0.8 : 0.45 + rand() * 0.25);
    const drop = i === 0 ? size * 0.15 : -size * 0.1 * rand();
    batch.add(rand() < 0.75 ? key : canopyKey(rand), CANOPY, mat(c.x + Math.cos(a) * off, c.y + drop, c.z + Math.sin(a) * off, r, r * flat, r, 0, rand() * 6, 0));
  }
}

function vine(batch, top, length, rand, sway) {
  const pts = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    pts.push(new THREE.Vector3(top.x + sway.x * t * t, top.y - length * t, top.z + sway.z * t * t));
  }
  batch.add('vine', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, 0.07 + rand() * 0.05, 4));
  for (let i = 1; i < 5; i++) {
    if (rand() < 0.4) continue;
    const p = pts[i];
    batch.add(rand() < 0.5 ? 'leaf' : 'leafLight', LEAF, tilted(p.x, p.y, p.z, 0.45, 0.45, 0.45, 0.6 + rand() * 0.6, rand() * 6));
  }
}

function liana(batch, from, ground, rand) {
  const mid = from.clone().lerp(ground, 0.5);
  mid.y -= from.distanceTo(ground) * 0.25;
  const curve = new THREE.QuadraticBezierCurve3(from, mid, ground);
  batch.add('vine', new THREE.TubeGeometry(curve, 10, 0.12 + rand() * 0.06, 4));
}

function epiphyte(batch, p, rand) {
  const leaves = 4 + Math.floor(rand() * 3);
  for (let i = 0; i < leaves; i++) {
    batch.add(rand() < 0.5 ? 'banana' : 'leafLime', LEAF, tilted(p.x, p.y, p.z, 0.55, 0.55, 0.55, -0.5 - rand() * 0.5, (i / leaves) * Math.PI * 2 + rand()));
  }
}

function tree(batch, x, y, z, rand, { height, girth, river, reach, branches, layers }) {
  const lean = 0.06 + rand() * 0.12;
  const toward = river && rand() < 0.75 ? Math.atan2(river.z, river.x) + (rand() - 0.5) * 0.8 : rand() * Math.PI * 2;
  const bend = new THREE.Vector3(Math.cos(toward), 0, Math.sin(toward));
  const barkKey = ['bark', 'barkLight', 'barkPale'][Math.floor(rand() * 3)];
  const trunk = [];
  const segs = 4;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    trunk.push(new THREE.Vector3(x + bend.x * height * lean * t * t + (rand() - 0.5) * 0.6 * t, y - 1 + height * t, z + bend.z * height * lean * t * t + (rand() - 0.5) * 0.6 * t));
  }
  for (let i = 0; i < segs; i++) limb(batch, barkKey, trunk[i], trunk[i + 1].clone().add(new THREE.Vector3(0, 0.3, 0)), girth * (1 - 0.45 * (i / segs)));
  if (rand() < 0.5) batch.add('moss', CANOPY, mat(trunk[1].x, trunk[1].y + 1, trunk[1].z, girth * 1.05, 1.4, girth * 1.05));
  const top = trunk[segs];
  const ends = [];
  const spin = rand() * Math.PI * 2;
  for (let b = 0; b < branches; b++) {
    const a = spin + (b / branches) * Math.PI * 2 + (rand() - 0.5) * 0.7;
    const len = reach * (0.7 + rand() * 0.5);
    const start = trunk[segs - 1].clone().lerp(top, 0.4 + rand() * 0.6);
    const end = start.clone().add(new THREE.Vector3(Math.cos(a) * len, len * (0.35 + rand() * 0.45), Math.sin(a) * len));
    limb(batch, barkKey, start, end, girth * 0.32);
    ends.push(end);
    if (rand() < 0.35) epiphyte(batch, start.clone().lerp(end, 0.4).add(new THREE.Vector3(0, 0.3, 0)), rand);
  }
  ends.push(top.clone().add(new THREE.Vector3(0, reach * 0.35, 0)));
  for (const e of ends) clump(batch, e, reach * (0.75 + rand() * 0.3), rand, 0.45 + rand() * 0.15);
  for (let l = 1; l < layers; l++) {
    const p = trunk[segs - l - 1];
    const a = rand() * Math.PI * 2;
    const len = reach * 0.6;
    const end = p.clone().add(new THREE.Vector3(Math.cos(a) * len, len * 0.3, Math.sin(a) * len));
    limb(batch, barkKey, p, end, girth * 0.22);
    clump(batch, end, reach * 0.55, rand, 0.5);
  }
  const vines = Math.floor(rand() * (2 + branches));
  for (let v = 0; v < vines; v++) {
    const e = ends[Math.floor(rand() * ends.length)];
    vine(batch, e.clone().add(new THREE.Vector3((rand() - 0.5) * reach, -reach * 0.25, (rand() - 0.5) * reach)), 3 + rand() * height * 0.45, rand, new THREE.Vector3((rand() - 0.5) * 1.5, 0, (rand() - 0.5) * 1.5));
  }
  if (rand() < 0.4) {
    const e = ends[0];
    const a = rand() * Math.PI * 2;
    const d = 4 + rand() * 6;
    liana(batch, e, new THREE.Vector3(x + Math.cos(a) * d, y, z + Math.sin(a) * d), rand);
  }
  return { top, ends };
}

export function addGiant(batch, x, y, z, rand, scale = 1, river = null) {
  const height = (19 + rand() * 12) * scale;
  const girth = 1.05 + rand() * 0.4;
  const fins = 3 + Math.floor(rand() * 2);
  const spin = rand() * Math.PI;
  for (let i = 0; i < fins; i++) {
    const a = spin + (i / fins) * Math.PI * 2;
    batch.add('bark', CONE, mat(x + Math.cos(a) * girth * 0.9, y + 1.2, z + Math.sin(a) * girth * 0.9, 0.22, 3.6, 1.7, 0, -a, 0));
  }
  tree(batch, x, y, z, rand, { height, girth, river, reach: 4.5 + rand() * 2.5, branches: 3 + Math.floor(rand() * 2), layers: 2 });
}

export function addBroadleaf(batch, x, y, z, rand, tall = 1, river = null) {
  const height = (8 + rand() * 7) * tall;
  tree(batch, x, y, z, rand, { height, girth: 0.45 + height * 0.02, river, reach: 2.6 + rand() * 1.8, branches: 2 + Math.floor(rand() * 2), layers: 1 });
}

export function addBanana(batch, x, y, z, rand, big = false) {
  const leaves = 5 + Math.floor(rand() * 4);
  const size = (1.1 + rand() * 1.2) * (big ? 1.8 : 1);
  const stem = (1 + rand() * 1.6) * (big ? 1.4 : 1);
  for (let i = 0; i < leaves; i++) {
    const yaw = (i / leaves) * Math.PI * 2 + rand() * 0.5;
    const pitch = -0.2 - rand() * 0.6;
    const h = stem * (0.6 + rand() * 0.6);
    batch.add('vine', STEM, tilted(x, y, z, 1, h, 1, Math.sin(yaw) * 0.25, 0));
    const key = big ? (rand() < 0.5 ? 'monstera' : 'leafTeal') : rand() < 0.5 ? 'banana' : 'bananaDark';
    batch.add(key, LEAF, tilted(x, y + h, z, size, size, size * (1 + rand() * 0.6), -pitch, yaw));
  }
}




function leafGeometry(width, droop, fold) {
  const steps = 5;
  const pos = [];
  const index = [];
  const rows = [];
  const v = (x, y, z) => {
    pos.push(x, y, z);
    return pos.length / 3 - 1;
  };
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const w = width * Math.sin(Math.PI * Math.pow(t, 0.75)) * (1 - 0.25 * t);
    const y = -droop * t * t;
    const thick = 0.03 + 0.05 * Math.sin(Math.PI * t);
    rows.push({ top: v(0, y, t), bottom: v(0, y - thick, t), left: v(w, y - fold * w, t), right: v(-w, y - fold * w, t) });
  }
  for (let i = 0; i < steps; i++) {
    const a = rows[i];
    const b = rows[i + 1];
    index.push(a.top, a.right, b.top, a.right, b.right, b.top);
    index.push(a.top, b.top, a.left, a.left, b.top, b.left);
    index.push(a.bottom, b.bottom, a.right, a.right, b.bottom, b.right);
    index.push(a.bottom, a.left, b.bottom, a.left, b.left, b.bottom);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const BROAD_LEAF = leafGeometry(0.32, 0.35, 0.35);
const FROND = leafGeometry(0.13, 0.5, 0.2);
const BLADE = leafGeometry(0.06, 0.22, 0.1);
const SHRUB_KEYS = ['leaf', 'leafDark', 'leafTeal', 'monstera', 'leafLight', 'leafDark'];

function leafAt(batch, key, shape, x, y, z, length, up, yaw) {
  batch.add(key, shape, tilted(x, y, z, length, length, length, -up, yaw));
}

export function addBush(batch, x, y, z, rand, out = null) {
  const leaves = 9 + Math.floor(rand() * 7);
  const size = 1.4 + rand() * 1.3;
  const key = SHRUB_KEYS[Math.floor(rand() * SHRUB_KEYS.length)];
  const lean = out ? Math.atan2(out.x, out.z) : 0;
  for (let i = 0; i < leaves; i++) {
    const outward = out && i % 2 === 0;
    const yaw = outward ? lean + (rand() - 0.5) * 1.6 : rand() * Math.PI * 2;
    const up = outward ? 0.05 + rand() * 0.4 : 0.25 + rand() * 0.95;
    const length = size * (outward ? 1.2 + rand() * 0.6 : 0.7 + rand() * 0.6);
    const lift = rand() * size * 0.5;
    leafAt(batch, rand() < 0.8 ? key : SHRUB_KEYS[Math.floor(rand() * SHRUB_KEYS.length)], BROAD_LEAF, x + (rand() - 0.5) * 0.6, y + lift, z + (rand() - 0.5) * 0.6, length * 2.2, up, yaw);
  }
}

function addReeds(batch, x, y, z, rand, out) {
  const blades = 7 + Math.floor(rand() * 6);
  const lean = Math.atan2(out.x, out.z);
  for (let i = 0; i < blades; i++) {
    const yaw = rand() < 0.6 ? lean + (rand() - 0.5) * 1.4 : rand() * Math.PI * 2;
    leafAt(batch, rand() < 0.5 ? 'fern' : 'leafLight', BLADE, x + (rand() - 0.5) * 1, y, z + (rand() - 0.5) * 1, 2.6 + rand() * 2.6, 0.9 + rand() * 0.55, yaw);
  }
}

export function addFern(batch, x, y, z, rand) {
  const fronds = 8 + Math.floor(rand() * 5);
  const size = 2 + rand() * 1.6;
  for (let i = 0; i < fronds; i++) {
    const yaw = (i / fronds) * Math.PI * 2 + rand() * 0.5;
    leafAt(batch, rand() < 0.6 ? 'fern' : 'leafLight', FROND, x, y + 0.2, z, size * (0.8 + rand() * 0.4), 0.45 + rand() * 0.5, yaw);
  }
}

const LOG = new THREE.CylinderGeometry(1, 1, 1, 10);
const LOG_KEYS = ['bark', 'barkLight', 'barkPale'];

function log(batch, key, a, b, r) {
  const span = b.clone().sub(a);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.clone().normalize());
  batch.add(key, LOG, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(r, span.length(), r)));
}

function plate(batch, key, center, xAxis, yAxis, zAxis, w, h, d) {
  const m = new THREE.Matrix4().makeBasis(xAxis.clone().multiplyScalar(w), yAxis.clone().multiplyScalar(h), zAxis.clone().multiplyScalar(d));
  m.setPosition(center);
  batch.add(key, BOX, m);
}

function chevronSign(batch, x, y, z, heading) {
  const facing = new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading));
  const up = new THREE.Vector3(0, 1, 0);
  const toward = new THREE.Vector3().crossVectors(up, facing).normalize();
  const center = new THREE.Vector3(x, y, z);
  const at = (u, v) => center.clone().addScaledVector(toward, u).addScaledVector(up, v).addScaledVector(facing, 0.2);
  plate(batch, 'railDark', center.clone().addScaledVector(facing, -0.1), toward, up, facing, 8.2, 4.6, 0.25);
  plate(batch, 'railYellow', center, toward, up, facing, 7.8, 4.2, 0.25);
  for (const u of [-2.3, 0.2, 2.7]) {
    for (const v of [1, -1]) {
      const dir = toward.clone().multiplyScalar(1.3).addScaledVector(up, -v * 1.75).normalize();
      plate(batch, 'railDark', at(u - 0.65, v * 0.88), dir.clone().cross(facing).normalize(), dir, facing, 0.85, 2.3, 0.1);
    }
  }
  for (const side of [-3, 3]) {
    const base = center.clone().addScaledVector(toward, side).addScaledVector(facing, -0.3);
    plate(batch, 'railDark', base.clone().setY(y - 3.8), new THREE.Vector3(1, 0, 0), up, new THREE.Vector3(0, 0, 1), 0.34, 4.4, 0.34);
  }
}

function buildBlockade(batch, track, rand) {
  const level = track.baseLevel(track.river.land.launch);
  const launch = track.river.land.launch;
  const from = track.wrap(Math.round((launch - 36) / track.spacing));
  const to = track.wrap(Math.round((launch + 33) / track.spacing));
  const pointAt = (i, lat, y) => {
    const p = track.point(i, lat);
    return new THREE.Vector3(p.x, y, p.z);
  };
  let key = 0;
  for (let i = from; i < to; i += 2) {
    const lat = track.hw[i] - 0.5;
    const stripe = key++ % 4 < 2 ? 'paintRed' : 'flowerWhite';
    log(batch, stripe, pointAt(i, lat, level + 0.75), pointAt(i + 2, lat, level + 0.75), 1.15);
    if (i % 3 === 0) log(batch, LOG_KEYS[Math.floor(rand() * 3)], pointAt(i - 3, lat + 3.2, level + 0.5 + rand() * 0.3), pointAt(i + 5, lat + 3 + rand(), level + 0.5 + rand() * 0.3), 0.8 + rand() * 0.4);
    if (i % 24 === 0) {
      const s = 1.6 + rand() * 1.2;
      const p = pointAt(i, lat + 6 + rand() * 4, 0);
      batch.add('rock', ROCK, mat(p.x, level + s * 0.2, p.z, s, s * 0.7, s, rand(), rand(), rand()));
    }
  }
  const facing = track.heading(track.wrap(Math.round((launch - 49) / track.spacing)));
  for (const along of [-23, -6, 10]) {
    const i = track.wrap(Math.round((launch + along) / track.spacing));
    const p = pointAt(i, track.hw[i] + 2.5, 0);
    chevronSign(batch, p.x, level + 6.3, p.z, facing);
  }
}

function dressTrail(batch, under, track, rand, ground, blobs) {
  const { launch, lip } = track.river.land;
  for (let k = 0; k < 150; k++) {
    const s = launch + 45 + rand() * (lip - launch - 60);
    const i = track.wrap(Math.round(s / track.spacing));
    const side = rand() < 0.5 ? -1 : 1;
    const lat = side * track.hw[i] * (0.7 + rand() * 0.3);
    const p = track.point(i, lat);
    const y = track.level(s);
    if (k % 3 === 0) {
      const r = 0.4 + rand() * 1.1;
      batch.add('rock', ROCK, mat(p.x, y + r * 0.25, p.z, r, r * 0.65, r, rand() * 3, rand() * 3, rand() * 3));
    } else if (k % 3 === 1) addReeds(under, p.x, y, p.z, rand, { x: rand() - 0.5, z: rand() - 0.5 });
    else addFern(under, p.x, y, p.z, rand);
  }
  for (let k = 0; k < 9; k++) {
    const s = launch + 150 + ((lip - launch - 190) * k) / 9 + rand() * 12;
    const i = track.wrap(Math.round(s / track.spacing));
    const lat = (k % 2 ? 1 : -1) * track.hw[i] * (0.28 + rand() * 0.42);
    const p = track.point(i, lat);
    const y = track.level(s);
    const r = 2.2 + rand() * 1.6;
    batch.add('rock', ROCK, mat(p.x, y + r * 0.3, p.z, r, r * 0.8, r, rand() * 3, rand() * 3, rand() * 3));
    blobs.push({ x: p.x, z: p.z, rx: r * 0.8, rz: r * 0.8, rot: 0, top: y + r * 0.6, launch: true });
  }
}

function dressFork(batch, under, track, rand, ground, clear) {
  const { samples, halfWidth } = track.river.fork;
  samples.forEach((p, k) => {
    if (k < 8) return;
    for (const side of [-1, 1]) {
      const a = samples[Math.max(0, k - 1)];
      const b = samples[Math.min(samples.length - 1, k + 1)];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = (b.z - a.z) / len;
      const nz = -(b.x - a.x) / len;
      for (let n = 0; n < 3; n++) {
        const lat = side * (halfWidth + 1 + rand() * 13);
        const x = p.x + nx * lat + (rand() - 0.5) * 4;
        const z = p.z + nz * lat + (rand() - 0.5) * 4;
        const y = ground(x, z);
        const roll = rand();
        if (roll < 0.3) addBush(under, x, y - 0.2, z, rand, { x: -side * nx, z: -side * nz });
        else if (roll < 0.55) addBanana(under, x, y - 0.2, z, rand, rand() < 0.4);
        else if (roll < 0.75) addReeds(under, x, y - 0.2, z, rand, { x: -side * nx, z: -side * nz });
        else if (clear(x, z)) addBush(under, x, y - 0.2, z, rand, { x: -side * nx, z: -side * nz });
        else if (roll < 0.92) addBroadleaf(batch, x, y, z, rand, 0.9 + rand() * 0.4);
        else addGiant(batch, x, y, z, rand, 0.9 + rand() * 0.3);
      }
    }
  });
}

function buildLogJam(batch, track, rand) {
  const { launch } = track.river.land;
  const level = track.baseLevel(launch);
  const at = (along, lateral, y) => {
    const idx = track.wrap(Math.round((launch + along) / track.spacing));
    const p = track.point(idx, lateral);
    return new THREE.Vector3(p.x, y, p.z);
  };
  const width = track.halfWidth + 7;
  for (let k = 0; k < 11; k++) {
    const along = -2 + k * 1.5;
    const y = level + 0.1 + k * 0.42;
    log(batch, LOG_KEYS[k % 3], at(along, -width, y), at(along, track.halfWidth + 0.5, y), 0.85);
  }
  for (let k = 0; k < 34; k++) {
    const along = 14 + rand() * 16;
    const lateral = -width + rand() * (width + track.halfWidth - 10);
    const lean = (rand() - 0.5) * 18;
    const y = level + 3 + rand() * 3.5;
    log(batch, LOG_KEYS[k % 3], at(along - lean * 0.3, lateral - 8, y - rand() * 2), at(along + lean * 0.3, lateral + 8, y + rand() * 2), 0.7 + rand() * 0.5);
  }
}

const UNDER_CHUNK = 120;
const DISCARD = { add() {} };
const UNDER_FAR = 300;

export async function createJungle(group, track, fx) {
  const tick = slicer();
  const fog = new THREE.Fog(SKY_GREEN, 130, 560);
  const sky = createSky();
  group.add(sky);
  group.add(new THREE.HemisphereLight(0xeaffea, 0x3c8f6a, 1.4));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
  sun.position.copy(SUN_DIR).multiplyScalar(100);
  group.add(sun);

  const surface = await riverSurface(track, tick);
  tikiHollows.length = 0;
  for (const p of tikiSpots(track)) tikiHollows.push({ x: p.x, z: p.z, r: 16 });
  group.add(await buildTerrain(surface, track, tick));
  await tick();
  const trail = track.river.land ? buildTrail(track) : null;
  if (trail) group.add(trail);
  const water = buildRiver(track);
  group.add(water.mesh);
  const falls = track.river.drops.map((drop) => buildFalls(track, drop));
  for (const f of falls) group.add(f.mesh);
  await tick();
  const tunnel = buildTunnel(track, (x, z) => terrainHeight(surface, track, x, z));
  await tick();
  group.add(tunnel);
  const kExit = Math.round(track.river.tunnelOut / track.spacing);
  const curtains = [buildCurtain(track, kExit, lowLevel(track)), buildCurtain(track, kExit, copyLevel(track))];
  for (const c of curtains) {
    group.add(c.mesh);
    falls.push({ material: c.material, base: c.base, curtain: true });
  }

  const batch = new Batcher();
  const under = new Batcher();

  const rand = mulberry32(7203);
  const hw = track.halfWidth;
  const { minX, maxX, minZ, maxZ } = surface.bounds;
  const flightZone = (x, z) => {
    const land = track.river.land;
    if (!land) return false;
    const { s, edge } = surface.sample(x, z);
    return track.ahead(land.launch - FLIGHT_BEFORE, s) < FLIGHT_SPAN && edge < FLIGHT_CLEAR;
  };
  const inFork = (x, z) => {
    const near = forkAt(track, x, z);
    return !!near && near.dist < hw + 2;
  };
  const steep = (x, z) => {
    const h = terrainHeight(surface, track, x, z);
    return Math.max(
      Math.abs(terrainHeight(surface, track, x + 3, z) - h),
      Math.abs(terrainHeight(surface, track, x, z + 3) - h),
    ) > 2.4;
  };
  const routeSamples = track.total - 2 * track.N;
  const pickIdx = () => {
    const k = Math.floor(rand() * (track.N + routeSamples));
    return k < track.N ? k : 2 * track.N + (k - track.N);
  };
  const bankSpot = (from, to) => {
    const idx = pickIdx();
    const side = rand() < 0.5 ? -1 : 1;
    const i = track.norm(idx);
    const p = track.point(idx, side * (track.hw[i] + from + rand() * (to - from)));
    const { edge, s } = surface.sample(p.x, p.z);
    if (edge < from - 0.5 || tunnelMask(track, s) > 0 || steep(p.x, p.z) || inFork(p.x, p.z)) return null;
    p.river = { x: -side * track.nx[i], z: -side * track.nz[i] };
    return p;
  };
  const place = async (count, from, to, plant, tall = false) => {
    for (let n = 0, tries = 0; n < count && tries < count * 6; tries++) {
      await tick();
      const p = bankSpot(from, to);
      if (!p || (tall && flightZone(p.x, p.z))) continue;
      const sliver = surface.sample(p.x - p.river.x * 8, p.z - p.river.z * 8).edge < 0;
      plant(p.x, terrainHeight(surface, track, p.x, p.z), p.z, p.river, sliver);
      n++;
    }
  };
  const chopper = new Chopper(group);
  batch.chopper = chopper;
  const choppable = (x, y, z, height, radius, build) => build(surface.sample(x, z).edge > 22 ? batch : chopper.plant(batch, { x, z, base: y - 1, height, radius }));
  await place(300, 9, 50, (x, y, z, river) => choppable(x, y, z, 24, 1.7, (b) => addGiant(b, x, y, z, rand, 1, river)), true);
  await place(850, 6, 40, (x, y, z, river) => choppable(x, y, z, 12, 1, (b) => addBroadleaf(b, x, y, z, rand, 0.9 + rand() * 0.5, river)), true);
  await place(500, 6, 45, (x, y, z, river, sliver) => addBanana(sliver ? DISCARD : batch, x, y, z, rand, true));
  await place(180, 5, 30, (x, y, z) => {
    const height = 4 + rand() * 4;
    choppable(x, y, z, height, 0.8, (b) => addPalm(b, x, y - 0.5, z, rand, { height, lean: rand() * 0.2, dir: rand() * Math.PI * 2 }));
  }, true);
  await place(160, 6, 30, (x, y, z) => {
    const height = 11 + rand() * 8;
    choppable(x, y, z, height, 0.9, (b) => addPalm(b, x, y - 0.5, z, rand, { height, lean: rand() * 0.5, dir: rand() * Math.PI * 2 }));
  }, true);
  await place(800, 3, 22, (x, y, z, river, sliver) => addBanana(sliver ? DISCARD : under, x, y, z, rand));
  await place(700, 3.5, 16, (x, y, z, river, sliver) => addBush(sliver ? DISCARD : under, x, y, z, rand));
  await place(400, 5, 30, (x, y, z, river, sliver) => addFern(sliver ? DISCARD : under, x, y, z, rand));
  const riverside = [...Array(track.N).keys(), ...Array.from({ length: routeSamples }, (_, k) => 2 * track.N + k)];
  for (const side of [-1, 1]) {
    for (const k of riverside) {
      if (k % 40 === 0) await tick();
      const i = track.norm(k);
      const out = { x: side * track.nx[i], z: side * track.nz[i] };
      for (let n = 0; n < 2; n++) {
        const edge0 = track.formAt(track.sAt[i]) ? 2.5 : -0.5;
        const lat = side * (track.hw[i] + edge0 + rand() * 4.5);
        const along = (rand() - 0.5) * track.spacing;
        const x = track.px[i] + track.nx[i] * lat + track.tx[i] * along;
        const z = track.pz[i] + track.nz[i] * lat + track.tz[i] * along;
        const { s, edge } = surface.sample(x, z);
        if (inFork(x, z) || tunnelMask(track, s) > 0 || track.river.drops.some((d) => Math.abs(track.ahead(d.s, s) - 2) < 10 || track.ahead(s, d.s) < 6)) continue;
        const ground = Math.max(terrainHeight(surface, track, x, z), track.level(s) - 0.3);
        const roll = rand();
        const sliver = surface.sample(x + out.x * 8, z + out.z * 8).edge < 0;
        const target = edge < -3 || sliver ? DISCARD : under;
        if (roll < 0.45) addBush(target, x, ground - 0.2, z, rand, out);
        else if (roll < 0.75) addReeds(target, x, ground - 0.3, z, rand, out);
        else addBanana(target, x, ground - 0.2, z, rand, rand() < 0.4);
      }
    }
  }
  for (let n = 0, tries = 0; n < 300 && tries < 9000; tries++) {
    await tick();
    const x = minX + rand() * (maxX - minX);
    const z = minZ + rand() * (maxZ - minZ);
    const { dist } = surface.sample(x, z);
    if (dist < hw + 42 || dist > 260 || steep(x, z) || inFork(x, z) || flightZone(x, z)) continue;
    addGiant(batch, x, terrainHeight(surface, track, x, z), z, rand, 1 + rand() * 0.3);
    n++;
  }
  if (track.river.land) {
    const blobs = tunnel.userData.blobs;
    const ground = (x, z) => terrainHeight(surface, track, x, z);
    buildLogJam(batch, track, rand);
    buildBlockade(batch, track, rand);
    dressTrail(batch, under, track, rand, ground, blobs);
    dressFork(batch, under, track, rand, ground, flightZone);
  }
  const big = falls.find((f) => f.big);
  const li = big.lip.i;
  for (const side of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const lat = side * (hw + 2 + k * 3);
      const along = -4 + k * 4;
      const x = track.px[li] + track.nx[li] * lat + track.tx[li] * along;
      const z = track.pz[li] + track.nz[li] * lat + track.tz[li] * along;
      const s = 3 + rand() * 3;
      batch.add('rock', ROCK, mat(x, big.lip.top + s * 0.3 - (along > 2 ? 4 : 0), z, s, s * 0.8, s, rand(), rand(), rand()));
    }
  }
  const scenery = new THREE.Group();
  chopper.finish(JUNGLE_COLORS);
  const chunks = await batch.buildAsync(scenery, 0.1, JUNGLE_COLORS, 110, tick);
  const undergrowth = await under.buildAsync(scenery, 0.1, JUNGLE_COLORS, UNDER_CHUNK, tick);
  group.add(scenery);

  group.add(createArch(track, hw));

  const clouds = [];
  for (let i = 0; i < 12; i++) {
    const cloud = createCloud(rand);
    const a = rand() * Math.PI * 2;
    const d = 150 + rand() * 600;
    cloud.position.set(Math.cos(a) * d, 140 + rand() * 70, Math.sin(a) * d);
    cloud.userData.speed = 2 + rand() * 3;
    clouds.push(cloud);
    group.add(cloud);
  }

  return {
    fog,
    water,
    sun,
    surface,
    shores: tunnel.userData.blobs,
    chopper,
    solid(p) {
      const { s, dist, idx, level } = surface.sample(p.x, p.z);
      const pastExit = track.ahead(track.river.tunnelOut, s);
      if ((track.inTunnel(s) || pastExit < 12) && dist < track.halfWidth + 6) return null;
      if (pastExit < 120 && p.y < level - 12) return null;
      if (track.inTunnel(s)) {
        const i = track.wrap(idx);
        const side = (p.x - track.px[i]) * track.nx[i] + (p.z - track.pz[i]) * track.nz[i] > 0 ? 1 : -1;
        return p.y >= level + ARCH_TOP - 4 ? new THREE.Vector3(0, -1, 0) : new THREE.Vector3(-track.nx[i] * side, 0, -track.nz[i] * side);
      }
      return groundHit((x, z) => terrainHeight(surface, track, x, z), p);
    },
    update(t, dt, camera) {
      water.update(t);
      trail?.userData.update(t);
      cullChunks(chunks, camera, fog.far);
      cullChunks(undergrowth, camera, UNDER_FAR);
      cullChunks(tunnel.userData.chunks, camera, fog.far);
      chopper.update(dt, (f) => {
        const tip = f.pivot.clone().addScaledVector(new THREE.Vector3(-f.axis.z, 0, f.axis.x), f.height * 0.6);
        const ground = terrainHeight(surface, track, tip.x, tip.z);
        if (ground < surface.sample(tip.x, tip.z).level) fx.splash(tip.x, surface.sample(tip.x, tip.z).level + 0.2, tip.z, 1.2);
        for (let k = 0; k < 16; k++) {
          const at = f.pivot.clone().lerp(tip, Math.random());
          fx.puffs.emit(at.x, at.y + 0.5, at.z, (Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4, 0.6 + Math.random() * 0.6, 0.9, k % 2 ? 0x3f9a45 : 0xc9a46b, 3, 1.5, 0);
        }
      });
      tunnel.userData.torches.userData.update(t);
      for (const f of falls) f.material.uniforms.uTime.value = t;
      sky.position.copy(camera.position);
      for (const cloud of clouds) {
        cloud.position.x += cloud.userData.speed * dt;
        if (cloud.position.x > 800) cloud.position.x = -800;
      }
      for (const f of [big, ...falls.filter((x) => x.curtain)]) {
        const spot = f.base;
        for (let i = 0; i < 3; i++) {
          if (Math.random() > dt * (f.curtain ? 18 : 30)) continue;
          const lat = (Math.random() - 0.5) * 2 * (spot.hw + 4);
          fx.mist(spot.x + spot.nx * lat, spot.y + 0.5, spot.z + spot.nz * lat);
        }
      }
    },
  };
}
