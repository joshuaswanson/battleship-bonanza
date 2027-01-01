import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { glow, mulberry32, outlineMaterial, toon } from './toon.js';
import { kit } from './kit.js';
import { mat, ROCK, SPHERE } from './world.js';
import { addBanana, addBush, addFern, clump, tree, vine } from './jungle.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 14);
const ROOF = new THREE.ConeGeometry(1, 1, 8).translate(0, 0.5, 0);
const PETAL = new THREE.SphereGeometry(1, 6, 4).scale(0.5, 0.14, 1).translate(0, 0, 0.85);
const PAD = new THREE.CylinderGeometry(1, 1, 1, 14, 1, false, 0.35, Math.PI * 2 - 0.7);
const TRUNK = new THREE.CylinderGeometry(2.1, 3, 1, 16);
const KNOB = new THREE.IcosahedronGeometry(1, 1);

export const PROP_COLORS = {
  temple: 0xc2b48f,
  templeDark: 0x94876a,
  templeLight: 0xdccfab,
  templeDoor: 0x1f1a16,
  thatch: 0xd9a850,
  thatchDark: 0xb07f36,
  plank: 0xa87646,
  plankDark: 0x7a5230,
  rope: 0xd8be86,
  fuselage: 0xe9e4d4,
  fuselageDark: 0x8d949c,
  livery: 0xe2662e,
  cockpit: 0x1f3f5c,
  lily: 0x59b845,
  lilyDark: 0x3f9a3c,
  blossomPink: 0xff8cc0,
  blossomHot: 0xf0569a,
  blossomGold: 0xffc93c,
  blossomSun: 0xffe071,
  blossomViolet: 0xb06be0,
  blossomLilac: 0xd09af2,
  mushroom: 0xf0703a,
  mushroomPale: 0xf6ead0,
};

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const TEMPLE_BEND = 872;
const TEMPLE_OUT = 50;
const VILLAGE = [[78, 1], [1478, -1]];

export function jungleSites(track, ground) {
  const spot = (s, lateral) => {
    const i = track.wrap(Math.round(s / track.spacing));
    const p = track.point(i, lateral);
    return { s, x: p.x, z: p.z, y: ground(p.x, p.z), i };
  };
  const turn = spot(TEMPLE_BEND, 0);
  const before = spot(TEMPLE_BEND - 130, 0);
  const outer = Math.sign((turn.x - before.x) * track.nx[turn.i] + (turn.z - before.z) * track.nz[turn.i]) || 1;
  const temple = spot(TEMPLE_BEND, outer * (track.hw[turn.i] + TEMPLE_OUT));
  temple.yaw = Math.atan2(before.x - temple.x, before.z - temple.z);
  const huts = VILLAGE.flatMap(([s, side]) => [0, 17, 34].map((along, n) => {
    const i = track.wrap(Math.round((s + along) / track.spacing));
    const hut = spot(s + along, side * (track.hw[i] + 9 + (n % 2) * 3));
    return { ...hut, kind: 'hut', clear: 7.5, yaw: Math.atan2(-side * track.nx[i], -side * track.nz[i]) };
  }));
  const vista = [44, 62].map((ahead) => {
    const x = temple.x + Math.sin(temple.yaw) * ahead;
    const z = temple.z + Math.cos(temple.yaw) * ahead;
    return { x, z, kind: 'vista', clear: 19 };
  });
  return [{ ...temple, kind: 'temple', clear: 42 }, ...vista, ...huts];
}

const TIER = { count: 7, height: 6, base: 56, shrink: 6.3 };

