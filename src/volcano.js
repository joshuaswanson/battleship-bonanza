import * as THREE from 'three';
import { toon, mulberry32 } from './toon.js';
import { groundHit } from './terrain.js';
import { jungleClump } from './foliage.js';
import { Batcher, cullChunks, slicer, COLORS, mat, ROCK, SPHERE, addPalm, trunkGeometry, createSky, addCumulus, createArch, SUN_DIR } from './world.js';
import { riverSurface, buildFalls, addGiant, addBroadleaf, addBanana, addFern, JUNGLE_COLORS } from './jungle.js';
import { createWaterfalls } from './waterfall.js';
import { PROP_COLORS, cableCar, crystalCluster, doomsdayLaser, monorail, outfallPipe, placeSkull, riverQuays, searchlights, siloGate, skullBanners, sulfurVent } from './volcanoProps.js';
import { createWater } from './water.js';
import { BASE_COLORS, BRIDGES, buildBase } from './volcanoBase.js';
import { noise, seaStrip, smooth } from './mapKit.js';
import { EXACT_NOISE, canyonRock, volcanicGround } from './paintedGround.js';

const SKY = 0xbfe6f0;
const RIM = 92;
const PEAK = 236;
const LAVA_Y = 208;
const PLATEAU = 34;
const ISLAND = { x: 420, z: -20, rx: 830, rz: 1170 };
const CANYON_HALF = 60;
const CANYON_IN = 40;
const CANYON_OUT = 720;
const FIELD_CELL = 14;
const WATER = { deep: 0x0f7fa8, shallow: 0x35d0d4 };
const LAVA_START = 40;
const LAVA_REACH = 46;
const OVERRUN = 330;
const ROCK_GAP = 160;
const MOUTH_ROCKS = 4;
const LAVA_CARVE = 400;
const LAVA_ENTRY = 9;
const LAVA_FLOOR = 0.8;
const FLOW_MARGIN = 14;
const SIDE_FALLS = [[720, 1, false], [1010, -1, false], [1025, 1, true], [1225, -1, true], [1262, 1, false], [1375, -1, false], [1440, 1, true]];
const SPRING = { s: 118, side: 1, scale: 19 };
const BURN_CELL = 14;
const DAY = { top: 0x2f86d8, horizon: SKY, hemiSky: 0xfff0e0, hemiGround: 0x5a6a50, hemi: 1.4, sun: 0xfff0dc, sunPower: 2.6 };
const ASH = { top: 0x2b1c22, horizon: 0xa84e2c, hemiSky: 0xffd9c4, hemiGround: 0x4c2a26, hemi: 1.5, sun: 0xffb98c, sunPower: 2.4 };
const BURNT_BARK = [new THREE.Color(0x151214), new THREE.Color(0x241d1e)];
const PALETTE = {
  ...COLORS,
  ...JUNGLE_COLORS,
  ...BASE_COLORS,
  ...PROP_COLORS,
  basalt: 0x25232a,
  basaltLight: 0x3a373e,
  column: 0x57515b,
  columnLight: 0x77707a,
  columnDark: 0x403b46,
  columnTop: 0x918995,
  ashCloud: 0x3c383c,
  ash: 0x7f7670,
  concrete: 0xb6b8ba,
  steel: 0x6d7a88,
  steelDark: 0x2e3744,
  hazard: 0xffd23f,
  hazardDark: 0x20262e,
  villain: 0xc62838,
  villainDark: 0x7a1524,
  lamp: 0xfff0a0,
  screen: 0x46e0c0,
  moss: 0x5e9e26,
  mossDark: 0x3c7a1c,
  bark: 0x7a5230,
  fronds: 0x5e9e26,
  coconut: 0x7a5230,
};
const COLUMN = new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
const SPIRE = new THREE.ConeGeometry(1, 1, 6, 4).translate(0, 0.5, 0).toNonIndexed();
const spirePoints = SPIRE.attributes.position;
for (let k = 0; k < spirePoints.count; k++) {
  const x = spirePoints.getX(k);
  const y = spirePoints.getY(k);
  const z = spirePoints.getZ(k);
  const shove = 0.8 * (1 - y) * (noise(x * 40 + y * 60, z * 40) - 0.5);
  spirePoints.setXYZ(k, x + shove, y, z - shove);
}
SPIRE.computeVertexNormals();

function islandHeight(x, z) {
  const r = Math.hypot(x, z);
  const lump = 8 * noise(x * 1.3, z * 1.3) + 4 * noise(x * 3.1 + 50, z * 3.1);
  const cone = PEAK * Math.max(0, 1 - (r - RIM) / 400) ** 1.12 + lump;
  const crater = smooth(62, RIM, r);
  const volcano = LAVA_Y - 6 + (cone - (LAVA_Y - 6)) * crater;
  const sea = -16;
  const flank = volcano + (sea - volcano) * smooth(500, 570, r);
  const angle = Math.atan2(z - ISLAND.z, x - ISLAND.x);
  const reach = Math.hypot((x - ISLAND.x) / ISLAND.rx, (z - ISLAND.z) / ISLAND.rz) + 0.025 * Math.sin(angle * 7) + 0.012 * Math.sin(angle * 17);
  const beach = 1.6 + 0.4 * lump * 0.1;
  const table = PLATEAU + 0.5 * lump;
  const inland = beach + (table - beach) * (1 - smooth(0.86, 0.97, reach));
  return Math.max(flank, inland + (sea - inland) * smooth(1, 1.05, reach));
}

function groundHeight(surface, track, x, z) {
  const base = openHeight(surface, track, x, z);
  const field = track.river.flight;
  if (!field) return base;
  const { edge, s } = surface.sample(x, z);
  const weight = field.weight(x, z) * (track.formAt(s) ? 1 : smooth(22, 75, edge));
  if (weight <= 0) return base;
  const d = field.dist(x, z);
  const rim = (28 + 36 * noise(x * 1.1, z * 1.1) + 14 * noise(x * 3, z * 3)) * (1 - smooth(200, 310, d));
  const top = base + rim * weight * smooth(CANYON_HALF + 20, CANYON_HALF + 60, d);
  return top + (-16 - top) * weight * (1 - smooth(CANYON_HALF + 40, CANYON_HALF + 88, d));
}

function openHeight(surface, track, x, z) {
  const { edge, s, level } = surface.sample(x, z);
  return shapedHeight(track, edge, s, level, x, z);
}

const canyonFade = (s, start, end) => smooth(0, 260, s - start) * smooth(0, 300, end - s);

async function flightField(surface, track, tick) {
  const { launch, lip } = track.river.land;
  const start = launch + CANYON_IN;
  const end = lip - CANYON_OUT;
  const points = [];
  for (let s = start; s < end; s += 12) {
    const i = track.wrap(Math.round(s / track.spacing));
    points.push({ x: track.px[i], z: track.pz[i], w: canyonFade(s, start, end) });
  }
  const { minX, maxX, minZ, maxZ } = surface.bounds;
  const cols = Math.ceil((maxX - minX) / FIELD_CELL) + 2;
  const rows = Math.ceil((maxZ - minZ) / FIELD_CELL) + 2;
  const dist = new Float32Array(cols * rows);
  const weight = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    await tick();
    const z = minZ + r * FIELD_CELL;
    for (let c = 0; c < cols; c++) {
      const x = minX + c * FIELD_CELL;
      let best = Infinity;
      let w = 0;
      for (const p of points) {
        const d = (x - p.x) ** 2 + (z - p.z) ** 2;
        if (d < best) {
          best = d;
          w = p.w;
        }
      }
      dist[r * cols + c] = Math.sqrt(best);
      weight[r * cols + c] = w;
    }
  }
  const at = (grid, x, z) => {
    const fx = Math.min(cols - 1.001, Math.max(0, (x - minX) / FIELD_CELL));
    const fz = Math.min(rows - 1.001, Math.max(0, (z - minZ) / FIELD_CELL));
    const c = Math.floor(fx);
    const r = Math.floor(fz);
    const u = fx - c;
    const v = fz - r;
    const a = grid[r * cols + c];
    const b = grid[r * cols + c + 1];
    const e = grid[(r + 1) * cols + c];
    const f = grid[(r + 1) * cols + c + 1];
    return a + (b - a) * u + (e + (f - e) * u - a - (b - a) * u) * v;
  };
  return { dist: (x, z) => at(dist, x, z), weight: (x, z) => at(weight, x, z), start, end };
}

