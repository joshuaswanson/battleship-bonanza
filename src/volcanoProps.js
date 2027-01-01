import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon, glow, outlineMaterial } from './toon.js';
import { mat, ROCK, SPHERE } from './world.js';
import { noise, smooth } from './mapKit.js';
import { kit, hazardBand, lampPost } from './volcanoBase.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 14);
const CONE = new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
const SHARD = new THREE.CylinderGeometry(0.35, 1, 1, 5).translate(0, 0.5, 0);
const TOOTH = new THREE.CylinderGeometry(0.8, 1, 1, 6);
const UP = new THREE.Vector3(0, 1, 0);

export const PROP_COLORS = {
  white: 0xf1ede2,
  silo: 0x3a1518,
  siloLight: 0xff8a2a,
  sulfur: 0xe8c93a,
  sulfurDark: 0xb08a2a,
  crystal: 0xff6a1f,
  crystalHot: 0xffb640,
  crate: 0xb98a4e,
  crateDark: 0x7d5a30,
  cable: 0x20262e,
};

const STONE = { base: 0xb8ad98, pale: 0xd6ccb6, dark: 0x6f675c, pit: 0x17131a, moss: 0x5e9e26, tooth: 0xeee2c6, eye: 0xff7a1a, pupil: 0xffe08a };
const CINDER = { base: 0x8a7470, pale: 0xb09690, dark: 0x54403f, pit: 0x1a0c0e, moss: 0x9a4a30, tooth: 0xe2cdb4, eye: 0xff5a10, pupil: 0xffd878 };

const hump = (x, y, cx, cy, rx, ry) => Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));

