import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { outlineMaterial } from './toon.js';
import { mat } from './world.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);

export function kit(batch, trim, x, y, z, yaw) {
  const root = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  const place = (target) => (key, geometry, lx, ly, lz, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) => target.add(key, geometry, root.clone().multiply(mat(lx, ly, lz, sx, sy, sz, rx, ry, rz)));
  const put = place(batch);
  const up = new THREE.Vector3(0, 1, 0);
  const span = new THREE.Vector3();
  const beam = (key, a, b, r) => {
    span.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const length = span.length();
    const q = new THREE.Quaternion().setFromUnitVectors(up, span.clone().normalize());
    const local = new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new THREE.Vector3(r, length, r));
    batch.add(key, BOX, root.clone().multiply(local));
  };
  return { put, glow: place(trim), beam };
}

export function assembly(thickness) {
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