function shapedHeight(track, edge, s, level, x, z) {
  const land = islandHeight(x, z);
  const free = track.formAt(s) ? track.landAmount(s) : 0;
  const floor = track.ahead(track.river.land.launch, s) < LAVA_CARVE ? -2 : level - 10;
  const open = land + (Math.min(land, floor) - land) * (1 - smooth(4, 30, edge));
  if (free >= 1) return open;
  const hw = track.halfWidth;
  const dist = edge + hw;
  const bank = smooth(hw - 6, hw + 8, dist);
  const levee = Math.max(land, level + 4 + 3 * noise(x, z));
  const shoulder = levee + (land - levee) * smooth(hw + 14, hw + 170, dist);
  const carved = level - 5 + (shoulder - level + 5) * bank;
  return carved + (open - carved) * free;
}

const LAVA_VERT = /* glsl */ `
  attribute vec3 aFlow;
  attribute vec2 aPlate;
  varying vec3 vWorld;
  varying vec3 vFlow;
  varying vec2 vPlate;
  void main() {
    vFlow = aFlow;
    vPlate = aPlate;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const LAVA_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uStream;
  varying vec3 vWorld;
  varying vec3 vFlow;
  varying vec2 vPlate;
  ${EXACT_NOISE}
  float fbm(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1 + 3.0) * 0.3 + noise(p * 4.3 + 7.0) * 0.2; }
  vec3 cells(vec2 p, float t) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float first = 8.0;
    float second = 8.0;
    float id = 0.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y));
        vec2 o = vec2(hash(i + g), hash(i + g + 19.0));
        o = 0.5 + 0.42 * sin(t + 6.28 * o);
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
  vec3 ramp(float heat) {
    vec3 c = mix(vec3(0.11, 0.025, 0.04), vec3(0.66, 0.07, 0.03), smoothstep(0.08, 0.4, heat));
    c = mix(c, vec3(1.0, 0.36, 0.04), smoothstep(0.36, 0.66, heat));
    c = mix(c, vec3(1.0, 0.74, 0.14), smoothstep(0.66, 0.95, heat));
    return mix(c, vec3(1.0, 0.95, 0.6), smoothstep(1.0, 1.25, heat));
  }
  void main() {
    bool stream = uStream > 0.5;
    vec2 p = stream ? vec2(vPlate.x, vPlate.y - uTime * 0.55) : vWorld.xz * 0.05;
    vec2 warp = vec2(fbm(p * 0.8 + uTime * 0.05), fbm(p * 0.8 + 11.0 - uTime * 0.04)) - 0.5;
    vec2 q = p + warp * 1.4;
    float blur = length(fwidth(p));
    vec3 crust = cells(q, uTime * 0.3);
    vec3 fine = cells(q * 2.6 + 4.0, uTime * 0.45);
    float seam = (1.0 - smoothstep(0.0, 0.2 + blur, crust.y)) * (1.0 - 0.4 * smoothstep(0.2, 0.8, blur));
    float thin = (1.0 - smoothstep(0.0, 0.1 + blur * 2.6, fine.y)) * (1.0 - smoothstep(0.04, 0.16, blur));
    float plate = crust.z * 0.2 + fbm(q * 3.0) * 0.18;
    float pulse = 0.5 + 0.5 * sin(uTime * 1.4 + crust.z * 18.0);
    float heat = plate + seam * 0.95 + thin * 0.22 + pulse * 0.08;
    if (stream) heat += 0.36 * (1.0 - smoothstep(0.1, 0.95, abs(vFlow.x)));
    else heat += 0.3 * (1.0 - smoothstep(10.0, 76.0, length(vWorld.xz)));
    float shore = vFlow.y + (fbm(vPlate * 2.4) - 0.5) * 0.34 * smoothstep(0.3, 0.8, vFlow.y);
    heat *= 1.0 - 0.94 * smoothstep(0.7, 0.84, shore);
    float solid = 1.0 - smoothstep(0.9, 0.9 + clamp(fwidth(shore) * 1.5, 0.01, 0.1), shore);
    float alpha = solid * (1.0 - smoothstep(0.7, 1.0, vFlow.z));
    if (alpha < 0.05) discard;
    gl_FragColor = vec4(ramp(heat * (1.0 - vFlow.z * 0.85)), alpha);
    #include <colorspace_fragment>
  }
`;

function lavaGeometry(pos, flow, plate, index) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 3));
  g.setAttribute('aPlate', new THREE.Float32BufferAttribute(plate, 2));
  g.setIndex(index);
  return g;
}

function stripIndex(rows, across) {
  const index = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < across; c++) {
      const a = r * (across + 1) + c;
      index.push(a, a + across + 1, a + 1, a + 1, a + across + 1, a + across + 2);
    }
  }
  return index;
}

const plateSize = (halfWidth) => Math.min(20, Math.max(4, halfWidth * 1.6));
const PLATE_STRETCH = 1.8;
const RIBBON_ACROSS = 10;

function drape(ground) {
  let y = ground;
  for (let pass = 0; pass < 5; pass++) {
    const from = y;
    y = from.map((row, r) => row.map((_, c) => {
      const before = from[Math.max(0, r - 1)];
      const after = from[Math.min(from.length - 1, r + 1)];
      const left = row[Math.max(0, c - 1)];
      const right = row[Math.min(row.length - 1, c + 1)];
      return Math.max(ground[r][c], (before[c] + after[c] + row[c] * 2 + left + right) / 6);
    }));
  }
  return y;
}

function lavaRibbon(points, height) {
  const sides = Array.from({ length: RIBBON_ACROSS + 1 }, (_, c) => (c / RIBBON_ACROSS) * 2 - 1);
  const spots = points.map(({ x, z, width }, k) => {
    const prev = points[Math.max(0, k - 1)];
    const next = points[Math.min(points.length - 1, k + 1)];
    const length = Math.hypot(next.x - prev.x, next.z - prev.z);
    const nx = -(next.z - prev.z) / length;
    const nz = (next.x - prev.x) / length;
    return sides.map((side) => [x + nx * width * side, z + nz * width * side]);
  });
  const level = drape(spots.map((row) => row.map(([x, z]) => height(x, z))));
  const size = plateSize(Math.max(...points.map((p) => p.width)));
  const middle = RIBBON_ACROSS / 2;
  const pos = [];
  const flow = [];
  const plate = [];
  let along = 0;
  points.forEach(({ x, z, width, cool = 0 }, k) => {
    if (k) along += Math.hypot(x - points[k - 1].x, level[k][middle] - level[k - 1][middle], z - points[k - 1].z);
    sides.forEach((side, c) => {
      pos.push(spots[k][c][0], level[k][c] + 0.7 - 0.5 * side * side, spots[k][c][1]);
      flow.push(side, Math.abs(side), cool);
      plate.push((side * width * PLATE_STRETCH) / size, along / size);
    });
  });
  return lavaGeometry(pos, flow, plate, stripIndex(points.length, RIBBON_ACROSS));
}

function pointAt(track, s, lateral) {
  const f = s / track.spacing;
  const i = Math.floor(f);
  const a = track.point(track.wrap(i), lateral);
  const b = track.point(track.wrap(i + 1), lateral);
  return { x: a.x + (b.x - a.x) * (f - i), z: a.z + (b.z - a.z) * (f - i) };
}

const canyonLavaLevel = (ahead) => LAVA_ENTRY + (LAVA_FLOOR - LAVA_ENTRY) * smooth(40, 320, ahead);

function streamPoints(angle, blocked) {
  const points = [];
  for (let k = 0; k <= 130; k++) {
    const t = k / 54;
    const r = 84 + t * 150;
    const a = angle + 0.16 * Math.sin(t * 7 + angle * 3) * Math.min(t, 1) + 0.05 * Math.sin(t * 19);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (blocked(x, z)) break;
    points.push({ x, z, width: 3 + 4 * Math.min(t, 1.3) + 1.2 * Math.sin(t * 11 + angle) });
  }
  points.slice(-9).forEach((p, k) => {
    p.cool = (k + 1) / 9;
  });
  return points;
}

function bankPoints(track, s, side, phase, blocked) {
  const points = [];
  const i = track.wrap(Math.round(s / track.spacing));
  const hw = track.hw[i];
  for (let k = 0; k <= 34; k++) {
    const t = k / 34;
    const along = s + (1 - t) * 34 * Math.sin(phase) + 7 * Math.sin(t * 6 + phase);
    const p = track.point(track.wrap(Math.round(along / track.spacing)), side * (hw + 88 - t * 91));
    if (blocked(p.x, p.z)) return null;
    points.push({ x: p.x, z: p.z, width: 2.6 + 3.4 * t + 0.9 * Math.sin(t * 13 + phase), cool: 1 - smooth(0, 0.16, t) });
  }
  return points;
}

