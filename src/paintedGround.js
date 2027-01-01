import * as THREE from 'three';
import { toon } from './toon.js';

export const EXACT_NOISE = /* glsl */ `
  float hash(vec2 p) {
    uvec2 q = uvec2(ivec2(floor(p + 0.5))) * uvec2(1597334677u, 3812015801u);
    uint n = (q.x ^ q.y) * 1597334677u;
    n = (n ^ (n >> 15)) * 2246822519u;
    return float(n >> 8) / 16777216.0;
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
`;

const PAINT = /* glsl */ `
  varying vec3 vSpot;
  varying vec3 vFace;
  varying vec4 vLand;
  varying float vAlong;
  ${EXACT_NOISE}
  float crisp(float edge, float v) {
    float w = max(fwidth(v), 0.004);
    return smoothstep(edge - w, edge + w, v);
  }
  vec2 crackCells(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float first = 8.0;
    float second = 8.0;
    float id = 0.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y));
        vec2 o = 0.1 + 0.8 * vec2(hash(i + g), hash(i + g + 19.0));
        float d = length(g + o - f);
        if (d < first) {
          second = first;
          first = d;
          id = hash(i + g + 41.0);
        } else if (d < second) second = d;
      }
    }
    return vec2(second - first, id);
  }
  vec3 basalt(float u, float y, float wide, vec3 dark, vec3 mid, vec3 pale) {
    float at = u / wide + 0.22 * sin(y * 0.11 + u * 0.05);
    float column = floor(at);
    float across = fract(at);
    float pick = hash(vec2(column, 3.0));
    float tall = 5.0 + 6.0 * hash(vec2(column, 9.0));
    float rise = y / tall + pick * 7.0;
    float block = hash(vec2(column, floor(rise)));
    float detail = 1.0 - smoothstep(0.12, 0.45, fwidth(at));
    vec3 c = mix(mid, pale, step(0.62, block));
    c = mix(c, dark, step(block, 0.26) * 0.7);
    float facet = smoothstep(0.52, 0.56, across);
    c *= mix(1.0, 1.1 - 0.24 * facet, detail);
    float blurU = fwidth(at);
    float blurY = fwidth(rise);
    float joint = 1.0 - smoothstep(0.05, 0.05 + blurU + 0.01, min(across, 1.0 - across));
    float ledge = 1.0 - smoothstep(0.035, 0.035 + blurY + 0.01, fract(rise));
    float lit = smoothstep(0.06, 0.07 + blurU, across) * (1.0 - smoothstep(0.13, 0.14 + blurU, across));
    c = mix(c, pale * 1.25, lit * 0.55 * detail);
    return mix(c, dark * 0.45, max(joint, ledge * 0.85) * detail);
  }
`;

