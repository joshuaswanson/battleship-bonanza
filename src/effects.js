import * as THREE from 'three';
import { toon, glow } from './toon.js';
import { waveHeight } from './water.js';

class ParticlePool {
  constructor(scene, material, max) {
    this.max = max;
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), material, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.rgb = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.gravity = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.shape = new Uint8Array(max);
    this.flat = new Float32Array(max);
    this.next = 0;
    this.m = new THREE.Matrix4();
    this.c = new THREE.Color();
  }

  emit(x, y, z, vx, vy, vz, size, life, color, gravity = 0, drag = 0, shape = 0, flat = 1) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.p[i * 3] = x;
    this.p[i * 3 + 1] = y;
    this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx;
    this.v[i * 3 + 1] = vy;
    this.v[i * 3 + 2] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.gravity[i] = gravity;
    this.drag[i] = drag;
    this.shape[i] = shape;
    this.flat[i] = flat;
    this.c.set(color);
    this.rgb[i * 3] = this.c.r;
    this.rgb[i * 3 + 1] = this.c.g;
    this.rgb[i * 3 + 2] = this.c.b;
  }

  update(dt) {
    const { p, v, rgb } = this;
    const matrices = this.mesh.instanceMatrix.array;
    const colors = this.mesh.instanceColor.array;
    let n = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) continue;
      const k = 1 - this.life[i] / this.maxLife[i];
      const damp = Math.exp(-this.drag[i] * dt);
      v[i * 3] *= damp;
      v[i * 3 + 1] = v[i * 3 + 1] * damp - this.gravity[i] * dt;
      v[i * 3 + 2] *= damp;
      p[i * 3] += v[i * 3] * dt;
      p[i * 3 + 1] += v[i * 3 + 1] * dt;
      p[i * 3 + 2] += v[i * 3 + 2] * dt;
      let s;
      if (this.shape[i] === 0) s = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      else if (this.shape[i] === 1) s = 1 - k;
      else s = (0.35 + k * 0.65) * (1 - k * k * k);
      s *= this.size[i];
      const o = n * 16;
      matrices.fill(0, o, o + 16);
      matrices[o] = s;
      matrices[o + 5] = s * this.flat[i];
      matrices[o + 10] = s;
      matrices[o + 12] = p[i * 3];
      matrices[o + 13] = p[i * 3 + 1];
      matrices[o + 14] = p[i * 3 + 2];
      matrices[o + 15] = 1;
      colors[n * 3] = rgb[i * 3];
      colors[n * 3 + 1] = rgb[i * 3 + 1];
      colors[n * 3 + 2] = rgb[i * 3 + 2];
      n++;
    }
    this.mesh.count = n;
    if (!n) return;
    for (const attribute of [this.mesh.instanceMatrix, this.mesh.instanceColor]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, n * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}

class Transient {
  constructor(scene, geometry, max, additive = false) {
    this.items = [];
    for (let i = 0; i < max; i++) {
      const material = new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.visible = false;
      mesh.matrixWorldAutoUpdate = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.items.push({ mesh, life: 0, maxLife: 1, update: null });
    }
    this.next = 0;
  }
  take(color, life, update) {
    const item = this.items[this.next];
    this.next = (this.next + 1) % this.items.length;
    item.mesh.material.color.set(color);
    item.mesh.visible = true;
    item.mesh.matrixWorldAutoUpdate = true;
    item.life = life;
    item.maxLife = life;
    item.update = update;
    update(item.mesh, 0);
    return item;
  }
  update(dt) {
    for (const item of this.items) {
      if (item.life <= 0) continue;
      item.life -= dt;
      if (item.life <= 0) {
        item.mesh.visible = false;
        item.mesh.matrixWorldAutoUpdate = false;
        continue;
      }
      item.update(item.mesh, 1 - item.life / item.maxLife);
    }
  }
}