function disc(x, z, radius, y, material) {
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 48).rotateX(-Math.PI / 2), material);
  mesh.position.set(x, y, z);
  return mesh;
}

const STRATUM = 11;
const CLIFF_STEP = 8;
const CLIFF_SECTION = CLIFF_STEP * 52;
const VEIN_COOL = 0.3;
const VEIN_PROUD = 1.3;
const FALL_SOURCE = 30;
const FALL_DROP = 30;
const FLOOR_COOL = 0.2;

function strata(s, side, y) {
  return (y + 5 * Math.sin(s * 0.017 + side) + 3 * Math.sin(s * 0.043 - side * 2)) / STRATUM;
}

function cliffOut(s, side, y) {
  const band = strata(s, side, y);
  const bottom = Math.floor(band);
  const terrace = bottom + smooth(0.6, 0.92, band - bottom);
  const lean = 0.75 + 0.9 * noise(s * 1.2, side * 90);
  const bulge = (noise(s * 1.7, side * 300) - 0.5) * 26;
  const chip = 3 * (noise(s * 6.3, y * 6 + side * 40) - 0.5) + 1.4 * Math.sin(s * 0.37 + y * 0.29) + 0.8 * Math.sin(s * 0.91 - y * 0.53);
  return Math.max(CANYON_HALF + 1.5, CANYON_HALF + 8 + bulge + Math.max(0, terrace) * 3.4 * lean + chip);
}

function cliffBack(surface, track, i, side) {
  for (let out = CANYON_HALF + 96; out > CANYON_HALF + 44; out -= 6) {
    const p = track.point(i, side * out);
    const { edge, s } = surface.sample(p.x, p.z);
    if (track.formAt(s) || edge > 16) return p;
  }
  return track.point(i, side * (CANYON_HALF + 44));
}

const ALCOVE_HALF = 20;

function cliffGrid(surface, track, height, side, from, to, alcoves) {
  const rows = 24;
  const grid = [];
  for (let s = from; s <= to + 0.1; s += CLIFF_STEP) {
    const i = track.wrap(Math.round(s / track.spacing));
    const back = cliffBack(surface, track, i, side);
    const top = Math.max(-6, height(back.x, back.z) + 0.8);
    const alcove = alcoves.find((o) => o.side === side && Math.abs(o.s - s) <= ALCOVE_HALF + 0.1);
    const column = [];
    for (let k = 0; k <= rows; k++) {
      const y = -8 + ((top + 8) * k) / rows;
      const p = track.point(i, side * (alcove && y < alcove.roof ? CANYON_HALF + alcove.depth : cliffOut(s, side, y)));
      column.push([p.x, y, p.z, s]);
    }
    const shelf = track.point(i, side * (Math.max(cliffOut(s, side, top), CANYON_HALF + 40) + 14));
    column.push([shelf.x, top + 0.4, shelf.z, s]);
    column.push([back.x, top - 3, back.z, s]);
    grid.push(column);
  }
  return grid;
}

function cliffMesh(grid, side, material) {
  const pos = [];
  const along = [];
  const face = (...corners) => {
    for (const [x, y, z, s] of corners) {
      pos.push(x, y, z);
      along.push(s);
    }
  };
  for (let i = 0; i < grid.length - 1; i++) {
    for (let k = 0; k < grid[i].length - 1; k++) {
      const p = grid[i][k];
      const q = grid[i + 1][k];
      const r = grid[i + 1][k + 1];
      const t = grid[i][k + 1];
      if (side > 0) {
        face(p, q, r);
        face(p, r, t);
      } else {
        face(p, r, q);
        face(p, t, r);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}

function cliffVeins(grid, track, side, rand, material, busy) {
  const rows = 24;
  const pos = [];
  const flow = [];
  const plate = [];
  const index = [];
  const onCliff = (u, k) => {
    const i = Math.min(grid.length - 2, Math.max(0, Math.floor(u)));
    const j = Math.min(rows - 1, Math.floor(k));
    const f = u - i;
    const h = k - j;
    const inward = track.wrap(Math.round(grid[i][0][3] / track.spacing));
    const mix = (axis) => {
      const low = grid[i][j][axis] + (grid[i + 1][j][axis] - grid[i][j][axis]) * f;
      const high = grid[i][j + 1][axis] + (grid[i + 1][j + 1][axis] - grid[i][j + 1][axis]) * f;
      return low + (high - low) * h;
    };
    return {
      x: mix(0) - side * track.nx[inward] * VEIN_PROUD,
      y: mix(1),
      z: mix(2) - side * track.nz[inward] * VEIN_PROUD,
      ax: track.tx[inward],
      az: track.tz[inward],
    };
  };
  const strand = (path, from, to, width) => {
    const first = pos.length / 3;
    const steps = Math.ceil((from - to) * 3);
    let along = 0;
    let last = null;
    for (let n = 0; n <= steps; n++) {
      const t = n / steps;
      const k = from + (to - from) * t;
      const p = onCliff(path(k), k);
      const half = width * (0.35 + 0.65 * Math.sqrt(t)) * (1 + 0.16 * Math.sin(k * 2.1 + from));
      if (last) along += Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z);
      last = p;
      for (const edge of [-1, 0, 1]) {
        pos.push(p.x + p.ax * half * edge, p.y, p.z + p.az * half * edge);
        flow.push(edge, Math.abs(edge), VEIN_COOL * (1 - t) + 0.9 * (1 - smooth(0, 0.12, t)) * (1 - VEIN_COOL));
        plate.push((half * edge * PLATE_STRETCH) / 4, along / 4);
      }
      if (n > 0) {
        for (let c = 0; c < 2; c++) {
          const a = first + (n - 1) * 3 + c;
          index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
        }
      }
    }
  };
  for (let u = 6 + rand() * 12; u < grid.length - 6; u += 14 + rand() * 20) {
    const phase = rand() * 6.3;
    const peak = 14 + rand() * (rows - 15);
    if (busy(grid[Math.floor(u)][0][3], side, 58)) continue;
    const main = (k) => u + 1.1 * Math.sin(k * 0.34 + phase) + 0.35 * Math.sin(k * 0.93 + phase * 2);
    const width = 1.7 + rand() * 1.5;
    strand(main, peak, 0, width);
    if (rand() < 0.6) {
      const fork = 4 + rand() * 6;
      const top = Math.min(rows - 1, fork + 6 + rand() * 7);
      const lean = (rand() < 0.5 ? -1 : 1) * (2.4 + rand() * 2);
      strand((k) => main(k) + lean * Math.sin(((k - fork) / (top - fork)) * 1.57) ** 1.3, top, fork, width * 0.62);
    }
  }
  return new THREE.Mesh(lavaGeometry(pos, flow, plate, index), material);
}

function cliffFall(track, side, s, width, phase, topAt, height, material) {
  const pos = [];
  const flow = [];
  const plate = [];
  const across = 8;
  const size = plateSize(width / 2);
  const middle = across / 2;
  const out = (along, y, top) => [-5, 0, 5].reduce((sum, dy) => sum + cliffOut(along, side, Math.min(top, y + dy)), 0) / 3;
  const row = (centre, half, cool, place) => {
    for (let c = 0; c <= across; c++) {
      const edge = (c / across) * 2 - 1;
      const along = centre + edge * half;
      const spot = place(along, topAt(along), edge);
      pos.push(spot.x, spot.y, spot.z);
      flow.push(edge, Math.abs(edge), cool);
      plate.push((edge * half * PLATE_STRETCH) / size, 0);
    }
  };
  for (let k = 0; k < FALL_SOURCE; k++) {
    const t = 1 - k / FALL_SOURCE;
    row(s + 26 * t * Math.sin(phase + t * 3), width * (0.5 - 0.28 * t), smooth(0.75, 1, t), (along, top, edge) => {
      const lateral = out(along, top, top) - 3 + t * 96;
      const p = pointAt(track, along, side * lateral);
      const shelf = lateral < CANYON_HALF + 88 ? top : -Infinity;
      return { ...p, y: Math.max(shelf, height(p.x, p.z)) + 1.6 - 0.9 * edge * edge };
    });
  }
  for (let k = 0; k <= FALL_DROP; k++) {
    const u = k / FALL_DROP;
    const half = (width / 2) * (1 - 0.3 * Math.sin(u * 2.6) + 0.5 * u ** 3 + 0.14 * Math.sin(u * 11) * smooth(0, 0.2, u));
    const bend = smooth(0, 0.25, u) * width * (0.3 * Math.sin(u * 5 + s) + 0.1 * Math.sin(u * 13 + s * 2));
    row(s + bend, half, 0, (along, top, edge) => {
      const y = top + 0.8 - (top + 1.2) * u;
      return { ...pointAt(track, along, side * (out(along, y, top) - 5.5 + 1.5 * edge * edge)), y };
    });
  }
  const rows = FALL_SOURCE + FALL_DROP + 1;
  for (let r = 1, along = 0; r < rows; r++) {
    const here = (r * (across + 1) + middle) * 3;
    const before = here - (across + 1) * 3;
    along += Math.hypot(pos[here] - pos[before], pos[here + 1] - pos[before + 1], pos[here + 2] - pos[before + 2]);
    for (let c = 0; c <= across; c++) plate[(r * (across + 1) + c) * 2 + 1] = along / size;
  }
  return new THREE.Mesh(lavaGeometry(pos, flow, plate, stripIndex(rows, across)), material);
}

const PLUME_CLEAR = 40;

function ashPlume(batch, rand) {
  for (let k = 0; k < 54; k++) {
    const t = k / 53;
    const r = 15 + 62 * t * t + rand() * 11;
    const a = rand() * 6.3;
    const spread = r * 0.6;
    batch.add('ashCloud', SPHERE, mat(-150 * t * t + Math.cos(a) * spread, LAVA_Y + 84 + PLUME_CLEAR + t * 380, 90 * t * t + Math.sin(a) * spread, r, r * (0.72 + rand() * 0.3), r));
  }
}

function burnField(flows, bounds) {
  const cols = Math.ceil((bounds.maxX - bounds.minX) / BURN_CELL) + 2;
  const rows = Math.ceil((bounds.maxZ - bounds.minZ) / BURN_CELL) + 2;
  const heat = new Float32Array(cols * rows);
  for (const flow of flows) {
    for (const { x, z, width } of flow) {
      const reach = width + 34;
      const span = Math.ceil(reach / BURN_CELL);
      const c0 = Math.round((x - bounds.minX) / BURN_CELL);
      const r0 = Math.round((z - bounds.minZ) / BURN_CELL);
      for (let r = Math.max(0, r0 - span); r <= Math.min(rows - 1, r0 + span); r++) {
        for (let c = Math.max(0, c0 - span); c <= Math.min(cols - 1, c0 + span); c++) {
          const d = Math.hypot(bounds.minX + c * BURN_CELL - x, bounds.minZ + r * BURN_CELL - z);
          heat[r * cols + c] = Math.max(heat[r * cols + c], 1 - smooth(width + 4, reach, d));
        }
      }
    }
  }
  const at = (c, r) => (c < 0 || r < 0 || c >= cols || r >= rows ? 0 : heat[r * cols + c]);
  const nearest = (x, z) => at(Math.round((x - bounds.minX) / BURN_CELL), Math.round((z - bounds.minZ) / BURN_CELL));
  const blended = (x, z) => {
    const fx = (x - bounds.minX) / BURN_CELL;
    const fz = (z - bounds.minZ) / BURN_CELL;
    const c = Math.floor(fx);
    const r = Math.floor(fz);
    const u = fx - c;
    const v = fz - r;
    return (at(c, r) * (1 - u) + at(c + 1, r) * u) * (1 - v) + (at(c, r + 1) * (1 - u) + at(c + 1, r + 1) * u) * v;
  };
  return { nearest, blended };
}

function headStream(track) {
  const { lip } = track.river.land;
  const { end } = track.river.flight;
  const points = [];
  const top = lip - 232;
  const bottom = end - 200;
  for (let s = top; s >= bottom; s -= 3) {
    const t = (top - s) / (top - bottom);
    const p = pointAt(track, s, 7 * Math.sin(t * 19));
    points.push({ x: p.x, z: p.z, width: 8 + 34 * t + 2 * Math.sin(t * 27) });
  }
  return points;
}

function fountain(material) {
  const g = new THREE.CylinderGeometry(2, 15, 1, 14, 8, true).translate(0, 0.5, 0);
  const uv = g.attributes.uv;
  const flow = [];
  const plate = [];
  for (let k = 0; k < uv.count; k++) {
    const around = Math.sin(uv.getX(k) * Math.PI * 4);
    flow.push(around, 0, smooth(0.45, 1, uv.getY(k)));
    plate.push(around * 2.2, (1 - uv.getY(k)) * 4.5);
  }
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 3));
  g.setAttribute('aPlate', new THREE.Float32BufferAttribute(plate, 2));
  const mesh = new THREE.Mesh(g, material);
  mesh.position.set(0, LAVA_Y - 2, 0);
  return mesh;
}