const ISLAND_PAINT = /* glsl */ `
  vec3 facing = normalize(vFace);
  float coarse = noise(vSpot.xz * 0.045);
  float mid = noise(vSpot.xz * 0.16 + 9.0);
  float small = noise(vSpot.xz * 0.7 + 31.0);
  float near = 1.0 - smoothstep(0.1, 0.5, fwidth(vSpot.x) + fwidth(vSpot.z));
  float wall = vLand.w < 34.0 ? vAlong : abs(facing.x) > abs(facing.z) ? vSpot.z : vSpot.x + 500.0;
  vec3 rock = basalt(wall, vSpot.y + 2.0 * coarse, 2.7, vec3(0.030, 0.026, 0.040), vec3(0.085, 0.074, 0.088), vec3(0.150, 0.130, 0.140));

  float patchy = coarse * 0.62 + mid * 0.38;
  vec3 grass = mix(vec3(0.120, 0.345, 0.030), vec3(0.205, 0.475, 0.045), crisp(0.45, patchy));
  grass = mix(grass, vec3(0.265, 0.535, 0.058), crisp(0.63, patchy));
  float blades = noise(vec2(vSpot.x * 2.6 + vSpot.z * 0.8, vSpot.z * 0.7));
  grass = mix(grass, grass * 0.78, crisp(0.72, blades) * near);

  vec2 plates = crackCells(vSpot.xz * 0.13 + 0.5 * vec2(mid, small));
  vec3 cinder = mix(vec3(0.034, 0.029, 0.040), vec3(0.066, 0.057, 0.066), step(0.5, plates.y));
  cinder = mix(cinder, vec3(0.100, 0.086, 0.092), step(0.84, plates.y));
  float crack = 1.0 - smoothstep(0.05, 0.09 + fwidth(plates.x), plates.x);
  cinder = mix(cinder, vec3(0.014, 0.012, 0.018), crack * 0.85);

  float burn = vLand.x + 0.34 * (mid - 0.5) + 0.14 * (small - 0.5);
  vec3 cover = mix(grass, vec3(0.300, 0.270, 0.052), crisp(0.2, burn));
  cover = mix(cover, vec3(0.110, 0.075, 0.034), crisp(0.31, burn));
  cover = mix(cover, cinder, crisp(0.4, burn));

  float lip = facing.y + 0.42 * (coarse - 0.5) + 0.22 * (mid - 0.5) + 0.12 * (small - 0.5);
  float flatness = crisp(0.74, lip);
  float shadow = crisp(0.66, lip);
  diffuseColor.rgb = mix(mix(rock, rock * 0.55, shadow), cover, flatness);

  float shore = vLand.z + 0.9 * (mid - 0.5) + 0.5 * (small - 0.5);
  vec3 sand = mix(vec3(0.110, 0.095, 0.100), vec3(0.150, 0.130, 0.128), crisp(0.55, patchy));
  diffuseColor.rgb = mix(diffuseColor.rgb, sand, (1.0 - crisp(2.9, shore)) * crisp(0.8, facing.y));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.190, 0.040), (1.0 - crisp(1.5, shore)) * (1.0 - flatness) * crisp(0.55, mid));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.34, 0.46, 0.54), 1.0 - crisp(0.7, shore));

  float heat = vLand.y + 0.3 * (mid - 0.5);
  float glowing = crisp(0.5, heat) * (1.0 - smoothstep(0.045 * heat, 0.05 * heat + 0.012 + fwidth(plates.x), plates.x));
  totalEmissiveRadiance += mix(vec3(0.52, 0.045, 0.006), vec3(0.95, 0.20, 0.012), crisp(0.86, heat)) * glowing;
`;

const CANYON_PAINT = /* glsl */ `
  vec3 facing = normalize(vFace);
  float mid = noise(vec2(vAlong * 0.13, vSpot.y * 0.16));
  float small = noise(vec2(vAlong * 0.6, vSpot.y * 0.7) + 5.0);
  vec3 rock = basalt(vAlong, vSpot.y, 4.2, vec3(0.026, 0.020, 0.030), vec3(0.066, 0.050, 0.060), vec3(0.120, 0.090, 0.098));
  diffuseColor.rgb = rock * mix(1.0, 1.4, crisp(0.8, facing.y) * crisp(26.0, vSpot.y));
  float warmth = vSpot.y + 6.0 * (mid - 0.5) + 2.0 * (small - 0.5);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(2.1, 0.9, 0.7), 1.0 - crisp(22.0, warmth));
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(2.0, 0.85, 0.55), 1.0 - crisp(11.0, warmth));
  totalEmissiveRadiance += vec3(0.24, 0.030, 0.004) * (1.0 - crisp(5.5, warmth));
  totalEmissiveRadiance += vec3(0.70, 0.150, 0.008) * (1.0 - crisp(2.4, warmth));
`;

const LIMESTONE = /* glsl */ `
  vec3 limestone(float u, float y, float mossy) {
    float bend = 1.6 * (noise(vec2(u * 0.05, y * 0.04)) - 0.5) + 0.5 * sin(u * 0.13);
    float layer = y / 3.4 + bend;
    float row = floor(layer);
    float wide = 5.0 + 6.0 * hash(vec2(row, 5.0));
    float brick = u / wide + 9.0 * hash(vec2(row, 2.0)) + 0.16 * sin(y * 1.1 + row);
    float pick = hash(vec2(floor(brick), row));
    vec3 c = mix(vec3(0.205, 0.158, 0.108), vec3(0.310, 0.250, 0.172), step(0.45, pick));
    c = mix(c, vec3(0.130, 0.098, 0.072), step(pick, 0.2));
    float blurY = fwidth(layer);
    float blurU = fwidth(brick);
    float detail = 1.0 - smoothstep(0.15, 0.5, max(blurY, blurU));
    float up = fract(layer);
    float over = fract(brick);
    c = mix(c, c * 1.32, smoothstep(0.80, 0.81 + blurY, up) * detail);
    c = mix(c, c * 0.70, (1.0 - smoothstep(0.20, 0.21 + blurY, up)) * detail);
    float seam = 1.0 - smoothstep(0.045, 0.05 + blurY, min(up, 1.0 - up));
    float joint = 1.0 - smoothstep(0.022, 0.026 + blurU, min(over, 1.0 - over));
    c = mix(c, vec3(0.038, 0.030, 0.026), max(seam, joint * 0.9) * detail);
    float drip = noise(vec2(u * 0.55, y * 0.05 + 3.0)) * 0.6 + noise(vec2(u * 0.11, y * 0.09)) * 0.4;
    vec3 moss = mix(vec3(0.060, 0.190, 0.026), vec3(0.120, 0.310, 0.036), crisp(0.5, noise(vec2(u * 0.9, y * 0.35))));
    return mix(mix(c, c * 0.5, crisp(mossy - 0.035, drip)), moss, crisp(mossy, drip));
  }
`;