function temple(batch, at, rand) {
  const k = kit(batch, batch, at.x, at.y - 3, at.z, at.yaw);
  const { count, height, base, shrink } = TIER;
  for (let n = 0; n < count; n++) {
    const w = base - n * shrink;
    const y = n * height;
    const deep = n ? 0 : 12;
    k.put('temple', BOX, 0, y + height / 2 - deep / 2, 0, w, height + deep, w);
    k.put('templeLight', BOX, 0, y + height - 0.45, 0, w + 1.2, 0.9, w + 1.2);
    k.put('templeDark', BOX, 0, y + 0.5, 0, w + 0.7, 1, w + 0.7);
    for (const side of [0, 1, 2, 3]) {
      const a = (side * Math.PI) / 2;
      const blocks = Math.floor(w / 5);
      for (let b = 0; b < blocks; b++) {
        if (rand() < 0.35) continue;
        const u = (b - (blocks - 1) / 2) * 5;
        if (side === 0 && Math.abs(u) < 7.5) continue;
        const out = w / 2 + 0.1;
        k.put(rand() < 0.5 ? 'templeDark' : 'templeLight', BOX, Math.sin(a) * out + Math.cos(a) * u, y + 1.7 + (rand() < 0.5 ? 1.5 : 0), Math.cos(a) * out - Math.sin(a) * u, 4.2, 1.2, 0.5, 0, a, 0);
      }
    }
  }
  const top = count * height;
  const run = base / 2 + 6;
  const steps = 32;
  const crest = (base - (count - 1) * shrink) / 2;
  for (let n = 0; n < steps; n++) {
    const t = (n + 1) / steps;
    const z = run + (crest - run) * t;
    k.put(n % 2 ? 'templeLight' : 'temple', BOX, 0, (top * t) / 2 - 2, z - 3, 10, top * t + 4, 7);
  }
  for (const side of [-1, 1]) {
    k.beam('templeDark', [side * 6.1, 0.8, run + 1], [side * 6.1, top + 0.8, crest - 2], 2.2);
    k.put('temple', BOX, side * 6.3, 2, run + 1.6, 3.6, 6, 4.4);
    k.put('templeLight', BOX, side * 6.3, 5.4, run + 1.6, 4.2, 0.9, 5);
  }
  k.put('temple', BOX, 0, top + 4, -1, 12.5, 8, 10);
  k.put('templeDoor', BOX, 0, top + 3, 4.1, 4, 6, 0.3);
  for (const side of [-1, 1]) k.put('templeDark', BOX, side * 2.9, top + 3.2, 4.2, 1.3, 6.4, 1);
  k.put('templeLight', BOX, 0, top + 6.8, 4.3, 7.6, 1.2, 1.2);
  k.put('templeLight', BOX, 0, top + 8.4, -1, 14, 1, 11.5);
  k.put('temple', BOX, 0, top + 10.2, -1, 9, 3, 7);
  for (let n = -2; n <= 2; n++) k.put(n % 2 ? 'paintTeal' : 'paintRed', BOX, n * 1.9, top + 13.4 - Math.abs(n) * 0.9, -1, 1.5, 4.4 - Math.abs(n) * 0.8, 3.4);
  k.put('paintYellow', CYL, 0, top + 8.4, 5, 1.5, 0.5, 1.5, Math.PI / 2);
  const world = (x, y, z) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), at.yaw).add(new THREE.Vector3(at.x, at.y - 3, at.z));
  for (let n = 0; n < 46; n++) {
    const level = Math.floor(rand() * count);
    const w = base - level * shrink;
    const side = Math.floor(rand() * 4);
    const u = (rand() - 0.5) * w * 0.94;
    if (side === 0 && Math.abs(u) < 8.5) continue;
    const a = (side * Math.PI) / 2;
    const out = w / 2 - 1.2;
    const p = world(Math.sin(a) * out + Math.cos(a) * u, (level + 1) * height, Math.cos(a) * out - Math.sin(a) * u);
    const pick = rand();
    if (pick < 0.4) batch.add('moss', KNOB, mat(p.x, p.y, p.z, 2.2 + rand() * 2, 0.5, 1.8 + rand(), 0, rand() * 6, 0));
    else if (pick < 0.65) addFern(batch, p.x, p.y, p.z, rand);
    else if (pick < 0.8) addBush(batch, p.x, p.y, p.z, rand);
    const hang = world(Math.sin(a) * (w / 2 + 0.9) + Math.cos(a) * u, (level + 1) * height, Math.cos(a) * (w / 2 + 0.9) - Math.sin(a) * u);
    vine(batch, hang, 3 + rand() * 4, rand, new THREE.Vector3(Math.sin(a + at.yaw) * 0.4, 0, Math.cos(a + at.yaw) * 0.4));
  }
  const crownTree = world(-crest + 1, top, -crest + 1);
  tree(batch, crownTree.x, crownTree.y, crownTree.z, rand, { height: 9, girth: 0.7, reach: 4, branches: 3, layers: 1 });
  return [-1, 1].map((side) => world(side * 6.3, 5.9, run + 1.6));
}

function brazier(group, at, size) {
  const flames = [[0xff7a1f, 1], [0xffc93c, 0.62], [0xfff3b0, 0.32]].map(([color, scale]) => {
    const flame = new THREE.Mesh(ROOF, glow(color));
    flame.position.set(at.x, at.y + 0.6, at.z);
    flame.userData.scale = scale * size;
    group.add(flame);
    return flame;
  });
  return (t) => flames.forEach((flame, n) => {
    const flicker = 1 + 0.16 * Math.sin(t * 11 + n * 2 + at.x) + 0.1 * Math.sin(t * 17.3 + n);
    flame.scale.set(flame.userData.scale, flame.userData.scale * 2.6 * flicker, flame.userData.scale);
    flame.rotation.y = t * 1.4 + n;
  });
}

const BLOCK = (() => {
  const g = new THREE.SphereGeometry(1, 28, 20);
  const pos = g.attributes.position;
  for (let k = 0; k < pos.count; k++) {
    const [x, y, z] = [pos.getX(k), pos.getY(k), pos.getZ(k)];
    const r = (Math.abs(x) ** 3.4 + Math.abs(y) ** 3.4 + Math.abs(z) ** 3.4) ** (-1 / 3.4);
    pos.setXYZ(k, x * r, y * r, z * r);
  }
  g.computeVertexNormals();
  return g;
})();

