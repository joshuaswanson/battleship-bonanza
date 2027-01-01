import '../node/stubs.mjs';
import * as THREE from 'three';
import { check } from '../lib.mjs';
import { createTrack } from '../../src/track.js';
import { MAPS } from '../../src/maps.js';
import { createWorld } from '../../src/world.js';

const track = createTrack(MAPS.bay);
const world = createWorld(new THREE.Group(), track);
const vortex = world.hazards;

for (const fraction of [0.05, 0.4, 0.75, 0.83, 0.98]) {
  const b = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), dist: 0, trackS: vortex.site.entryS, vortex: {} };
  vortex.progress(b, fraction);
  const before = b.dist;
  const spawn = vortex.respawnSpot(null, b);
  b.pos.set(spawn.x, 0, spawn.z);
  vortex.carry({}, b, 1 / 60);
  check(`bay: respawn keeps whirlpool progress at ${fraction}`, Math.abs(b.dist - before) < 10);
}