function charredTree(batch, x, y, z, rand) {
  const height = 6 + rand() * 9;
  const dir = rand() * 6.3;
  const lean = 0.08 + rand() * 0.2;
  const trunk = [];
  for (let k = 0; k <= 4; k++) {
    const t = k / 4;
    trunk.push(new THREE.Vector3(x + Math.cos(dir) * lean * height * t * t, y + height * t, z + Math.sin(dir) * lean * height * t * t));
  }
  const radius = 0.32 + height * 0.025;
  batch.add('trunk', trunkGeometry(trunk, radius, BURNT_BARK));
  const limbs = 2 + Math.floor(rand() * 3);
  for (let k = 0; k < limbs; k++) {
    const from = trunk[2 + (k % 2)];
    const heading = rand() * 6.3;
    const reach = 1.8 + rand() * 2.6;
    const bend = 0.8 + rand() * 1.2;
    const limb = [0, 0.5, 1].map((t) => new THREE.Vector3(from.x + Math.cos(heading) * reach * t, from.y + reach * bend * t * t, from.z + Math.sin(heading) * reach * t));
    batch.add('trunk', trunkGeometry(limb, radius * 0.42, BURNT_BARK));
  }
}

function spires(batch, x, y, z, rand, scale) {
  const count = 2 + Math.floor(rand() * 3);
  for (let k = 0; k < count; k++) {
    const h = scale * (11 + rand() * 24);
    const r = h * (0.13 + rand() * 0.09);
    const a = rand() * 6.3;
    const off = k * scale * (2.4 + rand() * 3);
    batch.add(k % 2 ? 'basaltLight' : 'basalt', SPIRE, mat(x + Math.cos(a) * off, y - 1.5, z + Math.sin(a) * off, r, h, r, (rand() - 0.5) * 0.26, rand() * 6, (rand() - 0.5) * 0.26));
  }
}

function basaltStack(batch, x, y, z, rand, scale = 1, fits = () => true) {
  const count = 5 + Math.floor(rand() * 6);
  const lean = rand() * 6.3;
  for (let k = 0; k < count; k++) {
    const a = k * 2.4 + lean;
    const out = k ? 1.62 * scale * Math.sqrt(k) : 0;
    const r = scale * (0.95 + rand() * 0.14);
    const h = scale * (6.8 - Math.sqrt(k) * 1.5) * (0.75 + rand() * 0.45);
    const px = x + Math.cos(a) * out;
    const pz = z + Math.sin(a) * out;
    if (!fits(px, pz, r)) continue;
    const key = ['column', 'columnLight', 'columnDark'][Math.floor(rand() * 3)];
    batch.add(key, COLUMN, mat(px, y - 2, pz, r, h, r, 0, 0.2, 0));
    batch.add('columnTop', COLUMN, mat(px, y - 2 + h, pz, r * 0.86, 0.12 * scale, r * 0.86, 0, 0.2, 0));
  }
}

const LASER = { s: 960, side: -1, out: 30 };
const LIGHT_POSTS = [[545, -1], [1110, 1], [1340, 1], [1420, -1]];
const KEEP_OUT = [[SPRING.s, 46, SPRING.side], [826, 44, 0], [1150, 9, 0], [LASER.s, 26, LASER.side], [690, 14, -1], [962, 14, 1]];