function skullGeometry(tones) {
  const sphere = new THREE.IcosahedronGeometry(1, 30);
  sphere.deleteAttribute('normal');
  sphere.deleteAttribute('uv');
  const g = mergeVertices(sphere);
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const tint = new THREE.Color();
  const shades = Object.fromEntries(Object.entries(tones).map(([key, value]) => [key, new THREE.Color(value)]));
  for (let k = 0; k < pos.count; k++) {
    const x0 = pos.getX(k);
    const y0 = pos.getY(k);
    const z0 = pos.getZ(k);
    const ax = Math.abs(x0);
    const front = smooth(0.1, 0.5, z0);
    const low = smooth(0.05, 0.75, -y0);
    const slant = (ax - 0.34) * 0.42;
    const eye = Math.hypot((ax - 0.35) / 0.235, (y0 + 0.04 - slant) / 0.2);
    const socket = front * (1 - smooth(0.72, 1.08, eye));
    const nose = front * (1 - smooth(0.7, 1.05, Math.hypot(x0 / (0.05 + 0.3 * Math.max(0, -0.2 - y0)), (y0 + 0.36) / 0.16)));
    const brow = front * hump(ax, y0, 0.34, 0.24 + slant, 0.3, 0.09);
    const cheek = smooth(-0.2, 0.3, z0) * hump(ax, y0, 0.66, -0.26, 0.2, 0.15);
    const temple = smooth(-0.3, 0.3, z0) * hump(ax, y0, 0.86, 0.16, 0.2, 0.26);
    const lumps = 0.035 * Math.sin(x0 * 7 + y0 * 5) * Math.sin(z0 * 6 - y0 * 4);
    const wide = 0.9 - 0.34 * low + 0.1 * cheek - 0.09 * temple;
    const x = x0 * (wide + lumps);
    const y = Math.max(-0.78, y0 * (1 + lumps) * 1.02);
    const z = z0 * (1.04 - 0.12 * low + lumps) + 0.13 * brow + 0.1 * cheek - 0.46 * socket - 0.26 * nose;
    pos.setXYZ(k, x, y, z);
    const crack = Math.abs(Math.sin(x0 * 5 + 2.4 * Math.sin(y0 * 4 + z0 * 3)) + 0.5 * Math.sin(y0 * 9 - z0 * 5));
    const mottled = noise(x0 * 130 + 40, y0 * 110 + z0 * 90);
    tint.copy(mottled > 0.6 ? shades.pale : mottled < 0.36 ? shades.dark : shades.base);
    if (mottled < 0.36) tint.lerp(shades.base, 0.55);
    if (crack < 0.05) tint.copy(shades.dark);
    if (y0 > 0.3 && y0 + 0.5 * (noise(x0 * 210 + 300, z0 * 210 + y0 * 60) - 0.5) + 0.16 * Math.sin(x0 * 6 + z0 * 3) > 0.74) tint.copy(shades.moss);
    if (socket > 0.35 || nose > 0.35) tint.copy(shades.pit);
    else if (socket > 0.03 || nose > 0.03) tint.copy(shades.dark);
    colors.set([tint.r, tint.g, tint.b], k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

const JAW_Y = -1.36;
const jawPoint = (t) => {
  const a = (t - 0.5) * 2.5;
  return { x: Math.sin(a) * 0.55, z: 0.1 + Math.cos(a) * 0.72, yaw: a };
};

const skulls = new Map();

function assembly(thickness) {
  const group = new THREE.Group();
  const parts = new Map();
  const put = (geometry, material, matrix, lined = true) => {
    const part = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const name of Object.keys(part.attributes)) if (name !== 'position' && name !== 'normal') part.deleteAttribute(name);
    if (!parts.has(material)) parts.set(material, { lined, pieces: [] });
    parts.get(material).pieces.push(part.applyMatrix4(matrix));
  };
  const finish = () => {
    for (const [material, { lined, pieces }] of parts) {
      const merged = mergeGeometries(pieces);
      group.add(new THREE.Mesh(merged, material));
      if (lined) group.add(new THREE.Mesh(merged, outlineMaterial(thickness)));
    }
    return group;
  };
  return { group, put, finish };
}

export function giantSkull(kind, scale) {
  const tones = kind === 'lava' ? CINDER : STONE;
  if (!skulls.has(kind)) skulls.set(kind, skullGeometry(tones));
  const { group, put, finish } = assembly(0.016);
  const head = new THREE.Mesh(skulls.get(kind), toon(0xffffff, { vertexColors: true }));
  head.add(new THREE.Mesh(skulls.get(kind), outlineMaterial(0.016)));
  group.add(head);
  const bone = toon(tones.base);
  const tooth = toon(tones.tooth);
  const pit = toon(tones.pit);
  put(BOX, pit, mat(0, -1.02, 0.12, 0.86, 0.62, 0.86), false);
  for (let k = 0; k < 9; k++) {
    const t = (k + 0.5) / 9;
    const p = jawPoint(t);
    const fang = k === 1 || k === 7 ? 1.55 : 1;
    put(TOOTH, tooth, mat(p.x * 0.98, -0.76 - 0.09 * fang, p.z, 0.075, 0.2 * fang, 0.055, 0, p.yaw, 0));
  }
  for (let k = 0; k < 11; k++) {
    const p = jawPoint((k + 0.5) / 11);
    const side = Math.abs(k - 5) / 5;
    put(BOX, bone, mat(p.x * 1.06, JAW_Y + 0.12 * side ** 3, p.z, 0.22, 0.26 + 0.12 * side, 0.26, 0, p.yaw, 0));
    if (k !== 4 && k !== 5 && k !== 6) put(TOOTH, tooth, mat(p.x, JAW_Y + 0.21 + 0.14 * side ** 3, p.z, 0.066, 0.17, 0.05, 0, p.yaw, 0));
  }
  for (const side of [-1, 1]) {
    put(BOX, bone, mat(side * 0.6, -0.95, 0.12, 0.2, 0.75, 0.34, 0.1, 0, side * 0.06));
    put(SPHERE, glow(tones.eye), mat(side * 0.33, -0.06, 0.62, 0.15, 0.13, 0.12), false);
    put(SPHERE, glow(tones.pupil), mat(side * 0.325, -0.06, 0.71, 0.07, 0.07, 0.06), false);
  }
  finish();
  group.scale.setScalar(scale);
  return group;
}

export const MOUTH = { y: JAW_Y + 0.14, z: 0.8 };

export function placeSkull(parent, kind, scale, spot, yaw, tilt = 0) {
  const skull = giantSkull(kind, scale);
  skull.position.set(spot.x, spot.y, spot.z);
  skull.rotation.set(tilt, yaw, 0, 'YXZ');
  parent.add(skull);
  skull.updateMatrixWorld(true);
  return skull.localToWorld(new THREE.Vector3(0, MOUTH.y, MOUTH.z));
}

function tube(points, radius, steps = 20) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, steps, 1, 9, false);
  const pos = g.attributes.position;
  const centre = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    curve.getPointAt(t, centre);
    for (let j = 0; j <= 9; j++) {
      const k = i * 10 + j;
      v.fromBufferAttribute(pos, k).sub(centre).multiplyScalar(radius(t)).add(centre);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

const ROPE_SEAT = 1150;
const TOWER_OUT = 15;
const ROPE_HEIGHT = 46;

export function cableCar(batch, trim, group, track, pointAt, height) {
  const level = track.level(ROPE_SEAT);
  const i = track.wrap(Math.round(ROPE_SEAT / track.spacing));
  const yaw = track.heading(i);
  const heads = [-1, 1].map((side) => {
    const p = pointAt(track, ROPE_SEAT, side * (track.hw[i] + TOWER_OUT));
    const ground = height(p.x, p.z);
    const k = kit(batch, trim, p.x, 0, p.z, yaw);
    const top = level + ROPE_HEIGHT;
    k.put('concrete', BOX, 0, ground, 0, 11, 5, 11);
    k.put('concreteDark', BOX, 0, ground + 2.7, 0, 11.6, 0.8, 11.6);
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.beam('villain', [x * 4, ground + 2, z * 4], [x * 1.5, top, z * 1.5], 0.7);
    const tiers = 5;
    for (let n = 0; n < tiers; n++) {
      const w = (u) => 4 - 2.5 * u;
      const u0 = n / tiers;
      const u1 = (n + 1) / tiers;
      const y = (u) => ground + 2 + (top - ground - 2) * u;
      for (const [ax, az, bx, bz] of [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]]) {
        k.beam('steel', [ax * w(u0), y(u0), az * w(u0)], [bx * w(u1), y(u1), bz * w(u1)], 0.3);
        k.beam('steel', [ax * w(u1), y(u1), az * w(u1)], [bx * w(u1), y(u1), bz * w(u1)], 0.36);
      }
    }
    k.put('steelDark', BOX, 0, top + 0.6, 0, 5, 1.6, 13);
    for (const z of [-5, 5]) k.put('hazard', CYL, 0, top + 1.9, z, 1.5, 0.7, 1.5, 0, 0, 0);
    k.glow('beacon', SPHERE, 0, top + 3.6, 0, 0.7);
    return { x: p.x, z: p.z, y: top + 1.9 };
  });
  const [a, b] = heads;
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const sag = (t) => a.y + (b.y - a.y) * t - 15 * t * (1 - t);
  const along = { x: -(b.z - a.z) / length, z: (b.x - a.x) / length };
  const at = (lane, t) => new THREE.Vector3(a.x + (b.x - a.x) * t + along.x * lane, sag(t), a.z + (b.z - a.z) * t + along.z * lane);
  for (const lane of [-5, 5]) batch.add('cable', tube([0, 0.25, 0.5, 0.75, 1].map((t) => at(lane, t)), () => 0.16, 16));
  const cars = [-5, 5].map((lane) => {
    const car = cabin();
    car.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    group.add(car);
    return { car, lane };
  });
  return (t) => {
    for (const { car, lane } of cars) {
      const swing = 0.5 - 0.5 * Math.cos(t * 0.13 + (lane > 0 ? Math.PI : 0));
      car.position.copy(at(lane, 0.06 + 0.88 * swing));
      car.rotation.z = 0.05 * Math.sin(t * 1.3 + lane);
    }
  };
}

function cabin() {
  const { put, finish } = assembly(0.09);
  const red = toon(0xc62838);
  const dark = toon(0x2e3744);
  put(BOX, dark, mat(0, -2, 0, 0.3, 4.4, 0.3));
  put(BOX, dark, mat(0, 0.1, 0, 0.7, 0.7, 2.4));
  put(BOX, red, mat(0, -7, 0, 4.6, 2.3, 7));
  put(BOX, toon(0xc9ced3), mat(0, -4.2, 0, 4.9, 0.7, 7.4));
  put(BOX, glow(0x8fd8ea), mat(0, -5.3, 0, 4.3, 1.9, 6.7), false);
  for (const x of [-2.2, 2.2]) for (const z of [-3.3, 0, 3.3]) put(BOX, red, mat(x, -5.3, z, 0.35, 1.9, 0.4));
  put(BOX, glow(0xffd23f), mat(0, -7.1, 3.56, 1.5, 0.9, 0.1), false);
  return finish();
}

function bannerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const c = canvas.getContext('2d');
  c.fillStyle = '#c62838';
  c.fillRect(0, 0, 128, 256);
  c.fillStyle = '#7a1524';
  c.fillRect(0, 0, 11, 256);
  c.fillRect(117, 0, 11, 256);
  c.fillStyle = '#ffb02e';
  c.fillRect(15, 0, 5, 256);
  c.fillRect(108, 0, 5, 256);
  c.fillStyle = '#fff1d6';
  c.beginPath();
  c.ellipse(64, 98, 35, 33, 0, 0, Math.PI * 2);
  c.fill();
  c.fillRect(44, 118, 40, 28);
  c.fillStyle = '#c62838';
  for (const x of [52, 63, 74]) c.fillRect(x, 132, 3, 14);
  c.fillStyle = '#22141c';
  for (const side of [-1, 1]) {
    c.save();
    c.translate(64 + side * 15, 100);
    c.rotate(side * -0.3);
    c.beginPath();
    c.ellipse(0, 0, 11, 9, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  c.beginPath();
  c.moveTo(64, 110);
  c.lineTo(58, 121);
  c.lineTo(70, 121);
  c.fill();
  c.fillStyle = '#ffb02e';
  c.beginPath();
  c.moveTo(64, 166);
  c.lineTo(92, 206);
  c.lineTo(36, 206);
  c.fill();
  c.fillStyle = '#c62838';
  c.beginPath();
  c.moveTo(64, 180);
  c.lineTo(71, 190);
  c.lineTo(57, 190);
  c.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function skullCloth() {
  const cloth = new THREE.PlaneGeometry(6.4, 12.8, 6, 10).translate(0, -6.4, 0);
  const pos = cloth.attributes.position;
  for (let k = 0; k < pos.count; k++) if (pos.getY(k) < -12.7) pos.setY(k, -12.8 + 2 * (1 - Math.abs(pos.getX(k)) / 3.2));
  cloth.computeVertexNormals();
  const clock = { value: 0 };
  const material = toon(0xffffff, { map: bannerTexture(), side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float hang = -position.y / 12.8;
      transformed.z += hang * (0.7 * sin(uTime * 1.7 + position.y * 0.45 + modelMatrix[3].x) + 0.25 * sin(uTime * 3.1 + position.x * 0.9));`);
  };
  return { cloth, material, clock };
}

export function skullBanners(batch, group, track, pointAt, height, blocked, bridges, gates) {
  const { cloth, material, clock } = skullCloth();
  for (const [s, side] of [[1290, -1], [1290, 1], [1345, -1], [1345, 1], [1400, -1], [1400, 1]]) {
    const i = track.wrap(Math.round(s / track.spacing));
    const hw = track.hw[i];
    const p = pointAt(track, s, side * (hw + 3.2));
    const post = pointAt(track, s, side * (hw + 9.5));
    if (blocked(post.x, post.z)) continue;
    const level = track.level(s);
    const ground = height(post.x, post.z);
    const top = Math.max(level + 17, ground + 5);
    const mesh = new THREE.Mesh(cloth, material);
    mesh.position.set(p.x, top - 0.6, p.z);
    mesh.rotation.y = Math.atan2(-track.tx[i], -track.tz[i]);
    group.add(mesh);
    const k = kit(batch, batch, post.x, 0, post.z, Math.atan2(track.px[i] - post.x, track.pz[i] - post.z));
    k.put('steelDark', CYL, 0, (ground + top) / 2, 0, 0.5, top - ground + 3, 0.5);
    k.beam('steelDark', [0, top, -0.5], [0, top, 10], 0.5);
    k.beam('steelDark', [0, top - 4.5, 0], [0, top - 0.2, 4.5], 0.34);
    k.put('hazard', SPHERE, 0, top, 10.2, 0.7);
  }
  for (const s of bridges) {
    const i = track.wrap(Math.round(s / track.spacing));
    for (const lateral of [-15, 0, 15]) {
      const p = pointAt(track, s - 5.2, lateral);
      const mesh = new THREE.Mesh(cloth, material);
      mesh.scale.setScalar(0.62);
      mesh.position.set(p.x, track.level(s) + 23, p.z);
      mesh.rotation.y = Math.atan2(-track.tx[i], -track.tz[i]);
      group.add(mesh);
    }
  }
  for (const { x, y, z, yaw } of gates) {
    const mesh = new THREE.Mesh(cloth, material);
    mesh.scale.setScalar(1.15);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    group.add(mesh);
  }
  return (t) => { clock.value = t; };
}

export function riverQuays(batch, trim, track, pointAt, height, spots) {
  for (const { s, side, type } of spots) {
    if (s < 560 || s > 1480) continue;
    const i = track.wrap(Math.round(s / track.spacing));
    const p = pointAt(track, s, side * (track.hw[i] + 5));
    const level = track.level(s);
    if (height(p.x, p.z) > level + 15) continue;
    const k = kit(batch, trim, p.x, level, p.z, Math.atan2(-side * track.nx[i], -side * track.nz[i]));
    const wide = 26;
    const deck = 3.2;
    k.put('concrete', BOX, 0, deck - 2.6, 0, wide, 5.2, 9);
    k.put('concreteDark', BOX, 0, deck + 0.1, 0, wide + 0.8, 0.6, 9.6);
    hazardBand(k, 0, deck - 0.9, 4.66, wide);
    for (const x of [-10, -3.4, 3.4, 10]) {
      k.put('cable', CYL, x, deck - 2.4, 4.7, 1.15, 0.9, 1.15, Math.PI / 2);
      k.put('concreteDark', CYL, x, deck - 2.4, 4.9, 0.5, 0.9, 0.5, Math.PI / 2);
    }
    for (const x of [-11.4, 11.4]) {
      k.put('villain', CYL, x, deck + 1, 3.2, 0.55, 1.4, 0.55);
      k.put('villain', CYL, x, deck + 1.8, 3.2, 0.85, 0.35, 0.85);
    }
    const crates = [[-8, 1.5, 3], [-4.8, 1.2, 2.4], [-7.6, 4.3, 2.4]];
    crates.forEach(([x, y, size], n) => {
      const yaw = (n - 1) * 0.16;
      k.put('crate', BOX, x, deck + 0.3 + y, -1.2, size, size, size, 0, yaw, 0);
      for (const edge of [-0.42, 0.42]) k.put('crateDark', BOX, x, deck + 0.3 + y + edge * size, -1.2, size * 1.05, size * 0.14, size * 1.05, 0, yaw, 0);
    });
    for (const [x, z] of [[-1.4, -1.6], [0.5, -2.1], [-0.4, 0.1]]) {
      k.put(type === 'fuel' ? 'hazard' : 'villain', CYL, x, deck + 1.75, z, 0.95, 2.7, 0.95);
      k.put('steelDark', CYL, x, deck + 1.1, z, 1, 0.22, 1);
      k.put('steelDark', CYL, x, deck + 2.4, z, 1, 0.22, 1);
    }
    k.put('hazard', CYL, 7, deck + 1.1, -0.6, 1.8, 1.6, 1.8);
    k.put('hazard', BOX, 7, deck + 7.5, -0.6, 1.1, 12, 1.1);
    k.put('villain', BOX, 7, deck + 11.8, 0, 2.4, 2.6, 2.8);
    k.beam('hazard', [7, deck + 12.6, 0], [3, deck + 17, 3.6], 0.8);
    k.beam('cable', [7, deck + 15.4, -0.8], [3, deck + 17, 3.6], 0.14);
    k.beam('cable', [7, deck + 12.8, -0.8], [7, deck + 15.6, -0.8], 0.5);
    k.beam('cable', [3, deck + 17, 3.6], [3, deck + 9.6, 3.6], 0.14);
    k.put('crate', BOX, 3, deck + 8.6, 3.6, 2, 2, 2, 0, 0.4, 0);
    k.put('crateDark', BOX, 3, deck + 8.6, 3.6, 2.1, 0.3, 2.1, 0, 0.4, 0);
    lampPost(k, 11.6, deck + 0.3, -2.6, 9);
  }
}

export function outfallPipe(batch, top, dx, dz) {
  const yaw = Math.atan2(dx, dz);
  const root = new THREE.Matrix4().makeRotationY(yaw).setPosition(top.x, top.y, top.z);
  const put = (key, geometry, ...m) => batch.add(key, geometry, root.clone().multiply(mat(...m)));
  put('steel', CYL, 0, 1.5, -4.6, 3.1, 9.6, 3.1, Math.PI / 2);
  put('villain', CYL, 0, 1.5, -0.2, 3.6, 1, 3.6, Math.PI / 2);
  put('steelDark', CYL, 0, 1.5, 0.28, 2.7, 0.2, 2.7, Math.PI / 2);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 6.283;
    put('hazard', SPHERE, Math.sin(a) * 3.2, 1.5 + Math.cos(a) * 3.2, 0.34, 0.34, 0.34, 0.34);
  }
}

export function sulfurVent(batch, x, y, z, rand, size) {
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * 6.3 + rand() * 0.4;
    const r = size * (0.5 + rand() * 0.5);
    batch.add(k % 3 ? 'sulfur' : 'sulfurDark', ROCK, mat(x + Math.cos(a) * size * 1.5, y + r * 0.1, z + Math.sin(a) * size * 1.5, r, r * 0.8, r, rand() * 3, rand() * 6, rand() * 3));
  }
  batch.add('mouth', CYL, mat(x, y + size * 0.14, z, size * 1.1, size * 0.3, size * 1.1));
}

export function crystalCluster(batch, x, y, z, rand, size) {
  for (let k = 0; k < 6; k++) {
    const a = k * 2.4 + rand();
    const lean = k ? 0.3 + rand() * 0.45 : 0.08;
    const h = size * (k ? 0.5 + rand() * 0.5 : 1.4);
    batch.add(k % 2 ? 'crystal' : 'crystalHot', SHARD, mat(x + Math.cos(a) * size * 0.3, y - 0.6, z + Math.sin(a) * size * 0.3, size * 0.2, h, size * 0.2, Math.sin(a) * lean, 0, -Math.cos(a) * lean));
  }
}

const RAIL_HEIGHT = 27;
const RAIL = [[690, -37], [725, -36], [765, -36], [795, -33], [818, -14], [836, 14], [858, 33], [890, 37], [925, 37], [962, 38]];
const RAIL_PYLONS = [725, 765, 795, 858, 890, 925];
const CARRIAGE = 13;

export function monorail(batch, trim, group, track, pointAt, height) {
  const level = track.level(830);
  const bank = (track.hw[track.wrap(Math.round(830 / track.spacing))] ?? 30) - 30;
  const points = RAIL.map(([s, lateral]) => {
    const p = pointAt(track, s, lateral + Math.sign(lateral) * bank);
    return new THREE.Vector3(p.x, level + RAIL_HEIGHT, p.z);
  });
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const length = curve.getLength();
  const here = new THREE.Vector3();
  const along = new THREE.Vector3();
  const frame = (u) => {
    curve.getPointAt(Math.min(1, Math.max(0, u)), here);
    curve.getTangentAt(Math.min(1, Math.max(0, u)), along);
    return Math.atan2(along.x, along.z);
  };
  const pieces = Math.round(length / 4);
  for (let k = 0; k < pieces; k++) {
    const yaw = frame((k + 0.5) / pieces);
    const span = length / pieces + 0.25;
    batch.add('white', BOX, mat(here.x, here.y - 1.6, here.z, 1.9, 3, span, 0, yaw, 0));
    batch.add('steelDark', BOX, mat(here.x, here.y + 0.1, here.z, 2.5, 0.5, span, 0, yaw, 0));
    trim.add('villain', BOX, mat(here.x, here.y - 1.7, here.z, 2.02, 0.5, span, 0, yaw, 0));
  }
  for (const at of RAIL_PYLONS) {
    const k0 = RAIL.findIndex(([s]) => s === at);
    const p = points[k0];
    const ahead = points[k0 + 1];
    const k = kit(batch, trim, p.x, 0, p.z, Math.atan2(ahead.x - p.x, ahead.z - p.z));
    const ground = height(p.x, p.z);
    const top = p.y - 3;
    k.put('concrete', BOX, 0, ground, 0, 5.4, 4, 5.4);
    k.beam('white', [0, ground, 0], [0, top - 6, 0], 2.2);
    for (const side of [-1, 1]) k.beam('white', [0, top - 8, 0], [side * 3.2, top, 0], 1.3);
    k.put('villain', BOX, 0, top - 0.2, 0, 8, 1, 2.4);
    if (at !== 795 && at !== 858) continue;
    for (const side of [-1, 1]) {
      k.beam('white', [side * 3.4, top, 0], [side * 1.2, top + 27, 0], 1.1);
      for (const reach of [-26, -15, 15, 26]) k.beam('cable', [side * 1.2, top + 26, 0], [side * 1.2, top + 1.6, reach], 0.16);
    }
    k.put('villain', BOX, 0, top + 27, 0, 4.4, 1.6, 1.8);
    k.glow('beacon', SPHERE, 0, top + 28.8, 0, 0.8);
  }
  for (const end of [0, 1]) {
    const yaw = frame(end) + (end ? 0 : Math.PI);
    const k = kit(batch, trim, here.x, 0, here.z, yaw);
    const ground = height(here.x, here.z);
    const deck = here.y - 0.6;
    k.put('concrete', BOX, 0, (ground + deck) / 2 - 3, -1, 9, deck - ground + 2, 12);
    k.put('concreteDark', BOX, 0, deck - 1.4, -1, 12.5, 1.6, 21);
    k.put('panelLight', BOX, 0, deck + 4, 8.8, 12, 9, 1.4);
    k.put('villain', BOX, 0, deck + 9.2, -1, 13.5, 1, 22);
    k.put('panelDark', BOX, 0, deck + 10, -1, 10, 0.8, 18);
    for (const x of [-5.6, 5.6]) {
      for (const z of [-10, -3, 4]) k.put('white', BOX, x, deck + 4, z, 0.8, 9.6, 0.8);
      k.glow('lit', BOX, x, deck + 8.2, -1, 0.3, 0.8, 19);
    }
    k.glow('beacon', SPHERE, 0, deck + 11.2, 6, 0.8);
  }
  const train = [1, 0, -1].map((slot) => {
    const car = carriage(slot);
    group.add(car);
    return { car, slot };
  });
  const margin = (CARRIAGE * 1.6) / length;
  return (t) => {
    const phase = (t / 13) % 2;
    const sweep = phase < 1 ? smooth(0.08, 0.92, phase) : 1 - smooth(0.08, 0.92, phase - 1);
    for (const { car, slot } of train) {
      car.rotation.y = frame(margin + (1 - 2 * margin) * sweep + (slot * (CARRIAGE + 0.4)) / length);
      car.position.copy(here);
    }
  };
}

function carriage(slot) {
  const { put, finish } = assembly(0.09);
  const white = toon(0xf1ede2);
  const red = toon(0xc62838);
  const dark = toon(0x2e3744);
  put(BOX, white, mat(0, 3.1, 0, 4.4, 4.2, CARRIAGE));
  put(BOX, red, mat(0, 5.5, 0, 3.7, 0.7, CARRIAGE));
  put(BOX, dark, mat(0, 0.8, 0, 4, 0.8, CARRIAGE - 0.6));
  for (const side of [-1, 1]) put(BOX, dark, mat(side * 1.75, -0.7, 0, 0.7, 2.6, CARRIAGE - 2));
  const window = glow(0xffe9a0);
  const stripe = glow(0xc62838);
  for (const side of [-1, 1]) {
    for (let n = -2; n <= 2; n++) put(BOX, window, mat(side * 2.22, 3.9, n * 2.4, 0.08, 1.4, 1.8), false);
    put(BOX, stripe, mat(side * 2.22, 2.1, 0, 0.08, 0.6, CARRIAGE), false);
  }
  if (slot) {
    const nose = slot * (CARRIAGE / 2);
    put(SPHERE, white, mat(0, 2.9, nose, 2.15, 2.1, 4.4));
    put(SPHERE, glow(0x1f3f5c), mat(0, 3.75, nose + slot * 0.55, 1.85, 1.15, 3.6), false);
    for (const side of [-1, 1]) put(SPHERE, glow(0xffe9a0), mat(side * 1.1, 2, nose + slot * 3.25, 0.42, 0.42, 0.42), false);
  }
  return finish();
}

export function doomsdayLaser(batch, trim, group, at, ground) {
  const k = kit(batch, trim, at.x, 0, at.z, at.yaw);
  k.put('concrete', CYL, 0, ground - 4, 0, 15, 16, 15);
  k.put('concreteDark', CYL, 0, ground + 4.2, 0, 15.6, 1, 15.6);
  k.put('steelDark', CYL, 0, ground + 5.6, 0, 11.5, 2.4, 11.5);
  for (let n = 0; n < 12; n++) {
    const a = (n / 12) * Math.PI * 2;
    k.glow(n % 2 ? 'hazard' : 'hazardDark', BOX, Math.sin(a) * 15, ground + 2.6, Math.cos(a) * 15, 7.6, 1.2, 0.5, 0, a, 0);
    if (n % 3 === 0) k.glow('beacon', SPHERE, Math.sin(a) * 14.2, ground + 5.2, Math.cos(a) * 14.2, 0.7);
  }
  const white = toon(0xf1ede2);
  const red = toon(0xc62838);
  const dark = toon(0x2e3744);
  const steel = toon(0x8f9aa6);
  const mount = assembly(0.12);
  mount.put(CYL, white, mat(0, 1.6, 0, 9.5, 3.2, 9.5));
  for (const side of [-1, 1]) {
    mount.put(BOX, white, mat(side * 7, 8.5, -1, 2.4, 13, 8));
    mount.put(BOX, red, mat(side * 7, 15.4, -1, 2.8, 1, 8.4));
    mount.put(CYL, red, mat(side * 8.4, 12, 0, 2.6, 1, 2.6, 0, 0, Math.PI / 2));
  }
  const turret = mount.finish();
  const gun = assembly(0.12);
  gun.put(CYL, white, mat(0, 0, -3, 5, 17, 5, Math.PI / 2));
  gun.put(SPHERE, red, mat(0, 0, -11.5, 5, 5, 4));
  gun.put(CYL, dark, mat(0, 0, 15, 2.1, 22, 2.1, Math.PI / 2));
  for (let n = 0; n < 4; n++) gun.put(CYL, n % 2 ? steel : red, mat(0, 0, 8.5 + n * 4.6, 4.3 - n * 0.42, 1.5, 4.3 - n * 0.42, Math.PI / 2));
  gun.put(new THREE.CylinderGeometry(4.6, 2, 5, 20, 1), white, mat(0, 0, 27.6, 1, 1, 1, Math.PI / 2));
  const barrel = gun.finish();
  barrel.position.y = 12;
  barrel.rotation.x = -0.5;
  const hot = new THREE.MeshBasicMaterial({ color: 0xff3a20 });
  const core = new THREE.Mesh(SPHERE, hot);
  core.position.z = 30.2;
  barrel.add(core);
  const coils = [6.2, 10.8, 15.4, 20].map((z) => {
    const coil = new THREE.Mesh(CYL, new THREE.MeshBasicMaterial({ color: 0xff3a20 }));
    coil.rotation.x = Math.PI / 2;
    coil.position.z = z;
    coil.scale.set(2.9, 0.9, 2.9);
    barrel.add(coil);
    return coil;
  });
  turret.add(barrel);
  turret.position.set(at.x, ground + 6.8, at.z);
  group.add(turret);
  const cold = new THREE.Color(0x7a1524);
  const lit = new THREE.Color(0xffb640);
  return (t) => {
    turret.rotation.y = at.yaw + 0.75 * Math.sin(t * 0.16);
    barrel.rotation.x = -0.5 + 0.12 * Math.sin(t * 0.23);
    const charge = (t * 0.45) % 1;
    coils.forEach((coil, n) => coil.material.color.lerpColors(cold, lit, Math.max(0, 1 - Math.abs(charge * 6 - n - 0.5))));
    core.scale.setScalar(2.1 + 1.1 * smooth(0.55, 0.95, charge) * (1 - smooth(0.97, 1, charge)));
  };
}

function lightCone() {
  const g = new THREE.CylinderGeometry(9, 1.3, 120, 20, 6, true).translate(0, 60, 0);
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let k = 0; k < pos.count; k++) {
    const fade = (1 - pos.getY(k) / 120) ** 1.6;
    colors.set([fade, fade * 0.9, fade * 0.68], k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export function searchlights(batch, trim, group, posts) {
  const cone = lightCone();
  const beam = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const heads = posts.map(({ x, z, ground, tall, yaw }, n) => {
    const k = kit(batch, trim, x, 0, z, yaw);
    k.put('concrete', BOX, 0, ground, 0, 6, 3, 6);
    for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.beam('steelDark', [cx * 2.2, ground, cz * 2.2], [cx * 1.5, ground + tall, cz * 1.5], 0.45);
    for (let y = 3; y < tall - 2; y += 4) {
      for (const side of [-1, 1]) {
        k.beam('steel', [-1.9, ground + y, side * 1.9], [1.9, ground + y + 3.4, side * 1.9], 0.26);
        k.beam('steel', [side * 1.9, ground + y, 1.9], [side * 1.9, ground + y + 3.4, -1.9], 0.26);
      }
    }
    k.put('villain', BOX, 0, ground + tall + 0.3, 0, 5.4, 0.8, 5.4);
    const lamp = assembly(0.08);
    lamp.put(CYL, toon(0x2e3744), mat(0, 0, 0, 1.9, 3, 1.9));
    lamp.put(CYL, toon(0xc62838), mat(0, 1.2, 0, 2.1, 0.6, 2.1));
    lamp.put(CYL, glow(0xfff3c4), mat(0, 1.6, 0, 1.6, 0.2, 1.6), false);
    const head = lamp.finish();
    const ray = new THREE.Mesh(cone, beam);
    ray.position.y = 1.7;
    ray.renderOrder = 4;
    head.add(ray);
    head.position.set(x, ground + tall + 2.8, z);
    head.rotation.order = 'YXZ';
    group.add(head);
    return { head, yaw, n };
  });
  return (t) => {
    for (const { head, yaw, n } of heads) {
      head.rotation.y = yaw + 0.9 * Math.sin(t * 0.31 + n * 1.9);
      head.rotation.x = 0.62 + 0.2 * Math.sin(t * 0.43 + n * 2.7);
    }
  };
}

const GATE = { half: 29, sill: 6, lintel: 47 };

export function siloGate(batch, trim, at, floor) {
  const k = kit(batch, trim, at.x, floor, at.z, at.yaw);
  const { half, sill, lintel } = GATE;
  const clear = half - 9;
  const tall = lintel - sill;
  const middle = (lintel + sill) / 2;
  for (const side of [-1, 1]) {
    k.put('concrete', BOX, side * (half - 4.5), lintel / 2 - 2, -24, 9, lintel + 6, 50);
    k.put('concreteDark', BOX, side * (half - 4.5), lintel / 2, 1.2, 5.4, lintel, 1);
    for (const y of [12, 24, 36]) k.put('concreteDark', BOX, side * (half - 4.5), y, 1, 9.6, 1.2, 1.4);
    const slab = side * (clear - 4.2);
    k.put('panelDark', BOX, slab, middle, -3.4, 9, tall, 3.2);
    k.put('steelDark', BOX, side * (clear - 8.9), middle, -3.2, 1, tall, 4);
    for (const y of [sill + 6, middle, lintel - 6]) k.put('panel', BOX, slab, y, -1.6, 8.6, 2.2, 0.8);
    for (let y = sill + 1.5, n = 0; y < lintel; y += 3, n++) k.glow(n % 2 ? 'hazard' : 'hazardDark', BOX, side * (clear - 8.9), y, -1.05, 1.1, 3, 0.3);
    k.glow('siloLight', BOX, side * (clear - 0.6), middle, -18, 0.5, tall - 4, 1.4);
    k.glow('siloLight', BOX, side * (clear - 0.6), middle, -28, 0.5, tall - 4, 1.4);
    k.put('villain', BOX, side * (half - 4.5), lintel + 11.4, -20, 10, 1.4, 44);
    k.glow('beacon', SPHERE, side * (half - 4.5), lintel + 13.6, -1, 1.2);
    k.put('steelDark', BOX, side * (half - 4.5), lintel + 12.4, -1, 2.4, 1, 2.4);
  }
  k.put('silo', BOX, 0, middle, -40, clear * 2, tall, 2);
  k.put('concreteDark', BOX, 0, sill / 2 - 3, -20, half * 2, sill + 6, 44);
  hazardBand(k, 0, sill - 1, 2.3, half * 2);
  k.put('concrete', BOX, 0, lintel + 5.5, -22, half * 2, 11, 46);
  k.put('steelDark', BOX, 0, lintel + 5.4, 1.1, half * 2 - 10, 5.4, 0.8);
  for (let n = 0; n < 8; n++) k.glow('lit', BOX, (n - 3.5) * 5.4, lintel + 5.4, 1.6, 4.3, 3.8, 0.3);
  k.put('villain', BOX, 0, lintel + 11.8, -20, half * 2 - 18, 1.6, 47);
  hazardBand(k, 0, lintel + 0.7, 1.3, clear * 2);
  for (const y of [18, 28, 38]) k.glow('siloLight', BOX, 0, y, -38.8, clear * 2 - 3, 0.9, 0.3);
  k.put('concreteDark', CYL, 0, sill + 1, -19, 10, 2, 10);
  k.put('white', CYL, 0, sill + 15, -19, 4.4, 24, 4.4);
  k.put('villain', CYL, 0, sill + 22, -19, 4.5, 5, 4.5);
  k.glow('hazardDark', CYL, 0, sill + 11, -19, 4.5, 1.2, 4.5);
  k.put('villain', CONE, 0, sill + 27, -19, 4.4, 10, 4.4);
  for (const a of [0, 1, 2, 3]) k.put('villain', BOX, Math.sin(a * 1.571 + 0.785) * 5.6, sill + 6, -19 + Math.cos(a * 1.571 + 0.785) * 5.6, 0.7, 8, 4.4, 0, a * 1.571 + 0.785, 0);
  for (const y of [14, 24]) {
    k.put('steel', BOX, 11.5, sill + y, -19, 11, 0.8, 4);
    k.put('hazard', BOX, 11.5, sill + y + 2.4, -17, 11, 0.4, 0.4);
  }
  const flag = (x) => ({ x: at.x + Math.cos(at.yaw) * x + Math.sin(at.yaw) * 2.6, z: at.z - Math.sin(at.yaw) * x + Math.cos(at.yaw) * 2.6, y: floor + 42, yaw: at.yaw });
  return [flag(half - 4.5), flag(4.5 - half)];
}