function stoneHead(batch, at, yaw, size, rand) {
  const lean = (rand() - 0.5) * 0.14;
  const root = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.05, yaw, lean, 'YXZ')).setPosition(at.x, at.y + size * 1.02, at.z).scale(new THREE.Vector3(size, size, size));
  const put = (key, geometry, ...m) => batch.add(key, geometry, root.clone().multiply(mat(...m)));
  put('temple', BLOCK, 0, -0.1, 0, 0.86, 1.08, 0.82);
  put('temple', BLOCK, 0, -0.66, 0.16, 0.66, 0.42, 0.74);
  put('templeDark', BLOCK, 0, 0.66, -0.02, 0.96, 0.52, 0.92);
  put('templeLight', BLOCK, 0, 0.38, 0, 1.01, 0.13, 0.97);
  for (let n = -2; n <= 2; n++) put(n % 2 ? 'paintTeal' : 'paintRed', BLOCK, n * 0.33, 0.66, 0.86 - Math.abs(n) * 0.035, 0.11, 0.12, 0.09);
  for (const side of [-1, 1]) {
    put('templeDark', BLOCK, side * 0.36, 0.19, 0.78, 0.31, 0.085, 0.12, 0, 0, side * 0.1);
    put('templeDoor', SPHERE, side * 0.36, 0.01, 0.75, 0.25, 0.14, 0.08);
    put('templeLight', SPHERE, side * 0.36, 0, 0.79, 0.17, 0.095, 0.08);
    put('templeDoor', SPHERE, side * 0.35, 0, 0.865, 0.06, 0.07, 0.03);
    put('temple', BLOCK, side * 0.36, 0.1, 0.8, 0.27, 0.06, 0.1, 0.2);
    put('temple', SPHERE, side * 0.17, -0.3, 0.86, 0.14, 0.12, 0.14);
    put('temple', SPHERE, side * 0.5, -0.35, 0.66, 0.24, 0.24, 0.18);
    put('templeLight', CYL, side * 0.9, -0.08, 0, 0.27, 0.14, 0.27, 0, 0, Math.PI / 2);
    put('paintTeal', CYL, side * 0.97, -0.08, 0, 0.15, 0.1, 0.15, 0, 0, Math.PI / 2);
  }
  put('temple', BLOCK, 0, -0.1, 0.88, 0.13, 0.27, 0.15, -0.14);
  put('templeDoor', SPHERE, 0, -0.63, 0.86, 0.36, 0.05, 0.07);
  put('templeLight', SPHERE, 0, -0.55, 0.87, 0.35, 0.085, 0.12);
  put('templeLight', SPHERE, 0, -0.71, 0.87, 0.31, 0.09, 0.12);
  for (let n = 0; n < 7; n++) put('moss', KNOB, (rand() - 0.5) * 1.3, 1.12 + rand() * 0.06, (rand() - 0.5) * 1.3, 0.3 + rand() * 0.25, 0.1, 0.3 + rand() * 0.2, 0, rand() * 6, 0);
  const crown = (x, z) => new THREE.Vector3(x, 1.1, z).applyMatrix4(root);
  for (let n = 0; n < 6; n++) vine(batch, crown((rand() < 0.5 ? -1 : 1) * 0.95, (rand() - 0.5) * 1.4), size * (0.5 + rand() * 0.7), rand, new THREE.Vector3((rand() - 0.5) * 0.8, 0, (rand() - 0.5) * 0.8));
  const fern = crown(-0.2, -0.2);
  addFern(batch, fern.x, fern.y, fern.z, rand);
  for (let k = 0; k < 9; k++) {
    const a = k * 0.7 + rand() * 0.3;
    const r = 0.7 + rand();
    batch.add(k % 2 ? 'templeDark' : 'temple', ROCK, mat(at.x + Math.cos(a) * size * 1.05, at.y + r * 0.15, at.z + Math.sin(a) * size * 1.05, r, r * 0.7, r, rand() * 3, rand() * 6, rand() * 3));
  }
}