function dressBanks(batch, track, surface, height, launch, blocked, rand, steam) {
  const clear = (s, side) =>
    track.river.drops.every((d) => Math.abs(d.s - s) > 26) &&
    BRIDGES.every((u) => Math.abs(u * launch - s) > 16) &&
    SIDE_FALLS.every(([at, bank]) => bank !== side || Math.abs(at - s) > 8);
  const roomy = (s, side) => KEEP_OUT.every(([at, reach, bank]) => (bank && bank !== side) || Math.abs(at - s) > reach);
  for (const side of [-1, 1]) {
    for (let s = 24; s < launch - 24; s += 6 + rand() * 5) {
      if (!clear(s, side)) continue;
      const place = (out) => {
        const i = track.wrap(Math.round(s / track.spacing));
        const p = pointAt(track, s, side * (track.hw[i] + out));
        const { edge } = surface.sample(p.x, p.z);
        return edge > out - 2 && !blocked(p.x, p.z) ? { ...p, i, y: height(p.x, p.z) } : null;
      };
      const roll = rand();
      const toe = place(roll < 0.3 ? 5.5 : 1.8);
      if (toe && roll < 0.3) basaltStack(batch, toe.x, toe.y, toe.z, rand, 0.85 + rand() * 0.5, (x, z, r) => surfaceGap(track, toe.i, x, z) > r + 1);
      else if (toe && roll < 0.62 && toe.y < track.level(s) + 1.5) {
        for (let k = 0; k < 2; k++) {
          const r = 0.8 + rand() * 0.9;
          batch.add(k ? 'column' : 'columnLight', ROCK, mat(toe.x + track.tx[toe.i] * k * 2.2, toe.y + r * 0.2, toe.z + track.tz[toe.i] * k * 2.2, r, r * 0.8, r, rand() * 3, rand() * 6, rand() * 3));
        }
      }
      const brow = place(9 + rand() * 6);
      if (brow) {
        const pick = rand();
        if (pick < 0.5) jungleClump(batch, brow.x, brow.y - 0.4, brow.z, rand, 2 + rand() * 2.2);
        else if (pick < 0.72) addFern(batch, brow.x, brow.y, brow.z, rand);
        else if (pick < 0.9) addBanana(batch, brow.x, brow.y, brow.z, rand, rand() < 0.5);
      }
      if (!roomy(s, side)) continue;
      const crown = place(16 + rand() * 14);
      if (!crown) continue;
      const pick = rand();
      if (pick < 0.3) addPalm(batch, crown.x, crown.y - 0.4, crown.z, rand, { height: 8 + rand() * 8, lean: 0.15 + rand() * 0.35, dir: rand() * 6.3 });
      else if (pick < 0.5) addBroadleaf(batch, crown.x, crown.y - 0.3, crown.z, rand);
      else if (pick < 0.6) addGiant(batch, crown.x, crown.y - 0.3, crown.z, rand, 0.72);
      else if (pick < 0.68) {
        const size = 1.2 + rand() * 1.3;
        sulfurVent(batch, crown.x, crown.y, crown.z, rand, size);
        steam.push({ x: crown.x, y: crown.y + 0.5, z: crown.z, narrow: size });
      }
    }
  }
}

async function buildCanyon(surface, batch, canyon, trim, group, track, height, rand, tick, lavaFlow) {
  const { start, end } = track.river.flight;
  const dry = (p) => {
    const { edge, s } = surface.sample(p.x, p.z);
    return track.formAt(s) ? p : edge > 16 ? p : null;
  };
  const topAt = (side) => (s) => {
    const back = cliffBack(surface, track, track.wrap(Math.round(s / track.spacing)), side);
    return height(back.x, back.z) + 1.2;
  };
  const spills = [];
  for (let s = start + 340, k = 0; s < end - 340; s += 200 + rand() * 130, k++) {
    const side = k % 2 ? 1 : -1;
    const i = track.wrap(Math.round(s / track.spacing));
    const back = cliffBack(surface, track, i, side);
    const top = height(back.x, back.z);
    if (top < 40) continue;
    const width = 15 + rand() * 12;
    spills.push({ s, side });
    group.add(cliffFall(track, side, s, width, rand() * 6.3, topAt(side), height, lavaFlow));
  }
  const gates = [start + 560, start + 1010, start + 1500].map((near) => alcoveSpot(spills, start, near, { depth: 52, roof: 50 }));
  const thrones = [start + 330, start + 1260].map((near) => alcoveSpot(spills, start, near, { depth: 42, roof: 74 }));
  const alcoves = [...gates, ...thrones];
  const busy = (s, side, reach = 34) => alcoves.some((o) => o.side === side && Math.abs(o.s - s) < reach);
  const rock = canyonRock();
  for (const side of [-1, 1]) {
    for (let s = start; s < end; s += CLIFF_SECTION) {
      const grid = cliffGrid(surface, track, height, side, s, Math.min(end, s + CLIFF_SECTION), alcoves);
      group.add(cliffMesh(grid, side, rock));
      group.add(cliffVeins(grid, track, side, rand, lavaFlow, busy));
      await tick();
    }
  }
  const gems = mulberry32(8802);
  for (let s = start + 150; s < end - 150; s += 26 + gems() * 40) {
    const side = gems() < 0.5 ? -1 : 1;
    if (busy(s, side)) continue;
    const p = pointAt(track, s, side * Math.max(CANYON_HALF + 5, cliffOut(s, side, 1) + 0.5));
    crystalCluster(canyon, p.x, canyonLavaLevel(s - track.river.land.launch), p.z, gems, 4 + gems() * 5);
  }
  const flags = gates.flatMap(({ s, side }) => {
    const { dx, dz } = facing(track, track.wrap(Math.round(s / track.spacing)), side, 0);
    return siloGate(canyon, trim, { ...pointAt(track, s, side * (CANYON_HALF + 6)), yaw: Math.atan2(dx, dz) }, canyonLavaLevel(s - track.river.land.launch));
  });
  for (const { s, side } of thrones) lavaSkull(canyon, group, track, side, s, lavaFlow, gems);
  for (let s = start + 120, n = 0; s < end - 120; s += 7) {
    if (++n % 30 === 0) await tick();
    const i = track.wrap(Math.round(s / track.spacing));
    const fade = canyonFade(s, start, end);
    for (const side of [-1, 1]) {
      if (busy(s, side)) continue;
      if (fade > 0.2 && rand() < 0.5) {
        const r = 1.5 + rand() * 4.5;
        const p = track.point(i, side * (cliffOut(s, side, 1) - 1 + rand() * 4));
        canyon.add(rand() < 0.5 ? 'basalt' : 'basaltLight', ROCK, mat(p.x, r * 0.25, p.z, r, r * 0.8, r, rand() * 3, rand() * 6, rand() * 3));
      }
      if (fade > 0.4 && rand() < 0.1) {
        const y = 12 + rand() * 60;
        const band = Math.floor(strata(s, side, y));
        const ledge = (band + 1) * STRATUM - 5 * Math.sin(s * 0.017 + side) - 3 * Math.sin(s * 0.043 - side * 2);
        const p = track.point(i, side * (cliffOut(s, side, ledge) + 1.5));
        const back = cliffBack(surface, track, i, side);
        const top = height(back.x, back.z);
        if (dry(p) && ledge < top - 6 && ledge > 6) charredTree(batch, p.x, ledge - 0.4, p.z, rand);
      }
      if (fade > 0.5 && rand() < 0.16) {
        const p = track.point(i, side * (CANYON_HALF + 74 + rand() * 18));
        const y = height(p.x, p.z);
        if (y > 30 && dry(p)) {
          if (rand() < 0.4) charredTree(batch, p.x, y - 0.4, p.z, rand);
          else spires(batch, p.x, y, p.z, rand, 1.1);
        }
      }
    }
  }
  return flags;
}

function canyonLava(track, material) {
  const { end } = track.river.flight;
  const { launch } = track.river.land;
  const side = uphillSide(track, track.wrap(Math.round(launch / track.spacing)));
  const across = 12;
  const pos = [];
  const flow = [];
  const plate = [];
  let rows = 0;
  for (let row = launch + LAVA_START; row <= end; row += 8) {
    const sway = 1 - smooth(0, 44, row - launch - LAVA_START);
    for (let c = 0; c <= across; c++) {
      const u = (c / across) * 2 - 1;
      const s = frontRow(row, u, side, sway);
      const lat = u * (cliffOut(s, Math.sign(u) || 1, 1) + 14);
      const p = pointAt(track, s, lat);
      pos.push(p.x, canyonLavaLevel(row - launch), p.z);
      flow.push(lat / 24, 1 - smooth(0, 3, rows), FLOOR_COOL);
      plate.push((lat * PLATE_STRETCH) / 20, (s - launch) / 20);
    }
    rows++;
  }
  return new THREE.Mesh(lavaGeometry(pos, flow, plate, stripIndex(rows, across)), material);
}

const uphillSide = (track, i) => (track.px[i] * track.nx[i] + track.pz[i] * track.nz[i] < 0 ? 1 : -1);