class CasingPool {
  constructor(scene, max) {
    const geometry = new THREE.CylinderGeometry(0.07, 0.07, 0.3, 8);
    this.mesh = new THREE.InstancedMesh(geometry, toon(0xe0b040, { emissive: 0x6b4a10 }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this.zero);
    scene.add(this.mesh);
    this.items = Array.from({ length: max }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), spin: new THREE.Vector3(), rot: new THREE.Euler(), life: 0 }));
    this.time = 0;
    this.next = 0;
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.one = new THREE.Vector3(1, 1, 1);
  }

  emit(pos, vel) {
    const c = this.items[this.next];
    this.next = (this.next + 1) % this.items.length;
    c.pos.copy(pos);
    c.vel.copy(vel);
    c.spin.set((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30);
    c.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    c.life = 1.4;
  }

  update(dt, onWater) {
    let n = 0;
    this.items.forEach((c) => {
      if (c.life <= 0) return;
      c.life -= dt;
      c.vel.y -= 30 * dt;
      c.pos.addScaledVector(c.vel, dt);
      c.rot.x += c.spin.x * dt;
      c.rot.y += c.spin.y * dt;
      c.rot.z += c.spin.z * dt;
      if (c.vel.y < 0 && c.pos.y < this.surface(c.pos.x, c.pos.z, this.time) + 0.1) {
        onWater(c.pos);
        c.life = 0;
      }
      if (c.life > 0) this.mesh.setMatrixAt(n++, this.m.compose(c.pos, this.q.setFromEuler(c.rot), this.one));
    });
    this.time += dt;
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const BOLT_VERT = /* glsl */ `
  attribute float aAcross;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAcross;
  varying float vAlpha;
  varying vec3 vColor;
  #include <common>
  #include <fog_pars_vertex>
  void main() {
    vAcross = aAcross;
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const BOLT_FRAG = /* glsl */ `
  varying float vAcross;
  varying float vAlpha;
  varying vec3 vColor;
  #include <common>
  #include <fog_pars_fragment>
  void main() {
    float d = abs(vAcross);
    float core = 1.0 - smoothstep(0.18, 0.32, d);
    float glow = 1.0 - smoothstep(0.3, 1.0, d);
    vec3 color = mix(vColor, vec3(1.0), core);
    float a = max(core, glow * 0.85) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(color, a);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

function arcPoints(a, b) {
  const r = Math.random;
  const span = a.distanceTo(b);
  const control = a.clone().lerp(b, 0.5);
  control.y += 1.5 + span * 0.35;
  const steps = Math.max(10, Math.min(28, Math.round(span / 1.2)));
  const jitter = Math.min(0.6, 0.15 + span * 0.02);
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const p = new THREE.Vector3(
      u * u * a.x + 2 * u * t * control.x + t * t * b.x,
      u * u * a.y + 2 * u * t * control.y + t * t * b.y,
      u * u * a.z + 2 * u * t * control.z + t * t * b.z,
    );
    if (i > 0 && i < steps) {
      const k = Math.sin(t * Math.PI) * jitter;
      p.x += (r() - 0.5) * k;
      p.y += (r() - 0.5) * k;
      p.z += (r() - 0.5) * k;
    }
    points.push(p);
  }
  return points;
}

const VEIN_STEP = 1.3;
const SURGE_TICK = 0.04;
const SURGE_COLORS = [0x1f5bff, 0x2f9dff, 0x6a4dff];

function growVein(angle, start, x, z, reach, branches) {
  const r = Math.random;
  const points = [];
  const veins = [points];
  for (let d = start; d <= reach; d += VEIN_STEP) {
    points.push({ x, z, d });
    const heading = angle + (r() - 0.5) * 1.5;
    x += Math.cos(heading) * VEIN_STEP;
    z += Math.sin(heading) * VEIN_STEP;
    if (branches && d > 2 && r() < 0.22) {
      branches--;
      veins.push(...growVein(angle + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5), d, x, z, Math.min(reach, d + 3 + r() * reach * 0.35), 0));
    }
  }
  return veins;
}

class Lightning {
  constructor(scene, max = 30000) {
    this.max = max;
    this.positions = new Float32Array(max * 3);
    this.across = new Float32Array(max);
    this.alphas = new Float32Array(max);
    this.colors = new Float32Array(max * 3);
    const geometry = new THREE.BufferGeometry();
    const attr = (name, array, size) => geometry.setAttribute(name, new THREE.BufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage));
    attr('position', this.positions, 3);
    attr('aAcross', this.across, 1);
    attr('aAlpha', this.alphas, 1);
    attr('aColor', this.colors, 3);
    this.geometry = geometry;
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
      vertexShader: BOLT_VERT,
      fragmentShader: BOLT_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
    this.bolts = [];
  }

  add(points, color, width, life) {
    this.bolts.push({ points, color: new THREE.Color(color), width, life, max: life });
  }

  update(dt, camera) {
    this.bolts = this.bolts.filter((b) => (b.life -= dt) > 0);
    const tangent = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    const side = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    let v = 0;
    const put = (p, across, alpha, color) => {
      this.positions[v * 3] = p.x;
      this.positions[v * 3 + 1] = p.y;
      this.positions[v * 3 + 2] = p.z;
      this.across[v] = across;
      this.alphas[v] = alpha;
      this.colors[v * 3] = color.r;
      this.colors[v * 3 + 1] = color.g;
      this.colors[v * 3 + 2] = color.b;
      v++;
    };
    for (const bolt of this.bolts) {
      const pts = bolt.points;
      const n = pts.length;
      if (v + (n - 1) * 6 > this.max) break;
      const alpha = (bolt.life / bolt.max) * (0.75 + Math.random() * 0.25);
      const left = [];
      const right = [];
      for (let i = 0; i < n; i++) {
        tangent.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
        if (camera) toCam.subVectors(camera.position, pts[i]);
        else toCam.copy(up);
        side.crossVectors(tangent, toCam).normalize();
        const taper = i === 0 || i === n - 1 ? 0.45 : 1;
        side.multiplyScalar(bolt.width * taper);
        left.push(pts[i].clone().add(side));
        right.push(pts[i].clone().sub(side));
      }
      for (let i = 0; i < n - 1; i++) {
        put(left[i], -1, alpha, bolt.color);
        put(right[i], 1, alpha, bolt.color);
        put(left[i + 1], -1, alpha, bolt.color);
        put(left[i + 1], -1, alpha, bolt.color);
        put(right[i], 1, alpha, bolt.color);
        put(right[i + 1], 1, alpha, bolt.color);
      }
    }
    this.geometry.setDrawRange(0, v);
    for (const name of ['position', 'aAcross', 'aAlpha', 'aColor']) this.geometry.attributes[name].needsUpdate = true;
  }
}