function stiltHut(batch, at, level, rand) {
  const floor = Math.max(level + 4.2, at.y + 1.6);
  const k = kit(batch, batch, at.x, 0, at.z, at.yaw);
  for (const [x, z] of [[-3.6, -3.4], [3.6, -3.4], [-3.6, 4.6], [3.6, 4.6], [0, 4.6]]) k.put('bark', CYL, x, (floor + level - 5) / 2, z, 0.34, floor - level + 5, 0.34);
  for (let n = -4; n <= 4; n++) k.put(n % 2 ? 'plank' : 'plankDark', BOX, n, floor, 0.6, 0.94, 0.4, 11);
  k.put('plank', BOX, 0, floor + 2.3, -1.2, 6.6, 4.4, 5.8);
  for (let n = -3; n <= 3; n++) k.put('plankDark', BOX, n * 1.05, floor + 2.3, 1.75, 0.14, 4.4, 0.14);
  k.put('templeDoor', BOX, 0.9, floor + 1.9, 1.78, 1.7, 3.5, 0.16);
  k.put('cockpit', BOX, -1.9, floor + 2.7, 1.78, 1.5, 1.3, 0.16);
  for (const y of [2, 3.4]) k.put('thatch', BOX, -1.9, floor + y, 1.84, 1.9, 0.18, 0.2);
  k.put('thatchDark', ROOF, 0, floor + 4, -0.9, 6.2, 2.1, 6.2, 0, 0.39, 0);
  k.put('thatch', ROOF, 0, floor + 4.9, -0.9, 5.1, 2.6, 5.1, 0, 0.39, 0);
  k.put('thatchDark', ROOF, 0, floor + 6.4, -0.9, 3, 2.3, 3, 0, 0.39, 0);
  for (const x of [-4.2, 4.2]) {
    for (const z of [2.6, 5.8]) k.put('bark', CYL, x, floor + 1, z, 0.16, 2, 0.16);
    k.beam('rope', [x, floor + 1.7, 2.6], [x, floor + 1.7, 5.8], 0.13);
  }
  k.beam('rope', [-4.2, floor + 1.7, 5.8], [-1.4, floor + 1.7, 5.8], 0.13);
  for (let n = 0; n < 5; n++) k.put('plankDark', BOX, 0, floor - 0.6 - n * 0.9, 6.3 + n * 0.1, 1.8, 0.16, 0.4);
  for (const x of [-0.9, 0.9]) k.beam('bark', [x, floor + 0.2, 6.2], [x, level - 1, 6.9], 0.16);
  k.put('paintRed', SPHERE, 3.4, floor + 3.3, 3.6, 0.42, 0.55, 0.42);
  k.put('paintYellow', SPHERE, -3.4, floor + 3.3, 3.6, 0.42, 0.55, 0.42);
  for (const x of [-3.4, 3.4]) k.beam('rope', [x, floor + 3.7, 3.6], [x * 0.9, floor + 4.5, 3.2], 0.07);
  addBush(batch, at.x + Math.cos(at.yaw) * 5.5, at.y, at.z - Math.sin(at.yaw) * 5.5, rand);
}

function ropeBridge(batch, track, ground, s, rise, rand) {
  const i = track.wrap(Math.round(s / track.spacing));
  const half = track.hw[i] + 7;
  const level = track.level(s);
  const p = track.point(i, 0);
  const k = kit(batch, batch, p.x, level, p.z, Math.atan2(track.tx[i], track.tz[i]));
  const deck = (x) => rise + 4 * (x / half) ** 2;
  const planks = Math.round((half * 2) / 1.25);
  for (let n = 0; n < planks; n++) {
    if (rand() < 0.05) continue;
    const x = -half + ((n + 0.5) / planks) * half * 2;
    k.put(rand() < 0.5 ? 'plank' : 'plankDark', BOX, x, deck(x), 0, 1.02, 0.28, 4.4 + rand() * 0.5, 0, (rand() - 0.5) * 0.1, Math.atan((8 * x) / half ** 2));
  }
  const spans = 18;
  for (let n = 0; n < spans; n++) {
    const a = -half + (n / spans) * half * 2;
    const b = -half + ((n + 1) / spans) * half * 2;
    for (const z of [-2.3, 2.3]) {
      k.beam('rope', [a, deck(a) - 0.1, z], [b, deck(b) - 0.1, z], 0.26);
      k.beam('rope', [a, deck(a) + 2.7, z], [b, deck(b) + 2.7, z], 0.24);
      k.beam('rope', [b, deck(b), z], [b, deck(b) + 2.7, z], 0.13);
      k.beam('rope', [a, deck(a), z], [b, deck(b) + 2.7, z], 0.1);
    }
    const q = new THREE.Vector3(p.x + track.nx[i] * a, level + deck(a) - 0.2, p.z + track.nz[i] * a);
    if (Math.abs(a) > half * 0.35 && rand() < 0.8) vine(batch, q, 1.4 + rand() * 2.2, rand, new THREE.Vector3(0.1, 0, 0.1));
  }
  for (const side of [-1, 1]) {
    const foot = track.point(i, side * (half + 1));
    const base = ground(foot.x, foot.z) - level - 2;
    for (const z of [-2.5, 2.5]) {
      k.put('bark', CYL, side * half, (base + deck(half) + 4) / 2, z, 0.62, deck(half) + 4 - base, 0.62);
      k.put('paintRed', CYL, side * half, deck(half) + 3, z, 0.7, 0.5, 0.7);
      k.put('tikiLight', KNOB, side * half, deck(half) + 4.4, z, 0.95);
    }
    k.put('plankDark', BOX, side * (half + 4), deck(half) - 0.3, 0, 8, 0.6, 5.4);
    for (const z of [-2.2, 2.2]) k.put('bark', CYL, side * (half + 7), (base + deck(half)) / 2, z, 0.5, deck(half) - base, 0.5);
    for (const z of [-2.2, 2.2]) k.beam('bark', [side * half, base + 2, z], [side * (half + 7), deck(half) - 0.6, z], 0.45);
  }
}