function frontRow(s, u, side, sway) {
  return s - sway * (LAVA_REACH * (0.5 + 0.5 * u * side) + 5 * Math.sin(u * 7));
}

function lavaFront(track, steam) {
  const { launch } = track.river.land;
  const i = track.wrap(Math.round(launch / track.spacing));
  const side = uphillSide(track, i);
  for (let u = -1; u <= 1; u += 0.14) {
    const s = frontRow(launch + LAVA_START, u, side, 1);
    const j = track.wrap(Math.round(s / track.spacing));
    steam.push({ ...track.point(j, u * track.hw[j]), y: track.baseLevel(s) + 0.4, blast: true });
  }
}

function overrun(track) {
  const { launch } = track.river.land;
  const i = track.wrap(Math.round((launch + 30) / track.spacing));
  const side = uphillSide(track, i);
  const reach = Math.hypot(track.px[i], track.pz[i]);
  const mouth = track.point(i, -side * track.hw[i] * 0.55);
  const dirX = -track.px[i] / reach;
  const dirZ = -track.pz[i] / reach;
  const points = [];
  for (let k = 0; k <= 110; k++) {
    const t = k / 110;
    const out = OVERRUN * (1 - t);
    const wander = 26 * Math.sin(t * 7) * (1 - t);
    points.push({ x: mouth.x + dirX * out - dirZ * wander, z: mouth.z + dirZ * out + dirX * wander, width: 9 + 34 * t * t + 2 * Math.sin(t * 19), cool: 1 - smooth(0, 0.05, t) });
  }
  return points;
}

function facing(track, i, side, back) {
  const x = -side * track.nx[i] - track.tx[i] * back;
  const z = -side * track.nz[i] - track.tz[i] * back;
  const length = Math.hypot(x, z);
  return { dx: x / length, dz: z / length };
}

function skullSpring(group, batch, track, height, rand) {
  const { s, side, scale } = SPRING;
  const i = track.wrap(Math.round(s / track.spacing));
  const hw = track.hw[i];
  const level = track.level(s);
  const centre = pointAt(track, s, side * (hw + 25));
  const { dx, dz } = facing(track, i, side, 0.62);
  const mouth = placeSkull(group, 'stone', scale, { ...centre, y: level + 33 }, Math.atan2(dx, dz), 0.06);
  for (let k = 0; k < 15; k++) {
    const a = Math.atan2(dz, dx) + 1.15 + (k / 14) * (Math.PI * 2 - 2.3);
    const r = scale * (0.72 + rand() * 0.34);
    const x = centre.x + Math.cos(a) * r;
    const z = centre.z + Math.sin(a) * r;
    if (surfaceGap(track, i, x, z) > 5) basaltStack(batch, x, Math.min(height(x, z), level + 6), z, rand, 1.5 + rand() * 1.3);
    if (k % 2) jungleClump(batch, x - Math.cos(a) * 3, level + 6, z - Math.sin(a) * 3, rand, 3.5);
  }
  const reach = 13;
  return { top: mouth, foot: new THREE.Vector3(mouth.x + dx * reach, level + 0.2, mouth.z + dz * reach), dx, dz, width: 12 };
}

const surfaceGap = (track, i, x, z) => Math.abs((x - track.px[i]) * track.nx[i] + (z - track.pz[i]) * track.nz[i]) - track.hw[i];

function sideFalls(batch, track, height, blocked, rand) {
  const specs = [];
  for (const [s, side, pipe] of SIDE_FALLS) {
    const i = track.wrap(Math.round(s / track.spacing));
    const level = track.level(s);
    const from = pointAt(track, s, side * (track.hw[i] + (pipe ? 3.4 : 8.5)));
    if (blocked(from.x, from.z)) continue;
    const { dx, dz } = facing(track, i, side, 0);
    const ground = height(from.x, from.z);
    const top = new THREE.Vector3(from.x, pipe ? Math.min(ground - 1, level + 11) : ground + 0.4, from.z);
    if (top.y < level + 3.5) continue;
    if (pipe) outfallPipe(batch, top, dx, dz);
    else {
      for (const edge of [-1, 1]) basaltStack(batch, from.x + track.tx[i] * edge * 5.5, ground - 1, from.z + track.tz[i] * edge * 5.5, rand, 1);
    }
    const reach = pipe ? 6.5 : 9;
    specs.push({ top, foot: new THREE.Vector3(from.x + dx * reach, level + 0.2, from.z + dz * reach), dx, dz, width: pipe ? 4.4 : 5.5 + rand() * 2 });
  }
  return specs;
}

function mouthFall(mouth, dx, dz, width, floor, material) {
  const pos = [];
  const flow = [];
  const plate = [];
  const rows = 26;
  const across = 8;
  const size = plateSize(width / 2);
  let along = 0;
  let last = null;
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const out = 5.5 * Math.sqrt(t) - 2;
    const y = mouth.y + 1 - (mouth.y + 1 - floor) * t ** 1.5;
    if (last) along += Math.hypot(out - last.out, y - last.y);
    last = { out, y };
    const half = (width / 2) * (1 - 0.25 * Math.sin(t * 2.8) + 0.7 * t ** 4);
    for (let c = 0; c <= across; c++) {
      const edge = (c / across) * 2 - 1;
      const bow = out + 1.6 * (1 - edge * edge);
      pos.push(mouth.x + dx * bow - dz * edge * half, y, mouth.z + dz * bow + dx * edge * half);
      flow.push(edge, Math.abs(edge), 0);
      plate.push((edge * half * PLATE_STRETCH) / size, along / size);
    }
  }
  return new THREE.Mesh(lavaGeometry(pos, flow, plate, stripIndex(rows + 1, across)), material);
}

const LAVA_SKULL = 20;

function alcoveSpot(spills, start, near, shape) {
  let best = { reach: Infinity };
  const first = start + Math.round((near - 120 - start) / CLIFF_STEP) * CLIFF_STEP + CLIFF_STEP / 2;
  for (const side of [-1, 1]) {
    for (let s = first; s <= near + 120; s += CLIFF_STEP) {
      if (spills.some((o) => o.side === side && Math.abs(o.s - s) < 66)) continue;
      let reach = 0;
      for (const ds of [-28, -14, 0, 14, 28]) for (const y of [8, 22, 36, 50]) reach = Math.max(reach, cliffOut(s + ds, side, y));
      if (reach < best.reach) best = { s, side, reach, ...shape };
    }
  }
  spills.push(best);
  return best;
}

function lavaSkull(batch, group, track, side, s, material, rand) {
  const i = track.wrap(Math.round(s / track.spacing));
  const y = 46;
  const lateral = CANYON_HALF + 2 + LAVA_SKULL * 1.08;
  const { dx, dz } = facing(track, i, side, 0.75);
  const mouth = placeSkull(group, 'lava', LAVA_SKULL, { ...pointAt(track, s, side * lateral), y }, Math.atan2(dx, dz), 0.16);
  const floor = canyonLavaLevel(s - track.river.land.launch);
  group.add(mouthFall(mouth, dx, dz, 13, floor - 0.6, material));
  const centre = pointAt(track, s, side * lateral);
  const jaw = y - LAVA_SKULL * 1.3;
  for (let gx = -6; gx <= 6; gx++) {
    for (let gz = -6; gz <= 6; gz++) {
      const ox = (gx + (gz % 2) * 0.5) * 5.4;
      const oz = gz * 4.7;
      const out = Math.hypot(ox, oz);
      const front = ox * dx + oz * dz;
      const x = centre.x + ox;
      const z = centre.z + oz;
      if (out > 31 || surfaceGap(track, i, x, z) < CANYON_HALF + 5 - track.hw[i]) continue;
      if (front > LAVA_SKULL * 0.62 && Math.abs(ox * dz - oz * dx) < 10) continue;
      const under = smooth(20, 11, out);
      const behind = smooth(4, -16, front);
      const top = jaw + 2 * under + (1 - under) * (behind * 34 - 7) + rand() * 6;
      const key = ['basalt', 'rubble', 'basaltLight'][Math.floor(rand() * 3)];
      batch.add(key, COLUMN, mat(x, floor - 3, z, 3, top - floor + 3, 3, 0, 0.2, 0));
    }
  }
}