const JUNGLE_PAINT = /* glsl */ `
  vec3 facing = normalize(vFace);
  float coarse = noise(vSpot.xz * 0.045);
  float mid = noise(vSpot.xz * 0.17 + 9.0);
  float small = noise(vSpot.xz * 0.75 + 31.0);
  float near = 1.0 - smoothstep(0.1, 0.5, fwidth(vSpot.x) + fwidth(vSpot.z));
  float wall = vLand.w < 34.0 ? vAlong : abs(facing.x) > abs(facing.z) ? vSpot.z : vSpot.x + 500.0;
  vec3 rock = limestone(wall, vSpot.y, 0.62);

  float patchy = coarse * 0.6 + mid * 0.4;
  vec3 grass = mix(vec3(0.105, 0.335, 0.034), vec3(0.180, 0.455, 0.045), crisp(0.45, patchy));
  grass = mix(grass, vec3(0.265, 0.560, 0.062), crisp(0.63, patchy));
  float blades = noise(vec2(vSpot.x * 2.6 + vSpot.z * 0.8, vSpot.z * 0.7));
  grass = mix(grass, grass * 0.76, crisp(0.70, blades) * near);

  vec3 floorTone = mix(vec3(0.034, 0.150, 0.030), vec3(0.055, 0.205, 0.034), crisp(0.5, patchy));
  vec2 litter = crackCells(vSpot.xz * 0.9 + mid);
  float leaves = step(0.72, litter.y) * crisp(0.12, litter.x) * near;
  floorTone = mix(floorTone, mix(vec3(0.190, 0.110, 0.034), vec3(0.095, 0.260, 0.036), step(0.86, litter.y)), leaves);
  vec3 cover = mix(grass, floorTone, crisp(0.5, vLand.x + 0.5 * (coarse - 0.5) + 0.3 * (mid - 0.5)));

  float lip = facing.y + 0.34 * (coarse - 0.5) + 0.2 * (mid - 0.5) + 0.1 * (small - 0.5);
  vec3 painted = mix(mix(rock, rock * 0.5, crisp(0.60, lip)), cover, crisp(0.67, lip));

  float ragged = 1.5 * (mid - 0.5) + 0.8 * (small - 0.5);
  float mud = vLand.y + ragged;
  vec3 clay = mix(vec3(0.375, 0.215, 0.098), vec3(0.480, 0.300, 0.140), crisp(0.5, patchy));
  clay = mix(clay, clay * 0.72, crisp(0.7, small) * near);
  painted = mix(painted, painted * 0.55, 1.0 - crisp(2.75, mud));
  painted = mix(painted, clay, 1.0 - crisp(2.3, mud));
  painted = mix(painted, painted * vec3(0.42, 0.50, 0.52), 1.0 - crisp(0.45, vLand.z + 0.3 * ragged));
  diffuseColor.rgb = painted;
`;

const FACE_PAINT = /* glsl */ `
  diffuseColor.rgb = limestone(vAlong, vSpot.y, 0.60);
`;