function cargoPlane(batch, at, yaw, rand) {
  const root = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.34, yaw, 0.2, 'YXZ')).setPosition(at.x, at.y + 8.4, at.z);
  const put = (key, geometry, ...m) => batch.add(key, geometry, root.clone().multiply(mat(...m)));
  put('fuselage', CYL, 0, 0, -1, 3, 17, 3, Math.PI / 2);
  put('livery', CYL, 0, 0, 4.4, 3.06, 1.4, 3.06, Math.PI / 2);
  put('livery', CYL, 0, 0, -6, 3.06, 2, 3.06, Math.PI / 2);
  put('fuselage', SPHERE, 0, 0, 7.5, 2.98, 2.98, 4);
  put('cockpit', SPHERE, 0, 1.15, 8.1, 2.3, 1.7, 2.7);
  put('fuselage', ROOF, 0, 0, -9.4, 3, 11, 3, -Math.PI / 2);
  for (const side of [-1, 1]) for (let n = 0; n < 5; n++) put('cockpit', CYL, side * 2.94, 0.6, 2.2 - n * 2.2, 0.55, 0.2, 0.55, 0, 0, Math.PI / 2);
  put('livery', BOX, 0, 4.6, -17.2, 0.5, 6.4, 3.8, -0.35);
  put('fuselage', BOX, 0, 1.4, -17, 11, 0.4, 3);
  put('fuselage', BOX, 9.4, 1.8, 1.4, 14, 0.7, 4.8, 0, 0, 0.05);
  put('livery', BOX, 15.2, 2.1, 1.4, 2.6, 0.74, 4.84, 0, 0, 0.05);
  put('fuselage', BOX, -5.4, 1.6, 1.4, 6, 0.7, 4.8, 0, 0, -0.05);
  for (let n = 0; n < 4; n++) put('fuselageDark', BOX, -8.8 - rand() * 0.5, 1.6 + (rand() - 0.5) * 0.3, -0.4 + n * 1.2, 1.6 + rand(), 0.3, 0.7, 0, rand() - 0.5, 0);
  for (const x of [7, -5.6]) {
    put('fuselageDark', CYL, x, 1.5, 4, 1.35, 4.4, 1.35, Math.PI / 2);
    put('livery', SPHERE, x, 1.5, 6.4, 0.75, 0.75, 1.1);
    for (let n = 0; n < 3; n++) put('fuselageDark', BOX, x + Math.sin(n * 2.09 + 0.4) * 1.9, 1.5 + Math.cos(n * 2.09 + 0.4) * 1.9, 6.3, 0.5, 3.6, 0.18, 0, 0, -(n * 2.09 + 0.4));
  }
  for (let n = 0; n < 9; n++) {
    const p = new THREE.Vector3((rand() - 0.5) * 2.4, 2.8, 5 - n * 2).applyMatrix4(root);
    vine(batch, p, 3 + rand() * 4, rand, new THREE.Vector3((rand() - 0.5) * 5, 0, (rand() - 0.5) * 2));
    if (n % 3 === 0) batch.add('moss', KNOB, mat(p.x, p.y, p.z, 1.7, 0.5, 1.5));
  }
  const nose = new THREE.Vector3(0, -2, 10).applyMatrix4(root);
  for (let n = 0; n < 8; n++) {
    const a = n * 0.8;
    const r = 0.8 + rand() * 1.1;
    batch.add(n % 2 ? 'plank' : 'rock', ROCK, mat(nose.x + Math.cos(a) * 3.6, at.y + r * 0.2, nose.z + Math.sin(a) * 3.6, r, r * 0.7, r, rand() * 3, rand() * 6, rand() * 3));
  }
}

function fallenGiant(batch, track, ground, s, rise, rand) {
  const i = track.wrap(Math.round(s / track.spacing));
  const level = track.level(s);
  const end = (side, lift, along) => {
    const p = track.point(track.wrap(i + along), side * (track.hw[i] + 15));
    return new THREE.Vector3(p.x, level + lift, p.z);
  };
  const a = end(-1, rise + 4, -3);
  const b = end(1, rise, 3);
  const axis = b.clone().sub(a);
  const length = axis.length();
  axis.normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  const at = (t) => a.clone().addScaledVector(axis, length * t);
  const reach = new THREE.Matrix4().compose(at(0.5), turn, new THREE.Vector3(1, length, 1));
  batch.add('bark', TRUNK, reach);
  const ridges = 15;
  for (let n = 0; n < ridges; n++) {
    const around = (n / ridges) * Math.PI * 2;
    const from = -0.48 + rand() * 0.16;
    const to = 0.1 + rand() * 0.38;
    for (const [low, high] of [[from, from + (to - from) * 0.55], [from + (to - from) * 0.6, to]]) {
      const middle = (low + high) / 2;
      const r = 2.55 - middle * 0.9;
      batch.add(n % 2 ? 'barkLight' : 'plankDark', BOX, reach.clone().multiply(mat(Math.sin(around) * r, middle, Math.cos(around) * r, 0.5, high - low, 0.34, 0, around, 0)));
    }
  }
  for (const t of [0, 1]) batch.add('barkPale', CYL, new THREE.Matrix4().compose(at(t), turn, new THREE.Vector3(t ? 1.7 : 2.6, 0.5, t ? 1.7 : 2.6)));
  for (let n = 0; n < 26; n++) {
    const t = 0.04 + rand() * 0.92;
    const p = at(t);
    const r = 3 - 0.9 * t;
    const q = { x: p.x + (rand() - 0.5) * 2, y: p.y + r * 0.92, z: p.z + (rand() - 0.5) * 2 };
    const pick = rand();
    if (pick < 0.45) batch.add('moss', KNOB, mat(q.x, q.y - 0.2, q.z, 1.8 + rand() * 1.6, 0.6, 1.5, 0, rand() * 6, 0));
    else if (pick < 0.75) addFern(batch, q.x, q.y, q.z, rand);
    else {
      batch.add('mushroomPale', CYL, mat(q.x, q.y + 0.5, q.z, 0.28, 1.4, 0.28));
      batch.add('mushroom', SPHERE, mat(q.x, q.y + 1.3, q.z, 1.05, 0.6, 1.05));
    }
    if (rand() < 0.5) vine(batch, new THREE.Vector3(p.x, p.y - r * 0.8, p.z), 1.5 + rand() * 1.6, rand, new THREE.Vector3(0.2, 0, 0.2));
  }
  for (const t of [0, 1]) {
    const p = at(t);
    const g = ground(p.x, p.z);
    const tall = p.y - g;
    for (let n = 0; n < 7; n++) {
      const u = n / 6;
      const r = 4.6 - 1.4 * u;
      batch.add(n % 2 ? 'rock' : 'templeDark', ROCK, mat(p.x + (rand() - 0.5) * 2, g - 1 + (tall - 1.5) * u, p.z + (rand() - 0.5) * 2, r, Math.max(1.8, tall * 0.2), r, rand() * 0.3, rand() * 6, rand() * 0.3));
    }
    clump(batch, { x: p.x, y: p.y + 2.6, z: p.z }, 3.4, rand);
  }
}