export async function createVolcano(group, track, fx) {
  const tick = slicer();
  const fog = new THREE.Fog(SKY, 300, 1500);
  const sky = createSky({ top: DAY.top, horizon: DAY.horizon });
  group.add(sky);
  const hemi = new THREE.HemisphereLight(DAY.hemiSky, DAY.hemiGround, DAY.hemi);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(DAY.sun, DAY.sunPower);
  sun.position.copy(SUN_DIR).multiplyScalar(100);
  group.add(sun);
  const paintLight = (g) => {
    const blend = (key, target) => target.set(DAY[key]).lerp(colorOf[key], g);
    blend('top', sky.material.uniforms.uTop.value);
    blend('horizon', sky.material.uniforms.uHorizon.value);
    fog.color.copy(sky.material.uniforms.uHorizon.value);
    blend('hemiSky', hemi.color);
    blend('hemiGround', hemi.groundColor);
    blend('sun', sun.color);
    hemi.intensity = DAY.hemi + (ASH.hemi - DAY.hemi) * g;
    sun.intensity = DAY.sunPower + (ASH.sunPower - DAY.sunPower) * g;
  };
  const colorOf = Object.fromEntries(['top', 'horizon', 'hemiSky', 'hemiGround', 'sun'].map((key) => [key, new THREE.Color(ASH[key])]));

  const surface = await riverSurface(track, tick);
  track.river.flight = await flightField(surface, track, tick);
  const height = (x, z) => groundHeight(surface, track, x, z);
  const { launch, lip } = track.river.land;
  const bounds = {
    minX: Math.min(surface.bounds.minX, -640),
    maxX: Math.max(surface.bounds.maxX, ISLAND.x + ISLAND.rx * 1.08),
    minZ: Math.min(surface.bounds.minZ, ISLAND.z - ISLAND.rz * 1.08),
    maxZ: Math.max(surface.bounds.maxZ, ISLAND.z + ISLAND.rz * 1.08),
  };

  const batch = new Batcher();
  const rand = mulberry32(-15145940);
  const blobs = [];
  const steam = [];
  lavaFront(track, steam);
  const trim = new Batcher();
  const canyon = new Batcher();
  const { spots, occupied } = buildBase(batch, trim, track, height, launch);
  const reachesRiver = (x, z, margin) => {
    const { edge, s } = surface.sample(x, z);
    return edge < margin && !track.formAt(s);
  };
  const overrunFlow = overrun(track);
  const flows = [headStream(track), overrunFlow];
  for (const a of [0.5, 1.15, 1.9, 2.5, 3.2, 5.7, 6.05]) flows.push(streamPoints(a, (x, z) => reachesRiver(x, z, 2) || occupied(x, z)));
  for (let s = 160; s < launch - 200; s += 190 + rand() * 170) {
    const clearOfDrops = track.river.drops.every((d) => Math.abs(d.s - s) > 70);
    const clearOfBridges = BRIDGES.every((u) => Math.abs(u * launch - s) > 60);
    if (!clearOfDrops || !clearOfBridges) continue;
    const points = bankPoints(track, s, rand() < 0.5 ? -1 : 1, rand() * 6.3, occupied);
    if (points) flows.push(points);
  }
  await tick();
  const burns = burnField(flows, bounds);
  const burnt = burns.nearest;
  const canyonBurn = (x, z) => 1 - smooth(CANYON_HALF + 110, CANYON_HALF + 190, track.river.flight.dist(x, z) + (1 - track.river.flight.weight(x, z)) * 200);
  const scorched = (x, z) => Math.max(burnt(x, z), canyonBurn(x, z));
  const charring = (x, z) => Math.max(burns.blended(x, z), canyonBurn(x, z));

  const wild = (x, y, z) => {
    const r = Math.hypot(x, z);
    return smooth(228, 268, r + 24 * (noise(x * 3, z * 3) - 0.5)) * (1 - smooth(88, 108, y));
  };
  const alongBank = (x, z) => {
    const { edge, s } = surface.sample(x, z);
    return edge > -14 && edge < 30 && (!track.formAt(s) || track.ahead(launch, s) < 90 || track.ahead(s, lip) < 90);
  };
  group.add(await volcanicGround(bounds, height, alongBank, (x, y, z, out) => {
    const r = Math.hypot(x, z);
    const { edge, s, level } = surface.sample(x, z);
    const scorch = charring(x, z);
    out[0] = Math.max(scorch, y < 3.6 ? 0 : 1 - wild(x, y, z));
    out[1] = Math.max(smooth(0.75, 1, burns.blended(x, z)), 1 - smooth(90, 112, r));
    out[2] = edge < 40 && !track.formAt(s) ? y - level : y;
    out[3] = edge;
    out[4] = s;
  }, tick));
  await tick();

  const water = seaStrip(track, Math.round((lip - 2) / track.spacing), Math.round((launch + LAVA_START + 8) / track.spacing) + track.N, WATER);
  group.add(water.mesh);
  const ocean = createWater({ size: 2600, segments: 180, amp: 0.45, scatter: true, ...WATER });
  ocean.mesh.position.y = 0;
  group.add(ocean.mesh);

  const rapids = track.river.drops.map((drop) => buildFalls(track, drop));
  for (const f of rapids) group.add(f.mesh);

  const lavaMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uStream: { value: 0 } }, vertexShader: LAVA_VERT, fragmentShader: LAVA_FRAG });
  const streamMat = lavaMat.clone();
  streamMat.side = THREE.DoubleSide;
  streamMat.transparent = true;
  streamMat.uniforms.uStream.value = 1;
  group.add(disc(0, 0, 90, LAVA_Y - 1, lavaMat));
  const spout = fountain(streamMat);
  group.add(spout);
  const frontSide = uphillSide(track, track.wrap(Math.round(launch / track.spacing)));
  const aboveRiver = (x, z) => {
    const { level, s, edge, idx } = surface.sample(x, z);
    const ground = height(x, z) + 0.9;
    if (edge > FLOW_MARGIN) return ground;
    if (!track.formAt(s)) return Math.max(ground, level - 0.3);
    const ahead = track.ahead(launch, s);
    const lateral = ((x - track.px[idx]) * track.nx[idx] + (z - track.pz[idx]) * track.nz[idx]) / track.hw[idx];
    const front = frontRow(LAVA_START, Math.max(-1, Math.min(1, lateral)), frontSide, 1);
    const submerged = 1.6 * smooth(front + 2, front + 16, ahead);
    return Math.max(ground, canyonLavaLevel(ahead) - 0.3 - submerged);
  };
  for (const points of flows) {
    group.add(new THREE.Mesh(lavaRibbon(points, aboveRiver), streamMat));
    const { x, z } = points[points.length - 1];
    if (reachesRiver(x, z, 8)) steam.push({ x, y: surface.sample(x, z).level + 0.4, z });
    await tick();
  }
  ashPlume(batch, rand);

  const lush = (x, z, y) => surface.sample(x, z).edge >= 18 && !occupied(x, z) && scorched(x, z) < 0.12 && y > 2.2 && y < 110;
  for (let k = 0; k < 900; k++) {
    const nearRiver = k % 2 === 0;
    const a = rand() * 6.3;
    const u = Math.sqrt(rand());
    const spot = nearRiver
      ? track.point(track.wrap(Math.round((rand() * launch) / track.spacing)), (rand() < 0.5 ? -1 : 1) * (50 + rand() * 170))
      : { x: ISLAND.x + Math.cos(a) * u * ISLAND.rx, z: ISLAND.z + Math.sin(a) * u * ISLAND.rz };
    const y = height(spot.x, spot.z);
    if (lush(spot.x, spot.z, y)) {
      if (k % 4 === 3) jungleClump(batch, spot.x, y - 0.3, spot.z, rand, 3.5 + rand() * 3);
      else addPalm(batch, spot.x, y - 0.4, spot.z, rand, { height: 7 + rand() * 7, lean: rand() * 0.4, dir: rand() * 6.3 });
    } else if (k % 3 === 0 && burnt(spot.x, spot.z) > 0.12 && y > 4 && surface.sample(spot.x, spot.z).edge >= 34 && !occupied(spot.x, spot.z)) {
      charredTree(batch, spot.x, y - 0.4, spot.z, rand);
    }
    if (k % 30 === 0) await tick();
  }
  for (const flow of flows) {
    for (let k = 0; k < 12; k++) {
      const { x, z, width } = flow[Math.floor(rand() * flow.length)];
      const a = rand() * 6.3;
      const out = width + 4 + rand() * 22;
      const px = x + Math.cos(a) * out;
      const pz = z + Math.sin(a) * out;
      if (surface.sample(px, pz).edge < 14 || occupied(px, pz)) continue;
      const s = 3 + rand() * 6;
      batch.add(k % 2 ? 'basalt' : 'basaltLight', ROCK, mat(px, height(px, pz) + s * 0.2, pz, s, s * 0.8, s, rand(), rand() * 6, rand()));
    }
    const mouth = flow[flow.length - 1];
    const { s: at } = surface.sample(mouth.x, mouth.z);
    const clearOfDrops = track.river.drops.every((d) => Math.abs(d.s - at) > 60);
    if (flow === overrunFlow || !reachesRiver(mouth.x, mouth.z, 8) || at > launch - ROCK_GAP || !clearOfDrops) continue;
    const i = track.wrap(Math.round(at / track.spacing));
    const side = (mouth.x - track.px[i]) * track.nx[i] + (mouth.z - track.pz[i]) * track.nz[i] > 0 ? 1 : -1;
    for (let k = 0; k < MOUTH_ROCKS; k++) {
      const s = at + (k - (MOUTH_ROCKS - 1) / 2) * 13 + (rand() - 0.5) * 6;
      const j = track.wrap(Math.round(s / track.spacing));
      const p = track.point(j, side * track.hw[j] * (0.68 + rand() * 0.24));
      const level = track.level(s);
      const r = 2.8 + rand() * 2.2;
      batch.add('basalt', ROCK, mat(p.x, level + 0.5, p.z, r, r * 0.9, r, rand(), rand() * 6, rand()));
      blobs.push({ x: p.x, z: p.z, rx: r * 0.9, rz: r * 0.9, rot: 0, top: level + r * 0.6, launch: true });
    }
  }
  const props = mulberry32(4117);
  const taken = (x, z) => occupied(x, z) || burnt(x, z) > 0.05;
  const falls = createWaterfalls([skullSpring(group, batch, track, height, props), ...sideFalls(batch, track, height, taken, props)], props);
  group.add(falls.group);
  const rideRail = monorail(batch, trim, group, track, pointAt, height);
  riverQuays(batch, trim, track, pointAt, height, spots);
  const rideCables = cableCar(batch, trim, group, track, pointAt, height);
  const laserIndex = track.wrap(Math.round(LASER.s / track.spacing));
  const laserAt = pointAt(track, LASER.s, LASER.side * (track.hw[laserIndex] + LASER.out));
  const laserYaw = facing(track, laserIndex, LASER.side, 0.9);
  const aimLaser = doomsdayLaser(batch, trim, group, { ...laserAt, yaw: Math.atan2(laserYaw.dx, laserYaw.dz) }, height(laserAt.x, laserAt.z));
  const posts = LIGHT_POSTS.map(([s, side]) => {
    const i = track.wrap(Math.round(s / track.spacing));
    const p = pointAt(track, s, side * (track.hw[i] + 14));
    const { dx, dz } = facing(track, i, side, 0.4);
    return { ...p, ground: height(p.x, p.z), tall: 15, yaw: Math.atan2(dx, dz), free: !taken(p.x, p.z) };
  });
  const sweepLights = searchlights(batch, trim, group, posts.filter((p) => p.free));
  await tick();
  dressBanks(batch, track, surface, height, launch, taken, props, steam);
  await tick();
  const gateFlags = await buildCanyon(surface, batch, canyon, trim, group, track, height, rand, tick, streamMat);
  const waveBanners = skullBanners(batch, group, track, pointAt, height, taken, BRIDGES.map((u) => u * launch), gateFlags);
  group.add(canyonLava(track, streamMat));
  const scenery = new THREE.Group();
  const chunks = await batch.buildAsync(scenery, 0.1, PALETTE, 120, tick);
  chunks.push(...(await trim.buildAsync(scenery, 0, PALETTE, 120, tick)));
  chunks.push(...(await canyon.buildAsync(scenery, 0.12, PALETTE, 280, tick)));
  group.add(scenery);
  group.add(createArch(track, track.halfWidth));

  const clouds = addCumulus(group, mulberry32(9021), 16);

  let gloom = 0;
  let lava = 0;
  return {
    fog,
    water,
    sun,
    surface,
    shores: blobs,
    spray: { foam: 0xffffff, tint: 0xbff6ff, wake: 0xe7f9ff, glow: 0x1c1a1c },
    solid(p) {
      return groundHit(height, p);
    },
    ground(x, z) {
      const y = height(x, z);
      const field = track.river.flight;
      if (field && field.weight(x, z) > 0.5 && field.dist(x, z) < CANYON_HALF + 40) return { y, molten: true, dry: false };
      return { y: Math.max(y, 0), dry: y > 0 };
    },
    update(t, dt, camera) {
      water.update(t);
      ocean.update(t);
      falls.update(t, camera);
      rideCables(t);
      rideRail(t);
      aimLaser(t);
      sweepLights(t);
      waveBanners(t);
      for (const cloud of clouds) {
        cloud.position.x += cloud.userData.speed * dt;
        if (cloud.position.x > 1100) cloud.position.x = -1100;
      }
      ocean.mesh.position.x = Math.round(camera.position.x / 30) * 30;
      ocean.mesh.position.z = Math.round(camera.position.z / 30) * 30;
      for (const f of rapids) f.material.uniforms.uTime.value = t;
      lavaMat.uniforms.uTime.value = t;
      for (const v of steam) {
        if (Math.random() > dt * 9 || Math.hypot(v.x - camera.position.x, v.z - camera.position.z) > 320) continue;
        const power = v.blast ? 1.3 : 1;
        const wide = v.narrow ?? 8;
        fx.puffs.emit(v.x + (Math.random() - 0.5) * wide, v.y, v.z + (Math.random() - 0.5) * wide, (Math.random() - 0.5) * 3 + (v.narrow ? 2.4 : 0), (5 + Math.random() * 7) * power, (Math.random() - 0.5) * 3, (v.narrow ? 0.5 + Math.random() * 1.1 : 1.4 + Math.random() * 2) * Math.sqrt(power), 1.6, 0xffffff, -0.6, 0.4, 0);
      }
      for (let k = Math.floor(dt * 34 * gloom + Math.random()); k > 0; k--) {
        const a = Math.random() * 6.3;
        const r = 14 + Math.random() * 70;
        const up = -12 + Math.random() * 44;
        const hot = Math.random() < 0.6;
        fx.puffs.emit(camera.position.x + Math.cos(a) * r, Math.max(1, camera.position.y + up), camera.position.z + Math.sin(a) * r, 3 * (Math.random() - 0.5), hot ? 2 + Math.random() * 5 : -2, 3 * (Math.random() - 0.5), hot ? 0.07 + Math.random() * 0.09 : 0.1 + Math.random() * 0.1, 2.6, hot ? 0xff8a2a : 0x241f22, 0, 0, 1);
      }
      streamMat.uniforms.uTime.value = t;
      cullChunks(chunks, camera, fog.far);
      sky.position.copy(camera.position);
      const here = surface.sample(camera.position.x, camera.position.z);
      const { start, end } = track.river.flight;
      const inCanyon = canyonFade(here.s, start, end) * (1 - smooth(70, 220, here.edge));
      gloom += (inCanyon - gloom) * (1 - Math.exp(-1.6 * dt));
      if (Math.abs(inCanyon - lava) > 0.002 || Math.abs(gloom - lava) > 0.002) {
        lava = gloom;
        paintLight(gloom);
      }
      spout.scale.set(1 + 0.12 * Math.sin(t * 7), 62 + 26 * Math.sin(t * 1.7) + 12 * Math.sin(t * 4.3), 1 + 0.12 * Math.cos(t * 6));
      if (Math.random() < dt * 24) {
        const a = Math.random() * 6.3;
        const r = Math.random() * 46;
        fx.puffs.emit(Math.cos(a) * r, LAVA_Y + 4, Math.sin(a) * r, (Math.random() - 0.5) * 3, 30 + Math.random() * 16, (Math.random() - 0.5) * 3, 2.5 + Math.random() * 3, 4, Math.random() < 0.2 ? 0xff7a1f : 0x3a3538, -1, 0.3, 0);
      }
      for (let k = Math.floor(dt * 70 + Math.random()); k > 0; k--) {
        const a = Math.random() * 6.3;
        const spread = 10 + Math.random() * 34;
        fx.puffs.emit(Math.cos(a) * 12, LAVA_Y + 8, Math.sin(a) * 12, Math.cos(a) * spread, 60 + Math.random() * 62, Math.sin(a) * spread, 1 + Math.random() * 2.4, 4.6, Math.random() < 0.5 ? 0xffb02e : 0xff5a1f, 34, 0, 0);
      }
    },
  };
}