function painted(paint, options) {
  const material = toon(0xffffff, options);
  material.customProgramCacheKey = () => paint;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec4 aLand;\nattribute float aAlong;\nvarying vec3 vSpot;\nvarying vec3 vFace;\nvarying vec4 vLand;\nvarying float vAlong;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position;\nvFace = normal;\nvLand = aLand;\nvAlong = aAlong;');
    shader.fragmentShader = PAINT + LIMESTONE + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n{${paint}}`);
  };
  return material;
}

export const jungleCliff = () => painted(FACE_PAINT, { side: THREE.DoubleSide });
export const canyonRock = () => painted(CANYON_PAINT, { side: THREE.DoubleSide });

const STEP = 6;
const SPLIT = 3;
const FINE = STEP / SPLIT;
const SUNK = -7;

export const volcanicGround = (bounds, height, detailed, land, tick) => paintedGround(bounds, height, detailed, land, tick, ISLAND_PAINT);
export const jungleGround = (bounds, height, detailed, land, tick, hollow) => paintedGround(bounds, height, detailed, land, tick, JUNGLE_PAINT, hollow);

async function paintedGround(bounds, height, detailed, land, tick, paint, hollow = () => false) {
  const { minX, maxX, minZ, maxZ } = bounds;
  const cols = Math.ceil((maxX - minX) / STEP) + 1;
  const rows = Math.ceil((maxZ - minZ) / STEP) + 1;
  const grid = new Float32Array(cols * rows);
  const fine = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    await tick();
    for (let c = 0; c < cols; c++) {
      const x = minX + c * STEP;
      const z = minZ + r * STEP;
      grid[r * cols + c] = height(x, z);
      fine[r * cols + c] = detailed(x + STEP / 2, z + STEP / 2) ? 1 : 0;
    }
  }
  const isFine = (c, r) => c >= 0 && r >= 0 && c < cols - 1 && r < rows - 1 && fine[r * cols + c] === 1;
  const at = (c, r) => grid[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))];
  const pos = [];
  const nor = [];
  const info = [];
  const index = [];
  const known = new Map();
  const along = [];
  const out = [0, 0, 0, 0, 0];
  const width = (cols - 1) * SPLIT + 1;
  const add = (x, y, z, dx, dz) => {
    const length = Math.hypot(dx, 1, dz);
    pos.push(x, y, z);
    nor.push(-dx / length, 1 / length, -dz / length);
    land(x, y, z, out);
    info.push(out[0], out[1], out[2], out[3]);
    along.push(out[4]);
    return pos.length / 3 - 1;
  };
  const vertex = (i, j) => {
    const key = j * width + i;
    const seen = known.get(key);
    if (seen !== undefined) return seen;
    const c = Math.floor(i / SPLIT);
    const r = Math.floor(j / SPLIT);
    const u = i % SPLIT;
    const v = j % SPLIT;
    const x = minX + i * FINE;
    const z = minZ + j * FINE;
    let id;
    if (!u && !v) id = add(x, at(c, r), z, (at(c + 1, r) - at(c - 1, r)) / (2 * STEP), (at(c, r + 1) - at(c, r - 1)) / (2 * STEP));
    else {
      const seamX = !v && !(isFine(c, r) && isFine(c, r - 1));
      const seamZ = !u && !(isFine(c, r) && isFine(c - 1, r));
      const y = seamX ? at(c, r) + ((at(c + 1, r) - at(c, r)) * u) / SPLIT : seamZ ? at(c, r) + ((at(c, r + 1) - at(c, r)) * v) / SPLIT : height(x, z);
      id = add(x, y, z, (height(x + FINE, z) - height(x - FINE, z)) / (2 * FINE), (height(x, z + FINE) - height(x, z - FINE)) / (2 * FINE));
    }
    known.set(key, id);
    return id;
  };
  const quad = (i, j, size) => {
    const a = vertex(i, j);
    const b = vertex(i + size, j);
    const c = vertex(i, j + size);
    const d = vertex(i + size, j + size);
    if (Math.abs(pos[a * 3 + 1] - pos[d * 3 + 1]) < Math.abs(pos[b * 3 + 1] - pos[c * 3 + 1])) index.push(a, c, d, a, d, b);
    else index.push(a, c, b, b, c, d);
  };
  for (let r = 0; r < rows - 1; r++) {
    await tick();
    for (let c = 0; c < cols - 1; c++) {
      if (Math.max(at(c, r), at(c + 1, r), at(c, r + 1), at(c + 1, r + 1)) < SUNK) continue;
      if (!isFine(c, r)) quad(c * SPLIT, r * SPLIT, SPLIT);
      else for (let v = 0; v < SPLIT; v++) for (let u = 0; u < SPLIT; u++) if (!hollow(minX + (c * SPLIT + u + 0.5) * FINE, minZ + (r * SPLIT + v + 0.5) * FINE)) quad(c * SPLIT + u, r * SPLIT + v, 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('aLand', new THREE.Float32BufferAttribute(info, 4));
  geometry.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  geometry.setIndex(index);
  return new THREE.Mesh(geometry, painted(paint));
}