const FLOWERS = ['flowerPink', 'flowerRed', 'flowerYellow', 'blossomViolet', 'flowerWhite'];

function hibiscus(batch, x, y, z, rand, size) {
  addBush(batch, x, y, z, rand);
  const key = FLOWERS[Math.floor(rand() * FLOWERS.length)];
  const blooms = 3 + Math.floor(rand() * 4);
  const turn = new THREE.Quaternion();
  const face = new THREE.Euler();
  for (let b = 0; b < blooms; b++) {
    const a = (b / blooms) * 6.28 + rand();
    const out = size * (0.8 + rand() * 0.9);
    face.set(-0.35 - rand() * 0.5, -a + Math.PI / 2, 0, 'YXZ');
    turn.setFromEuler(face);
    const base = new THREE.Matrix4().compose(new THREE.Vector3(x + Math.cos(a) * out, y + size * (1.5 + rand() * 1.1), z + Math.sin(a) * out), turn, new THREE.Vector3(size, size, size)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    for (let p = 0; p < 5; p++) batch.add(key, PETAL, base.clone().multiply(mat(0, 0, 0, 0.62, 0.62, 0.62, -0.25, (p / 5) * 6.283, 0)));
    batch.add(key === 'flowerYellow' ? 'flowerRed' : 'flowerYellow', KNOB, base.clone().multiply(mat(0, 0.14, 0, 0.2, 0.24, 0.2)));
  }
}

function lilies(batch, track, rand) {
  const { launch, lip } = track.river.land;
  for (let s = 20; s < track.length - 20; s += 7 + rand() * 9) {
    if ((s > launch - 50 && s < lip + 40) || track.inTunnel(s + 30) || track.inTunnel(s - 30) || track.inTunnel(s)) continue;
    if (track.river.drops.some((d) => Math.abs(d.s - s) < 26)) continue;
    const i = track.wrap(Math.round(s / track.spacing));
    const side = rand() < 0.5 ? -1 : 1;
    const count = 3 + Math.floor(rand() * 5);
    for (let n = 0; n < count; n++) {
      const j = track.wrap(i + Math.round((rand() - 0.5) * 5));
      const r = 0.55 + rand() * 0.75;
      const p = track.point(j, side * (track.hw[j] - 1.3 + r + rand() * 1.6));
      const y = track.level(track.sAt[track.norm(j)]) + 0.16;
      batch.add(rand() < 0.5 ? 'lily' : 'lilyDark', PAD, mat(p.x, y, p.z, r, 0.1, r, 0, rand() * 6, 0));
      if (rand() > 0.34) continue;
      const key = rand() < 0.6 ? 'flowerPink' : 'flowerWhite';
      for (let q = 0; q < 7; q++) batch.add(key, PETAL, mat(p.x, y + 0.14, p.z, 0.42, 0.42, 0.42, -0.75, (q / 7) * 6.283, 0));
      batch.add('flowerYellow', KNOB, mat(p.x, y + 0.3, p.z, 0.2, 0.2, 0.2));
    }
  }
}

function feathered(parts) {
  const pieces = parts.map(([geometry, color, matrix]) => {
    const piece = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(matrix);
    piece.deleteAttribute('uv');
    const tint = new THREE.Color(color);
    const colors = new Float32Array(piece.attributes.position.count * 3);
    for (let k = 0; k < colors.length; k += 3) colors.set([tint.r, tint.g, tint.b], k);
    return piece.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  });
  const merged = mergeGeometries(pieces);
  const mesh = new THREE.Mesh(merged, toon(0xffffff, { vertexColors: true }));
  mesh.add(new THREE.Mesh(merged, outlineMaterial(0.05)));
  return mesh;
}

function macaw(body, wing, tip) {
  const bird = feathered([
    [SPHERE, body, mat(0, 0, 0, 0.5, 0.48, 1.15)],
    [SPHERE, body, mat(0, 0.24, 1.15, 0.42, 0.42, 0.46)],
    [SPHERE, 0xf6f0de, mat(0, 0.22, 1.33, 0.36, 0.3, 0.32)],
    [ROOF, 0x2a2622, mat(0, 0.2, 1.5, 0.2, 0.52, 0.2, 2)],
    [BOX, wing, mat(0, -0.05, -1.9, 0.42, 0.1, 2.2)],
    [BOX, tip, mat(0, -0.03, -3, 0.26, 0.12, 1.3)],
  ]);
  const wings = [-1, 1].map((side) => {
    const pivot = feathered([
      [BOX, body, mat(side * 0.7, 0, 0.2, 1.4, 0.12, 1.15)],
      [BOX, wing, mat(side * 1.9, 0, 0.05, 1.2, 0.11, 1)],
      [BOX, tip, mat(side * 2.85, 0, -0.15, 0.9, 0.1, 0.7, 0, side * 0.25, 0)],
    ]);
    pivot.position.set(side * 0.3, 0.15, 0.1);
    bird.add(pivot);
    return { pivot, side };
  });
  return { bird, wings };
}

const PLUMAGE = [[0xe2322e, 0xffc93c, 0x2f6fd0], [0x2f7fe0, 0xffc93c, 0x1f4fa8], [0x3fbf4a, 0xe2322e, 0x2f6fd0]];

function macaws(group, track, rand) {
  const birds = [90, 240, 520, 760, 980, 1180, 1420].flatMap((s, f) => {
    const i = track.wrap(Math.round(s / track.spacing));
    const level = track.level(s);
    return [0, 1, 2].map((n) => {
      const { bird, wings } = macaw(...PLUMAGE[(f + n) % 3]);
      bird.scale.setScalar(1.15);
      group.add(bird);
      return { bird, wings, x: track.px[i], z: track.pz[i], y: level + 23 + f % 3 * 2, wide: 30 + rand() * 6, lag: n * 0.085 + f, row: (n - 1) * 3.4, beat: 8 + rand() * 2 };
    });
  });
  const place = (b, a) => ({ x: b.x + Math.cos(a) * (b.wide + b.row), y: b.y + 2.4 * Math.sin(a * 2 + b.lag), z: b.z + Math.sin(a) * (b.wide * 1.5 + b.row) });
  return (t) => {
    for (const b of birds) {
      const a = t * 0.26 - b.lag;
      const here = place(b, a);
      const next = place(b, a + 0.04);
      b.bird.position.set(here.x, here.y, here.z);
      b.bird.lookAt(next.x, next.y, next.z);
      const glide = smooth(-0.2, 0.3, Math.sin(t * 0.7 + b.lag * 9));
      const flap = (0.12 + 0.6 * glide) * Math.sin(t * b.beat + b.lag * 20) + 0.14;
      for (const { pivot, side } of b.wings) pivot.rotation.z = side * flap;
    }
  };
}

function sunbeams(group, track, rand) {
  const g = new THREE.PlaneGeometry(1, 1, 6, 8).translate(0, 0.5, 0);
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let k = 0; k < pos.count; k++) {
    const y = pos.getY(k);
    const fade = smooth(0, 0.35, y) * smooth(1, 0.6, y) * smooth(0.5, 0.1, Math.abs(pos.getX(k)));
    colors.set([fade, fade * 0.93, fade * 0.6], k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const { launch, lip } = track.river.land;
  const materials = [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  for (const material of materials) {
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
        vec3 across = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
        vec3 gaze = normalize(cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz);
        vColor *= smoothstep(0.3, 0.75, abs(dot(across, gaze)));`);
    };
  }
  for (let s = 30; s < track.length; s += 52 + rand() * 40) {
    if (track.inTunnel(s + 40) || track.inTunnel(s - 40) || track.inTunnel(s) || Math.abs(s - launch) < 90 || Math.abs(s - lip) < 60) continue;
    const i = track.wrap(Math.round(s / track.spacing));
    const side = rand() < 0.5 ? -1 : 1;
    for (let n = 0; n < 3; n++) {
      const p = track.point(track.wrap(i + n * 2), side * (track.hw[i] + 2 + n * 3 + rand() * 3));
      const ray = new THREE.Mesh(g, materials[n]);
      ray.position.set(p.x, track.level(s) + 0.5, p.z);
      ray.scale.set(4 + rand() * 5, 30, 1);
      ray.rotation.set(0, Math.atan2(track.tx[i], track.tz[i]), side * -0.42, 'YXZ');
      ray.renderOrder = 3;
      group.add(ray);
    }
  }
  return (t) => materials.forEach((m, n) => { m.opacity = 0.2 + 0.06 * Math.sin(t * 0.6 + n * 2.1); });
}

const BLOSSOMS = [['blossomPink', 'blossomPink', 'blossomHot'], ['blossomGold', 'blossomSun', 'blossomGold'], ['blossomViolet', 'blossomLilac', 'blossomViolet']];

function openSpot(track, surface, trees, taken, steep, { from, to, out, side = 0 }) {
  let best = null;
  for (let s = from; s <= to; s += 4) {
    const i = track.wrap(Math.round(s / track.spacing));
    for (const bank of side ? [side] : [-1, 1]) {
      for (const reach of out) {
        const p = track.point(i, bank * (track.hw[i] + reach));
        if (surface.sample(p.x, p.z).edge < reach - 1 || steep(p.x, p.z)) continue;
        let room = 30;
        for (const q of trees) room = Math.min(room, Math.hypot(q.x - p.x, q.z - p.z));
        for (const q of taken) room = Math.min(room, Math.hypot(q.x - p.x, q.z - p.z) - q.clear);
        if (!best || room > best.room) best = { x: p.x, z: p.z, s, i, side: bank, room };
      }
    }
  }
  return best;
}

export function dressJungle({ batch, under, group, track, surface, ground, trees, sites, steep }) {
  const rand = mulberry32(90210);
  const moves = [];
  const taken = [...sites];
  for (const at of sites) {
    if (at.kind === 'temple') for (const torch of temple(batch, at, rand)) moves.push(brazier(group, torch, 1.5));
    else if (at.kind === 'hut') stiltHut(batch, at, track.level(at.s), rand);
  }
  for (const [from, to] of [[440, 520], [560, 640], [690, 770], [960, 1040], [1390, 1440]]) {
    const spot = openSpot(track, surface, trees, taken, steep, { from, to, out: [10, 12, 14] });
    if (!spot) continue;
    const back = track.wrap(spot.i - Math.round(34 / track.spacing));
    stoneHead(batch, { ...spot, y: ground(spot.x, spot.z) + 0.6 }, Math.atan2(track.px[back] - spot.x, track.pz[back] - spot.z), 6 + rand(), rand);
    taken.push({ ...spot, clear: 8 });
  }
  const wreck = openSpot(track, surface, trees, taken, steep, { from: 1130, to: 1215, out: [15, 18, 21] });
  if (wreck) {
    cargoPlane(batch, { ...wreck, y: ground(wreck.x, wreck.z) }, Math.atan2(-wreck.side * track.nx[wreck.i], -wreck.side * track.nz[wreck.i]) + 0.9, rand);
    taken.push({ ...wreck, clear: 9 });
  }
  ropeBridge(batch, track, ground, 262, 15, rand);
  fallenGiant(batch, track, ground, 1165, 19, rand);
  lilies(under, track, rand);
  for (let n = 0, tries = 0; n < 230 && tries < 1400; tries++) {
    const i = Math.floor(rand() * track.N);
    const s = i * track.spacing;
    const side = rand() < 0.5 ? -1 : 1;
    const out = 1.5 + rand() * 9 + (track.formAt(s) ? 2.5 : 0);
    const p = track.point(i, side * (track.hw[i] + out));
    if (surface.sample(p.x, p.z).edge < out - 0.5 || steep(p.x, p.z) || track.inTunnel(s + 50) || track.inTunnel(s) || track.inTunnel(s - 50)) continue;
    if (taken.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < Math.min(o.clear, 8))) continue;
    hibiscus(under, p.x, ground(p.x, p.z), p.z, rand, 1 + rand() * 0.5);
    n++;
  }
  for (let n = 0, tries = 0; n < 52 && tries < 700; tries++) {
    const i = Math.floor(rand() * track.N);
    const s = i * track.spacing;
    const side = rand() < 0.5 ? -1 : 1;
    const out = 24 + rand() * 20;
    const p = track.point(i, side * (track.hw[i] + out));
    if (surface.sample(p.x, p.z).edge < 23 || steep(p.x, p.z) || track.inTunnel(s + 50) || track.inTunnel(s) || track.inTunnel(s - 50)) continue;
    if (taken.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < o.clear + 6)) continue;
    const keys = BLOSSOMS[n % BLOSSOMS.length];
    tree(batch, p.x, ground(p.x, p.z), p.z, rand, { height: 19 + rand() * 8, girth: 0.9, reach: 5.6 + rand() * 1.6, branches: 4, layers: 2, pick: (r) => keys[Math.floor(r() * keys.length)] });
    n++;
  }
  for (const at of sites) {
    if (at.kind !== 'temple') continue;
    for (let n = 0; n < 26; n++) {
      const a = (n / 26) * 6.283;
      const x = at.x + Math.cos(a) * 39;
      const z = at.z + Math.sin(a) * 39;
      if (surface.sample(x, z).edge < 5) continue;
      if (n % 2) addBanana(under, x, ground(x, z), z, rand, true);
      else hibiscus(under, x, ground(x, z), z, rand, 1.4);
    }
  }
  moves.push(macaws(group, track, rand), sunbeams(group, track, rand));
  return (t) => moves.forEach((move) => move(t));
}