function decalTexture(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (kind === 'hole') {
    const rim = g.createRadialGradient(32, 32, 4, 32, 32, 22);
    rim.addColorStop(0, 'rgba(20,18,16,1)');
    rim.addColorStop(0.35, 'rgba(45,40,36,0.95)');
    rim.addColorStop(0.6, 'rgba(70,64,58,0.55)');
    rim.addColorStop(1, 'rgba(70,64,58,0)');
    g.fillStyle = rim;
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(30,26,22,0.8)';
    g.lineWidth = 1.5;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + k;
      g.beginPath();
      g.moveTo(32 + Math.cos(a) * 7, 32 + Math.sin(a) * 7);
      g.lineTo(32 + Math.cos(a + 0.3) * 15, 32 + Math.sin(a + 0.3) * 15);
      g.lineTo(32 + Math.cos(a) * (19 + (k % 3) * 3), 32 + Math.sin(a) * (19 + (k % 3) * 3));
      g.stroke();
    }
    g.fillStyle = 'rgba(8,8,8,1)';
    g.beginPath();
    g.arc(32, 32, 5, 0, Math.PI * 2);
    g.fill();
  } else {
    const soot = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    soot.addColorStop(0, kind === 'burn' ? 'rgba(40,10,4,0.95)' : 'rgba(12,10,9,0.95)');
    soot.addColorStop(0.45, 'rgba(20,16,14,0.7)');
    soot.addColorStop(1, 'rgba(20,16,14,0)');
    g.fillStyle = soot;
    g.fillRect(0, 0, 64, 64);
    for (let k = 0; k < 14; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = 10 + Math.random() * 16;
      g.fillStyle = 'rgba(15,12,10,0.45)';
      g.beginPath();
      g.arc(32 + Math.cos(a) * r, 32 + Math.sin(a) * r, 2 + Math.random() * 5, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const EMBER_VERT = /* glsl */ `
  attribute float aBorn;
  uniform float uTime;
  varying vec2 vUv;
  varying float vAge;
  varying float vSeed;
  void main() {
    vUv = uv;
    vAge = uTime - aBorn;
    vSeed = aBorn * 37.0;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const EMBER_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying float vAge;
  varying float vSeed;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float heat = 0.32 + 0.68 * exp(-max(vAge, 0.0) / 2.5);
    heat *= 0.85 + 0.15 * sin(uTime * 7.0 + vSeed);
    float core = exp(-r * r * 16.0);
    float halo = exp(-r * r * 6.0) * (1.0 - smoothstep(0.75, 1.0, r));
    vec3 color = vec3(1.0, 0.7, 0.3) * core * heat * heat * 0.9 + vec3(0.75, 0.1, 0.02) * halo * heat * 0.22;
    gl_FragColor = vec4(color, 1.0);
  }
`;

class Decals {
  constructor(scene, max = 500) {
    this.max = max;
    this.kinds = {};
    const plane = new THREE.PlaneGeometry(1, 1);
    for (const kind of ['hole', 'burn', 'crater']) {
      const material = new THREE.MeshBasicMaterial({ map: decalTexture(kind), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      const mesh = new THREE.InstancedMesh(plane, material, max);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      scene.add(mesh);
      this.kinds[kind] = { mesh, next: 0, used: 0 };
    }
    this.time = { value: 0 };
    this.born = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    this.born.setUsage(THREE.DynamicDrawUsage);
    const embers = new THREE.InstancedMesh(
      plane.clone().setAttribute('aBorn', this.born),
      new THREE.ShaderMaterial({ vertexShader: EMBER_VERT, fragmentShader: EMBER_FRAG, uniforms: { uTime: this.time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }),
      max,
    );
    embers.count = 0;
    embers.frustumCulled = false;
    embers.renderOrder = 3;
    scene.add(embers);
    this.embers = embers;
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.spin = new THREE.Quaternion();
    this.z = new THREE.Vector3(0, 0, 1);
    this.s = new THREE.Vector3();
  }

  stamp(kind, pos, normal, size, spin = 0) {
    const k = this.kinds[kind];
    this.q.setFromUnitVectors(this.z, normal).multiply(this.spin.setFromAxisAngle(this.z, spin));
    this.m.compose(pos, this.q, this.s.set(size, size, size));
    k.mesh.setMatrixAt(k.next, this.m);
    if (kind === 'burn') {
      this.embers.setMatrixAt(k.next, this.m);
      this.born.setX(k.next, this.time.value);
      this.born.needsUpdate = true;
      this.embers.instanceMatrix.needsUpdate = true;
    }
    k.next = (k.next + 1) % this.max;
    k.used = Math.min(this.max, k.used + 1);
    k.mesh.count = k.used;
    k.mesh.instanceMatrix.needsUpdate = true;
    if (kind === 'burn') this.embers.count = k.used;
  }

  clear() {
    for (const k of Object.values(this.kinds)) {
      k.next = 0;
      k.used = 0;
      k.mesh.count = 0;
    }
    this.embers.count = 0;
  }
}

export class Effects {
  constructor(scene, surface = waveHeight) {
    this.puffs = new ParticlePool(scene, toon(0xffffff, { emissive: 0x6f93ad }), 4200);
    this.water = { foam: new THREE.Color(), wake: new THREE.Color() };
    this.setWater();
    this.sparks = new ParticlePool(scene, glow(0xffffff), 900);
    this.soot = new ParticlePool(scene, toon(0xffffff), 1800);
    this.fire = new ParticlePool(scene, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false }), 2600);
    this.fire.mesh.renderOrder = 6;
    this.fireMid = new ParticlePool(scene, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }), 1600);
    this.fireMid.mesh.renderOrder = 7;
    this.fireCore = new ParticlePool(scene, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false }), 1200);
    this.fireCore.mesh.renderOrder = 8;
    this.rings = new Transient(scene, new THREE.TorusGeometry(1, 0.12, 8, 48).rotateX(Math.PI / 2), 16, false);
    const beam = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    this.beams = new Transient(scene, beam, 900, false);
    this.lightning = new Lightning(scene);
    this.camera = null;
    this.timers = [];
    this.clock = 0;
    this.casings = new CasingPool(scene, 240);
    this.decals = new Decals(scene);
    this.surface = surface;
    this.casings.surface = surface;
  }

  casing(pos, side, carry) {
    const r = Math.random;
    const vel = side.clone().multiplyScalar(7 + r() * 4).add(carry);
    vel.y += 6 + r() * 4;
    this.casings.emit(pos, vel);
  }

  update(dt) {
    this.puffs.update(dt);
    this.sparks.update(dt);
    this.soot.update(dt);
    this.fire.update(dt);
    this.fireMid.update(dt);
    this.fireCore.update(dt);
    this.rings.update(dt);
    this.beams.update(dt);
    this.lightning.update(dt, this.camera);
    this.clock += dt;
    this.decals.time.value = this.clock;
    if (this.timers.length) {
      const due = this.timers.filter((t) => t.at <= this.clock);
      this.timers = this.timers.filter((t) => t.at > this.clock);
      for (const t of due) t.fn();
    }
    this.casings.update(dt, (p) => this.puffs.emit(p.x, p.y + 0.1, p.z, 0, 1.5, 0, 0.14, 0.35, 0xffffff, 6, 1, 1));
  }

  wake(x, y, z, sideX, sideZ, speed) {
    const r = Math.random;
    const s = 0.22 + Math.min(1, speed / 40) * 0.22;
    for (const side of [-1, 1]) {
      const spread = 1.6 + r() * 0.4;
      this.puffs.emit(
        x + sideX * side * spread, y, z + sideZ * side * spread,
        sideX * side * 2.5 + (r() - 0.5), 0.3 + r() * 0.3, sideZ * side * 2.5 + (r() - 0.5),
        s * (0.8 + r() * 0.5), 0.8 + r() * 0.4, 0xffffff, 0.6, 1.5, 2, 0.45,
      );
    }
  }

  setWater({ foam = 0xffffff, tint = 0xbff6ff, wake = 0xe7f9ff, glow = 0x6f93ad } = {}) {
    this.foam = foam;
    this.tint = tint;
    this.water.foam.set(foam);
    this.water.wake.set(wake);
    this.puffs.mesh.material.emissive.set(glow);
  }

  splash(x, y, z, power = 1) {
    const r = Math.random;
    const count = Math.round(24 * power) + 3;
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2;
      const sp = (4 + r() * 7) * power;
      this.puffs.emit(x, y, z, Math.cos(a) * sp, (7 + r() * 9) * power, Math.sin(a) * sp, 0.4 + r() * 0.55 * power, 0.7 + r() * 0.5, r() < 0.3 ? this.tint : this.foam, 22, 0.5, 1);
    }
    if (power >= 0.5) {
      for (let i = 0; i < 8 * power; i++) {
        this.puffs.emit(x + (r() - 0.5) * power, y, z + (r() - 0.5) * power, (r() - 0.5) * 2, (12 + r() * 8) * Math.sqrt(power), (r() - 0.5) * 2, (0.5 + r() * 0.4) * power, 0.9 + r() * 0.3, this.foam, 24, 0.3, 1);
      }
    }
    this.ring(x, y + 0.2, z, this.foam, 1 * power, 7 * power, 0.7);
  }

  droplet(x, y, z, vx, vy, vz, size = 0.3) {
    const r = Math.random;
    this.puffs.emit(x, y, z, vx, vy, vz, size * (0.7 + r() * 0.6), 0.5 + r() * 0.4, r() < 0.35 ? this.tint : this.foam, 22, 0.8, 1);
  }

  spray(x, y, z, fx, fz, sx, sz, speed, steer) {
    const r = Math.random;
    const s = Math.min(1, speed / 40);
    for (const side of [-1, 1]) {
      const out = 3 + s * 6 + Math.max(0, side * steer) * 7;
      const bx = x + fx * 2.2 + sx * side * 1.3;
      const bz = z + fz * 2.2 + sz * side * 1.3;
      this.droplet(bx, y, bz, sx * side * out + fx * speed * 0.5, 3 + s * 5 + r() * 2, sz * side * out + fz * speed * 0.5, 0.22 + s * 0.2);
    }
    if (s > 0.4) {
      const sx0 = x - fx * 2.6;
      const sz0 = z - fz * 2.6;
      this.droplet(sx0 + (r() - 0.5), y, sz0 + (r() - 0.5), fx * speed * 0.2 + (r() - 0.5) * 3, 4 + s * 8 + r() * 3, fz * speed * 0.2 + (r() - 0.5) * 3, 0.3 + s * 0.25);
    }
  }

  explosion(x, y, z, power = 1) {
    const r = Math.random;
    for (let i = 0; i < 26 * power; i++) {
      const dir = new THREE.Vector3(r() - 0.5, r() * 0.8 + 0.1, r() - 0.5).normalize();
      const sp = (6 + r() * 10) * power;
      const color = [0xffe066, 0xffa62b, 0xff5e3a][i % 3];
      this.sparks.emit(x, y, z, dir.x * sp, dir.y * sp, dir.z * sp, (0.7 + r() * 0.9) * power, 0.35 + r() * 0.35, color, 4, 3, 0);
    }
    for (let i = 0; i < 12 * power; i++) {
      const a = r() * Math.PI * 2;
      this.puffs.emit(x + Math.cos(a) * 1.5, y + r() * 2, z + Math.sin(a) * 1.5, Math.cos(a) * 3, 3 + r() * 3, Math.sin(a) * 3, 1.4 + r() * 1.2, 1.1 + r() * 0.6, i % 2 ? 0x9aa4b4 : 0xd9dee8, -1, 1.5, 0);
    }
    this.splash(x, Math.min(y, 0.5), z, power);
    this.ring(x, y, z, 0xffd23f, 1, 9 * power, 0.35);
  }

  groundBlast(x, y, z, power, sand, dark) {
    const r = Math.random;
    for (let i = 0; i < 26 * power; i++) {
      const dir = new THREE.Vector3(r() - 0.5, r() * 0.8 + 0.2, r() - 0.5).normalize();
      const sp = (6 + r() * 10) * power;
      this.sparks.emit(x, y, z, dir.x * sp, dir.y * sp, dir.z * sp, (0.6 + r() * 0.8) * power, 0.3 + r() * 0.3, [0xffe066, 0xffa62b, 0xff5e3a][i % 3], 4, 3, 0);
    }
    for (let i = 0; i < 30 * power; i++) {
      const a = r() * 6.3;
      const sp = 2 + r() * 6;
      this.soot.emit(x, y + 0.5, z, Math.cos(a) * sp, 10 + r() * 16, Math.sin(a) * sp, 0.7 + r() * 1.3, 1, i % 2 ? sand : dark, 24, 0.7, 0);
    }
    this.ring(x, y + 0.2, z, 0xffd23f, 1, 9 * power, 0.35);
  }

  sparkBurst(x, y, z, color = 0xffe066, count = 8) {
    const r = Math.random;
    for (let i = 0; i < count; i++) {
      const sp = 6 + r() * 8;
      this.sparks.emit(x, y, z, (r() - 0.5) * sp, r() * sp * 0.8, (r() - 0.5) * sp, 0.18 + r() * 0.15, 0.3 + r() * 0.2, color, 18, 1, 1);
    }
  }

  grind(x, y, z, dir, count = 20) {
    const r = Math.random;
    for (let i = 0; i < count; i++) {
      const sp = 10 + r() * 22;
      const spread = 0.9;
      const vx = dir.x * sp * 0.7 + (r() - 0.5) * sp * spread;
      const vz = dir.z * sp * 0.7 + (r() - 0.5) * sp * spread;
      const color = r() < 0.4 ? 0xffffff : r() < 0.7 ? 0xffe066 : 0xffa62b;
      this.sparks.emit(x, y, z, vx, 4 + r() * sp * 0.6, vz, 0.1 + r() * 0.12, 0.35 + r() * 0.45, color, 26, 0.4, 1);
    }
  }

  mist(x, y, z) {
    const r = Math.random;
    this.puffs.emit(x, y, z, (r() - 0.5) * 4, 2 + r() * 4, (r() - 0.5) * 4, 1.6 + r() * 1.6, 1.3 + r() * 0.8, r() < 0.5 ? 0xffffff : 0xe6fbff, -1.5, 1.2, 0);
  }

  smoke(x, y, z) {
    const r = Math.random;
    this.puffs.emit(x, y, z, (r() - 0.5) * 1.5, 0.5 + r(), (r() - 0.5) * 1.5, 0.5 + r() * 0.4, 0.8 + r() * 0.4, r() < 0.5 ? 0xffffff : 0xdfe6ee, -0.5, 1, 0);
  }

  flame(x, y, z, vx = 0, vy = -8, vz = 0) {
    const r = Math.random;
    const jx = vx + (r() - 0.5) * 2;
    const jy = vy + (r() - 0.5) * 2;
    const jz = vz + (r() - 0.5) * 2;
    this.fire.emit(x, y, z, jx, jy, jz, 0.55 + r() * 0.3, 0.3, 0xff4a1a, 0, 2, 1);
    this.fireMid.emit(x, y, z, jx, jy, jz, 0.35 + r() * 0.2, 0.24, 0xff9a2a, 0, 2, 1);
    this.fireCore.emit(x, y, z, jx * 0.9, jy * 0.9, jz * 0.9, 0.2 + r() * 0.1, 0.16, 0xffe680, 0, 2, 1);
  }

  blaze(x, y, z, carry) {
    const r = Math.random;
    const color = r() < 0.12 ? 0xffffff : r() < 0.5 ? 0xffd23f : r() < 0.85 ? 0xff8a1f : 0xff4a2a;
    this.sparks.emit(x, y, z, carry.x + (r() - 0.5) * 1.2, 1.5 + r() * 2.5, carry.z + (r() - 0.5) * 1.2, 0.7 + r() * 0.7, 0.28 + r() * 0.2, color, -7, 0, 2);
  }

  ember(x, y, z, carry) {
    const r = Math.random;
    const color = r() < 0.3 ? 0xffe066 : r() < 0.7 ? 0xff8a1f : 0xff4a2a;
    this.sparks.emit(x, y, z, carry.x + (r() - 0.5) * 3, 4 + r() * 5, carry.z + (r() - 0.5) * 3, 0.1 + r() * 0.12, 0.6 + r() * 0.6, color, -2, 1.2, 1);
  }

  column(x, y, z, drift, size = 1) {
    const r = Math.random;
    this.soot.emit(x + (r() - 0.5) * 3 * size, y, z + (r() - 0.5) * 3 * size, drift.x + (r() - 0.5), 5 + r() * 3, drift.z + (r() - 0.5), (2.5 + r() * 2) * size, 5 + r() * 3, r() < 0.5 ? 0x1f2024 : 0x34363b, -1.2, 0.15, 0);
  }

  blackSmoke(x, y, z, carry) {
    const r = Math.random;
    this.soot.emit(x, y, z, carry.x * 0.9 + (r() - 0.5) * 1.5, 3 + r() * 2, carry.z * 0.9 + (r() - 0.5) * 1.5, 0.8 + r() * 0.6, 1 + r() * 0.4, r() < 0.5 ? 0x2a2b30 : 0x45474e, -2, 0.3, 0);
  }

  bubbles(x, y, z) {
    const r = Math.random;
    this.puffs.emit(x + (r() - 0.5) * 3, y, z + (r() - 0.5) * 3, (r() - 0.5), 2 + r() * 2, (r() - 0.5), 0.25 + r() * 0.35, 0.8 + r() * 0.6, r() < 0.5 ? this.tint : this.foam, -2, 1, 0);
  }

  ring(x, y, z, color, from, to, life, opacity = 0.9) {
    this.rings.take(color, life, (mesh, k) => {
      const s = from + (to - from) * (1 - (1 - k) * (1 - k));
      mesh.position.set(x, y, z);
      mesh.scale.set(s, 1 + s * 0.15, s);
      mesh.material.opacity = opacity * (1 - k);
    });
  }

  followRing(target, color, radius, life) {
    this.rings.take(color, life, (mesh, k) => {
      const s = radius * (1 - (1 - k) * (1 - k) * (1 - k));
      mesh.position.set(target.x, target.y + 1, target.z);
      mesh.scale.set(s, 3, s);
      mesh.material.opacity = 0.9 * (1 - k);
    });
  }

  flameSpray(origin, dir, carry) {
    const r = Math.random;
    for (let i = 0; i < 9; i++) {
      const speed = 22 + r() * 14;
      const spread = 0.22;
      const vx = dir.x * speed + (r() - 0.5) * speed * spread + carry.x * 0.8;
      const vz = dir.z * speed + (r() - 0.5) * speed * spread + carry.z * 0.8;
      const vy = (r() - 0.3) * 4;
      const life = 0.35 + r() * 0.15;
      this.fire.emit(origin.x, origin.y, origin.z, vx, vy, vz, 0.9 + r() * 0.8, life, r() < 0.5 ? 0xff4a1a : 0xe8361a, -7, 1.5, 2);
      if (i % 2 === 0) this.fireMid.emit(origin.x, origin.y, origin.z, vx * 0.95, vy, vz * 0.95, 0.55 + r() * 0.4, life * 0.85, 0xff9a2a, -7, 1.5, 2);
      this.fireCore.emit(origin.x, origin.y, origin.z, vx * 0.92, vy, vz * 0.92, 0.45 + r() * 0.25, life * 0.75, r() < 0.4 ? 0xfff6c8 : 0xffe066, -6, 1.5, 2);
    }
    if (r() < 0.5) {
      const t = 0.3 + r() * 0.2;
      this.puffs.emit(origin.x + dir.x * 10, origin.y + 0.5, origin.z + dir.z * 10, dir.x * 6, 2 + r() * 2, dir.z * 6, 0.9 + r() * 0.6, 0.7 + t, r() < 0.5 ? 0x6b6f78 : 0x8c9099, -2, 1, 0);
    }
  }

  impact(kind, pos, normal, size) {
    const p = pos.clone().addScaledVector(normal, 0.04);
    this.decals.stamp(kind, p, normal, size, Math.random() * Math.PI * 2);
  }

  scorch(x, y, z) {
    const r = Math.random;
    this.sparks.emit(x, y, z, 0, 0, 0, 0.55 + r() * 0.2, 1.1, r() < 0.5 ? 0xff2a2a : 0xffffff, 0, 0, 1, 0.25);
    if (r() < 0.35) this.puffs.emit(x, y + 0.3, z, (r() - 0.5), 2 + r() * 2, (r() - 0.5), 0.5 + r() * 0.4, 0.9, 0xffffff, -1, 1, 0);
  }

  empIdle(refs, dt, intensity, time) {
    const flicker = 0.85 + Math.random() * 0.3 * intensity;
    refs.empCore.scale.setScalar(0.96 + 0.08 * flicker * intensity);
    refs.empHalo.scale.setScalar(0.6 * (0.95 + 0.15 * Math.sin(time * 23) * intensity + 0.05 * flicker));
    refs.empHalo.material.opacity = 0.12 + 0.18 * intensity * flicker;
    if (Math.random() > dt * 32 * intensity) return false;
    const orb = refs.empOrb.getWorldPosition(new THREE.Vector3());
    this.orbArc(orb, 0.6, Math.random() < 0.25 ? 0.55 : 0.15 + Math.random() * 0.3);
    return true;
  }

  orbArc(center, radius, reach, width = 0.12) {
    const r = Math.random;
    const unit = () => new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    const from = unit();
    const axis = unit().cross(from).normalize();
    const sweep = 0.8 + r() * 1.8;
    const steps = 8;
    const points = [];
    for (let k = 0; k <= steps; k++) {
      const d = from.clone().applyAxisAngle(axis, (sweep * k) / steps);
      const lift = 1.02 + Math.sin((Math.PI * k) / steps) * reach;
      const p = center.clone().addScaledVector(d, radius * lift);
      if (k > 0 && k < steps) p.add(unit().multiplyScalar(0.06));
      points.push(p);
    }
    this.lightning.add(points, 0x3fa0ff, width, 0.06);
  }

  bolt(from, to, color = 0x2f7dff, width = 0.18, life = 0.12, fork = true) {
    const strikes = life >= 0.2 ? 3 : 1;
    for (let k = 0; k < strikes; k++) {
      this.later((k * life) / strikes, () => this.strike(from, to, color, width, life / strikes + 0.03, fork));
    }
  }

  strike(from, to, color, width, life, fork) {
    const r = Math.random;
    const length = from.distanceTo(to);
    let points = [from.clone(), to.clone()];
    let offset = length * 0.2;
    while (points.length < 17 && length / (points.length - 1) > 1.1) {
      const next = [points[0]];
      for (let i = 1; i < points.length; i++) {
        const mid = points[i - 1].clone().lerp(points[i], 0.5);
        mid.x += (r() - 0.5) * offset;
        mid.y += (r() - 0.5) * offset * 0.6;
        mid.z += (r() - 0.5) * offset;
        next.push(mid, points[i]);
      }
      points = next;
      offset *= 0.55;
    }
    this.lightning.add(points, color, width * 2, life);
    if (!fork) return;
    for (let f = 0; f < 2; f++) {
      const at = points[1 + Math.floor(r() * (points.length - 2))];
      const dir = to.clone().sub(from).normalize();
      dir.x += (r() - 0.5) * 1.6;
      dir.z += (r() - 0.5) * 1.6;
      dir.y += (r() - 0.3) * 0.6;
      const end = at.clone().addScaledVector(dir.normalize(), length * (0.2 + r() * 0.25));
      this.strike(at, end, color, width * 0.6, life, false);
    }
  }

  arcTo(from, to, duration = 0.45, color = 0x1f5bff, width = 0.42) {
    for (let k = 0; k * 0.05 < duration; k++) {
      this.later(k * 0.05, () => {
        const a = from();
        const b = to();
        if (!a || !b) return;
        this.lightning.add(arcPoints(a, b), color, width * (k === 0 ? 1.3 : 1), 0.07);
        if (k === 0) this.sparkBurst(b.x, b.y, b.z, 0x9ff8ff, 10);
      });
    }
  }

  skin(x, z, height) {
    const water = this.surface(x, z, this.clock);
    return Math.abs(water - height) < 5 ? water + 0.3 : height - 1;
  }

  surge(origin, radius, life = 0.75) {
    const at = origin();
    if (!at) return;
    const r = Math.random;
    const count = 11;
    const veins = Array.from({ length: count }, (_, i) => growVein(((i + r() * 0.7) / count) * Math.PI * 2, 0, 0, 0, radius, 3)).flat();
    for (let time = 0; time < life; time += SURGE_TICK) {
      this.later(time, () => {
        const t = time / life;
        const head = radius * (1 - (1 - t) ** 2.4) + 2;
        const tail = radius * Math.max(0, (t - 0.35) / 0.65) ** 1.5;
        veins.forEach((vein, i) => {
          const lit = vein.filter((p) => p.d >= tail && p.d <= head);
          if (lit.length < 2 || r() < 0.12) return;
          const points = lit.map((p) => {
            const x = at.x + p.x + (r() - 0.5) * 0.7;
            const z = at.z + p.z + (r() - 0.5) * 0.7;
            return new THREE.Vector3(x, this.skin(x, z, at.y) + r() * 0.25, z);
          });
          this.lightning.add(points, SURGE_COLORS[i % SURGE_COLORS.length], 0.7 * (1 - t * 0.4), 0.08);
          const tip = points.at(-1);
          if (r() < 0.16) this.sparkBurst(tip.x, tip.y, tip.z, 0x9ff8ff, 2);
        });
        if (t > 0.5) return;
        const orb = origin();
        if (!orb) return;
        for (let k = 0; k < 2; k++) {
          const a = r() * Math.PI * 2;
          const reach = 2.5 + r() * 3.5;
          const x = orb.x + Math.cos(a) * reach;
          const z = orb.z + Math.sin(a) * reach;
          this.strike(orb, new THREE.Vector3(x, this.skin(x, z, orb.y), z), 0x1f5bff, 0.2, 0.07, false);
        }
      });
    }
  }

  current(from, to, life = 0.6) {
    const r = Math.random;
    for (let time = 0; time < life; time += SURGE_TICK) {
      this.later(time, () => {
        const a = from();
        const b = to();
        if (!a || !b) return;
        const span = Math.hypot(b.x - a.x, b.z - a.z);
        const steps = Math.max(4, Math.min(26, Math.round(span / 1.1)));
        const head = Math.min(1, (time + SURGE_TICK) / 0.16);
        for (const sway of [1, -1]) {
          const bend = sway * (0.6 + r() * 1.6);
          const points = [a.clone()];
          for (let i = 1; i < steps && i / steps <= head; i++) {
            const t = i / steps;
            const side = (Math.sin(t * Math.PI) * bend + (r() - 0.5) * 1.3) / (span || 1);
            const x = a.x + (b.x - a.x) * t - (b.z - a.z) * side;
            const z = a.z + (b.z - a.z) * t + (b.x - a.x) * side;
            points.push(new THREE.Vector3(x, this.skin(x, z, a.y + (b.y - a.y) * t) + r() * 0.2, z));
          }
          if (head === 1) points.push(b.clone());
          if (points.length > 1) this.lightning.add(points, sway > 0 ? 0x1f5bff : 0x2f9dff, sway > 0 ? 0.55 : 0.34, 0.07);
        }
        if (head < 1) return;
        this.orbArc(b, 1.7, 0.5, 0.3);
        this.orbArc(b, 2.3, 0.3, 0.22);
        if (r() < 0.35) this.sparkBurst(b.x, b.y, b.z, 0x9ff8ff, 4);
      });
    }
  }

  later(delay, fn) {
    if (delay <= 0) fn();
    else this.timers.push({ at: this.clock + delay, fn });
  }

  beam(from, to, color, width = 0.35, life = 0.4, sparks = 6, anchor = null) {
    const a = from.clone();
    const b = to.clone();
    for (const [w, c] of [[width, color], [width * 0.3, 0xfff0e8]]) {
      this.beams.take(c, life, (mesh, k) => {
        if (anchor) anchor.getWorldPosition(a);
        mesh.position.copy(a);
        mesh.lookAt(b);
        const s = w * (1 - k);
        mesh.scale.set(s, s, a.distanceTo(b));
        mesh.material.opacity = 1 - k * k;
      });
    }
    if (sparks) this.sparkBurst(b.x, b.y, b.z, color, sparks);
  }
}

