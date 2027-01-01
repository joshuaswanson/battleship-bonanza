import * as THREE from 'three';
import { GROUPS, ITEMS, ITEM_IDS, STATS, statsFor } from './items.js';
import { t, itemName, itemBlurb, comboName } from './i18n.js';
import { buildYard } from './yardProps.js';
import { buildBoat, disposeBoat, slotLock, laserWobble, aimLaserGun, buildMine, buildMissile, buildHook, aimTurret, spendMissile, reloadMissile, updateMissileTips, missileDirection, stepGun, stepLaser, stepFlame, stepSaw, flameDirection, newHeat, gunDirection, flashGun, laserDirection, pointLaserGun, launchMine, reloadMine, updateMineHolder } from './boatModel.js';
import { createWater, seaWaves as waveHeight } from './water.js';
import { Effects } from './effects.js';
import { SUN_DIR, createSky } from './world.js';
import { toon } from './toon.js';
import { ItemStudio } from './itemStudio.js';

export const PAINTS = [{ value: 0xff5a5f }, { value: 0xffb400 }, { value: 0x3ddc97 }, { value: 0x4d9de0 }, { value: 0xb57edc }, { value: 0xff8fc7 }];

const $ = (id) => document.getElementById(id);
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const POOL_RADIUS = 13;
const BOAT_SPAN = 10.5;
const BOAT_HEIGHT = 7.6;
const TAP_TRAVEL = 6;
const LOOK_SPEED = 1.8;
const GLANCE = 0.22;
const PORTRAIT = { width: 0.79, height: 0.84, right: 0.82, bottom: 0.9 };
const SLOT_KEYS = ['O', 'P'];
const SLOT_NAMES = ['frontSlot', 'backSlot'];
const TRAY_ORDER = GROUPS.flatMap((g) => ITEM_IDS.filter((id) => ITEMS[id].group === g.id));
const fits = (id, slot) => (slotLock(id) ?? slot) === slot;

export class Loadout {
  constructor({ setup, sfx, onChange }) {
    this.setup = setup;
    this.sfx = sfx;
    this.onChange = onChange;
    this.active = false;
    this.openSlot = null;
    this.tapSlot = 0;

    this.buildSlots();
    this.buildIdentity();
    this.initPreview();
    this.heat = { machinegun: newHeat(), laser: newHeat(), flamethrower: newHeat(), saw: newHeat() };
    this.busy = {};
    this.heldSlots = new Set();
    this.autoFire = { machinegun: 0, laser: 0, flamethrower: 0, saw: 0 };
    const slotFor = { KeyO: 0, KeyP: 1 };
    addEventListener('keydown', (e) => {
      if (!this.active || e.repeat) return;
      if (e.code === 'Escape') return this.closePicker();
      if (e.target instanceof HTMLInputElement) return;
      const slot = slotFor[e.code];
      if (slot === undefined) return;
      this.sfx.unlock();
      if (ITEMS[this.setup.items[slot]]?.hold) this.heldSlots.add(slot);
      else this.demo(slot);
    });
    addEventListener('keyup', (e) => this.heldSlots.delete(slotFor[e.code]));
    addEventListener('blur', () => this.heldSlots.clear());
    this.refresh();
  }

  relabel() {
    this.buildSlots();
    this.buildIdentity();
    if (this.openSlot !== null) this.buildTiles();
    this.refresh();
  }

  get studio() {
    return (this.itemStudio ??= new ItemStudio());
  }

  showThumbs() {
    for (const img of document.querySelectorAll('img[data-thumb]')) if (!img.getAttribute('src')) img.src = this.studio.icon(img.dataset.thumb);
  }

  buildSlots() {
    $('slots').innerHTML = SLOT_KEYS.map(
      (key, slot) => `<button class="slot-card" data-slot="${slot}" aria-controls="picker">
        <img alt="" draggable="false" />
        <span class="slot-text"><small>${t(SLOT_NAMES[slot])}</small><b></b></span>
        <kbd class="touch-hide">${key}</kbd>
        <svg class="slot-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15l7-7 7 7" /></svg>
      </button>`,
    ).join('');
    this.cards = [...document.querySelectorAll('.slot-card')];
    this.cards.forEach((card, slot) => card.addEventListener('click', () => (this.openSlot === slot ? this.closePicker() : this.openPicker(slot))));
    $('btn-picker-close').onclick = () => this.closePicker();
  }

  openPicker(slot) {
    this.sfx.unlock();
    this.sfx.play('pick');
    this.openSlot = slot;
    this.buildTiles();
    this.refreshPicker();
    $('picker').classList.add('on');
    const tile = this.tileFor(this.setup.items[slot]);
    tile.focus({ preventScroll: true });
    $('tiles').scrollLeft = tile.offsetLeft - ($('tiles').offsetWidth - tile.offsetWidth) / 2;
    this.aimCamera();
  }

  closePicker() {
    if (this.openSlot === null) return;
    const card = this.cards[this.openSlot];
    this.openSlot = null;
    this.sfx.play('plop');
    $('picker').classList.remove('on');
    this.refreshPicker();
    card.focus({ preventScroll: true });
    this.aimCamera();
  }

  tileFor(id) {
    return $('tiles').querySelector(`[data-id="${id}"]`);
  }

  buildTiles() {
    const slot = this.openSlot;
    $('tiles').innerHTML = TRAY_ORDER.filter((id) => fits(id, slot))
      .map(
        (id, i) => `<button class="tile" data-id="${id}" aria-label="${itemName(id)}" style="--i:${i}">
          <i class="portrait"><canvas></canvas></i><span>${itemName(id)}</span>
        </button>`,
      )
      .join('');
    this.exhibits = [...$('tiles').children].map((tile) => ({ id: tile.dataset.id, canvas: tile.querySelector('canvas'), look: 0 }));
    this.drawPortraits();
    for (const tile of $('tiles').children) {
      const { id } = tile.dataset;
      tile.addEventListener('click', () => this.choose(id));
      tile.addEventListener('mouseenter', () => {
        this.showInfo(id);
        this.sfx.play('hover');
      });
      tile.addEventListener('mouseleave', () => this.showInfo(this.setup.items[slot]));
      tile.addEventListener('focus', () => this.showInfo(id));
    }
  }

  itemsWith(id, slot) {
    const items = [...this.setup.items];
    if (items[1 - slot] === id) items[1 - slot] = items[slot];
    items[slot] = id;
    return items;
  }

  canChoose(id, slot) {
    return this.itemsWith(id, slot).every(fits);
  }

  choose(id) {
    const slot = this.openSlot;
    this.sfx.unlock();
    if (this.setup.items[slot] !== id) {
      this.setup.items.splice(0, 2, ...this.itemsWith(id, slot));
      this.sfx.play('pick');
      this.refresh();
      this.squashVel -= 4;
    }
    const tile = this.tileFor(id);
    tile.classList.remove('picked');
    void tile.offsetWidth;
    tile.classList.add('picked');
    this.demo(slot);
  }

  turnWeapons(dt) {
    if (this.openSlot === null) return;
    for (const exhibit of this.exhibits) {
      const up = exhibit.id === this.spotlight;
      if (up) exhibit.look = (exhibit.look + LOOK_SPEED * dt) % (Math.PI * 2);
      else if (exhibit.look) {
        const rest = exhibit.look > Math.PI ? Math.PI * 2 : 0;
        exhibit.look += (rest - exhibit.look) * (1 - Math.exp(-7 * dt));
        if (Math.abs(rest - exhibit.look) < 0.01) exhibit.look = 0;
      } else continue;
      this.drawPortrait(exhibit);
    }
  }

  drawPortrait({ id, canvas, look }) {
    this.studio.draw(id, canvas, this.studio.restYaw(id) + GLANCE * Math.sin(look), PORTRAIT);
  }

  drawPortraits() {
    for (const exhibit of this.exhibits) this.drawPortrait(exhibit);
  }

  showInfo(id) {
    this.spotlight = id;
    for (const tile of $('tiles').children) tile.classList.toggle('up', tile.dataset.id === id);
    $('picker-name').textContent = itemName(id);
    $('picker-blurb').textContent = itemBlurb(id);
    const stats = statsFor(this.canChoose(id, this.openSlot) ? this.itemsWith(id, this.openSlot) : this.setup.items);
    $('stats').innerHTML = STATS.map((s) => {
      const pips = Array.from({ length: 5 }, (_, i) => `<i class="${i < stats[s.id] ? 'on' : ''}"></i>`).join('');
      return `<div class="stat" style="--stat:${s.color}"><span>${t(`stat_${s.id}`)}</span><div class="pips">${pips}</div></div>`;
    }).join('');
  }

  refreshPicker() {
    this.cards.forEach((card, slot) => card.setAttribute('aria-expanded', String(slot === this.openSlot)));
    if (this.openSlot === null) return;
    const current = this.setup.items[this.openSlot];
    for (const tile of $('tiles').children) {
      tile.setAttribute('aria-pressed', String(tile.dataset.id === current));
      tile.disabled = !this.canChoose(tile.dataset.id, this.openSlot);
    }
    this.showInfo(current);
  }

  buildIdentity() {
    $('swatches').innerHTML = PAINTS.map(
      (p, i) => `<button class="swatch" data-color="${p.value}" style="--paint:${hex(p.value)}" aria-label="${t('paints')[i]}"></button>`,
    ).join('');
    for (const swatch of document.querySelectorAll('.swatch')) {
      swatch.addEventListener('click', () => {
        const swatches = [...document.querySelectorAll('.swatch')];
        const alone = swatches.filter((s) => s.offsetWidth).length === 1;
        const chosen = alone ? swatches[(swatches.indexOf(swatch) + 1) % swatches.length] : swatch;
        this.setup.color = Number(chosen.dataset.color);
        this.sfx.unlock();
        this.sfx.play('boing');
        this.refresh();
        this.splashBoat(1.2);
      });
    }
    const nameInput = $('boat-name');
    nameInput.value = this.setup.name;
    if (this.nameBound) return;
    this.nameBound = true;
    nameInput.addEventListener('input', () => {
      this.setup.name = nameInput.value.trim() || 'Sea Biscuit';
      this.onChange();
    });
  }

  refresh() {
    const { items, color } = this.setup;
    for (const swatch of document.querySelectorAll('.swatch')) {
      swatch.setAttribute('aria-pressed', String(Number(swatch.dataset.color) === color));
    }
    this.cards.forEach((card, slot) => {
      const img = card.querySelector('img');
      if (img.dataset.thumb !== items[slot]) {
        img.dataset.thumb = items[slot];
        img.removeAttribute('src');
      }
      card.querySelector('b').textContent = itemName(items[slot]);
    });
    this.refreshPicker();

    const combo = $('combo-name');
    const name = comboName(items);
    if (combo.textContent !== name) {
      combo.textContent = name;
      combo.classList.remove('pop');
      void combo.offsetWidth;
      combo.classList.add('pop');
    }

    if (this.itemStudio) this.showThumbs();
    this.rebuildBoat();
    this.onChange();
  }

  initPreview() {
    const canvas = $('preview');
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 400);
    this.scene.add(new THREE.HemisphereLight(0xe8f8ff, 0x3cc4d4, 1.5));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
    sun.position.copy(SUN_DIR).multiplyScalar(10);
    this.scene.add(sun);

    this.water = createWater({ geometry: new THREE.RingGeometry(0.01, POOL_RADIUS + 0.4, 72, 24) });
    this.scene.add(this.water.mesh);
    this.yard = buildYard(this.scene, POOL_RADIUS);
    this.sea = createWater({ geometry: new THREE.RingGeometry(POOL_RADIUS + 14, 260, 72, 8) });
    this.scene.add(this.sea.mesh);
    this.sky = createSky();
    this.sky.scale.setScalar(0.2);
    this.scene.add(this.sky);
    this.fx = new Effects(this.scene, waveHeight);
    this.fx.camera = this.camera;

    this.time = 0;
    this.spin = 0.7;
    this.spinVel = 0;
    this.squash = 0;
    this.squashVel = 0;
    this.timers = [];
    this.movers = [];
    this.jump = null;
    this.sawSpin = 0;
    this.sawBoost = 0;
    this.fade = 0;
    this.bristle = 0;

    let dragging = null;
    canvas.addEventListener('pointerdown', (e) => {
      dragging = { x: e.clientX, travel: 0 };
      canvas.setPointerCapture(e.pointerId);
      this.sfx.unlock();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - dragging.x;
      dragging.x = e.clientX;
      dragging.travel += Math.abs(dx);
      this.spin += dx * 0.012;
      this.spinVel = dx * 0.6;
    });
    canvas.addEventListener('pointerup', () => {
      if (dragging?.travel < TAP_TRAVEL) this.tap();
      dragging = null;
    });
    canvas.addEventListener('pointercancel', () => (dragging = null));

    const resize = () => {
      const { width: w, height: h } = canvas.getBoundingClientRect();
      if (!w || !h) return;
      this.renderer.setSize(w, h, false);
      this.aimCamera(true);
      if (this.openSlot !== null) this.drawPortraits();
      if (this.boat) this.render(0);
    };
    new ResizeObserver(resize).observe(canvas);
  }

  tap() {
    if (this.openSlot !== null) return this.closePicker();
    this.demo(this.tapSlot);
    this.tapSlot = 1 - this.tapSlot;
  }

  aimCamera(jump = false) {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const { offsetWidth, offsetHeight } = $('yard');
    const top = (document.querySelector('.yard-head').offsetHeight / offsetHeight) * h;
    const picker = this.openSlot === null ? null : $('picker');
    const below = picker && picker.offsetWidth === offsetWidth;
    const bottom = ((below ? picker.offsetTop + $('tiles').firstElementChild.offsetTop * 0.7 : $('yard-bar').offsetTop) / offsetHeight) * h;
    const right = picker && !below ? (picker.offsetLeft / offsetWidth) * w : w;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const unitsPerPixel = Math.max(BOAT_SPAN / right, BOAT_HEIGHT / (bottom - top));
    this.shotGoal = { dist: (unitsPerPixel * h) / (2 * tan), x: right / 2 / w - 0.5, y: (top + bottom) / 2 / h - 0.5 };
    if (jump || !this.shot) this.shot = { ...this.shotGoal };
  }

  moveCamera(dt) {
    if (!this.shot) return;
    const k = 1 - Math.exp(-9 * dt);
    for (const key of ['dist', 'x', 'y']) this.shot[key] += (this.shotGoal[key] - this.shot[key]) * k;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.camera.position.set(12, 8.8, 14.8).setLength(this.shot.dist);
    this.camera.lookAt(0, 1.5, 0);
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, -this.shot.x * w, -this.shot.y * h, w, h);
  }

  rebuildBoat() {
    this.recharge = null;
    this.timers = [];
    this.sawBoost = 0;
    for (const id of Object.keys(this.autoFire)) this.autoFire[id] = 0;
    for (const m of this.movers) if (m.grapple) this.scene.remove(m.mesh, m.rope);
    this.movers = this.movers.filter((m) => !m.grapple);
    if (this.boat) {
      this.scene.remove(this.boat.root);
      disposeBoat(this.boat);
    }
    this.heat = { machinegun: newHeat(), laser: newHeat(), flamethrower: newHeat(), saw: newHeat() };
    this.boat = buildBoat(this.setup.color, this.setup.items);
    this.scene.add(this.boat.root);
  }

  after(delay, fn) {
    this.timers.push({ at: this.time + delay, fn });
  }

  world(local) {
    return this.boat.body.localToWorld(local.clone());
  }

  forward() {
    return new THREE.Vector3(0, 0, 1).applyQuaternion(this.boat.root.quaternion);
  }

  splashBoat(power) {
    const p = this.boat.root.position;
    this.fx.splash(p.x, waveHeight(p.x, p.z, this.time), p.z, power);
    this.squashVel -= 6;
  }

  puffBoat() {
    const p = this.boat.root.position;
    for (let i = 0; i < 8; i++) this.fx.smoke(p.x + (Math.random() - 0.5) * 6, p.y + 1.5, p.z + (Math.random() - 0.5) * 6);
    this.squashVel -= 4;
  }

  demo(slot) {
    const id = this.setup.items[slot];
    if (!id || !this.boat) return;
    if (id === 'grapple' && this.movers.some((m) => m.grapple)) return;
    this.sfx.unlock();
    this.busy[id] = id === 'saw' ? 1.8 : 2.2;
    const b = this.boat;
    const fwd = this.forward();
    const up = new THREE.Vector3(0, 1, 0);
    switch (id) {
      case 'machinegun':
      case 'flamethrower':
      case 'laser':
        this.autoFire[id] = 1.6;
        break;
      case 'saw':
        this.sawBoost = 1.6;
        for (let i = 0; i < 8; i++) {
          this.after(0.15 + i * 0.16, () => {
            const p = b.saw.getWorldPosition(new THREE.Vector3());
            this.fx.sparkBurst(p.x, p.y, p.z, i % 2 ? 0xff8a7a : 0xffe066, 8);
          });
        }
        break;
      case 'missiles': {
        const mesh = buildMissile();
        mesh.scale.setScalar(0.75);
        if (!spendMissile(b, mesh.position)) return;
        this.busy.missiles = 1.2;
        this.recharge = (this.recharge ?? Promise.resolve()).then(
          () => new Promise((done) => this.after(ITEMS.missiles.recharge, () => {
            if (this.boat === b) reloadMissile(b);
            done();
          })),
        );
        this.scene.add(mesh);
        const vel = missileDirection(b, new THREE.Vector3());
        vel.x += (Math.random() - 0.5) * 0.3;
        vel.z += (Math.random() - 0.5) * 0.3;
        this.movers.push({
          mesh,
          vel: vel.normalize().multiplyScalar(26),
          gravity: 9,
          life: 1.1,
          trail: true,
          end: (m) => {
            this.fx.explosion(m.position.x, m.position.y, m.position.z, 0.8);
            for (const c of [0xff2a2a, 0x5ff4ff, 0xffe066]) this.fx.sparkBurst(m.position.x, m.position.y, m.position.z, c, 10);
            this.sfx.play('boom');
          },
        });
        this.sfx.play('missile');
        break;
      }
      case 'mines': {
        if (!b.mineLoaded.visible) return;
        const toss = slot === 0 ? 7 : -6;
        const mesh = buildMine();
        b.mineMount.getWorldPosition(mesh.position);
        this.scene.add(mesh);
        launchMine(b);
        this.after(ITEMS.mines.cooldown, () => {
          if (this.boat !== b) return;
          reloadMine(b);
          this.after(0.5, () => this.sfx.play('clank'));
        });
        this.movers.push({
          mesh,
          vel: fwd.clone().multiplyScalar(toss).addScaledVector(up, 9),
          gravity: 20,
          life: 2.2,
          float: true,
          end: (m) => {
            this.fx.explosion(m.position.x, m.position.y + 0.5, m.position.z, 1.3);
            this.sfx.play('mineBoom');
          },
        });
        this.sfx.play('plop');
        break;
      }
      case 'jetpack':
        if (this.jump) return;
        this.jump = { t: 0, dur: 1.3 };
        this.splashBoat(1.2);
        this.sfx.play('jetpack');
        break;
      case 'grapple': {
        aimTurret(b, 'grapple');
        const hook = buildHook();
        const rope = new THREE.Mesh(
          new THREE.CylinderGeometry(0.07, 0.07, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
          toon(0x34465e),
        );
        this.scene.add(hook, rope);
        b.hookHead.visible = false;
        this.movers.push({
          mesh: hook,
          rope,
          grapple: true,
          t: 0,
          life: 0.9,
          end: () => {
            this.scene.remove(rope);
            b.hookHead.visible = true;
          },
        });
        this.sfx.play('hook');
        this.after(0.42, () => this.sfx.play('hookCatch'));
        break;
      }
      case 'emp': {
        const c = b.root.position.clone().add(new THREE.Vector3(0, 1.5, 0));
        this.fx.followRing(c, 0x5ff4ff, 11, 0.7);
        for (let i = 0; i < 3; i++) this.fx.sparkBurst(c.x, c.y + 1, c.z, 0x5ff4ff, 10);
        this.fx.surge(() => b.empOrb.getWorldPosition(new THREE.Vector3()), 12);
        this.sfx.play('emp');
        break;
      }
      case 'spikes':
        this.bristle = 1;
        this.sfx.play('boing');
        this.after(0.1, () => this.sfx.play('tink'));
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2;
          const p = b.root.position;
          this.fx.sparkBurst(p.x + Math.cos(a) * 3, p.y + 0.8, p.z + Math.sin(a) * 3, 0xffffff, 6);
        }
        break;
      case 'armor':
        for (let i = 0; i < 4; i++) {
          this.after(i * 0.15, () => {
            const p = this.world(new THREE.Vector3((i % 2 ? 1 : -1) * 2, 0.4, -2 + i * 1.3));
            this.fx.sparkBurst(p.x, p.y, p.z, 0xffffff, 10);
            this.sfx.play('clank');
            this.squashVel -= 2;
          });
        }
        break;
      case 'camo':
        this.fade = 1.8;
        this.sfx.play('whoosh');
        break;
    }
  }

  swivelIdle(dt) {
    this.boat.swivels.forEach((s, i) => {
      if (s.id === 'jetpack') return;
      this.busy[s.id] = Math.max(0, (this.busy[s.id] ?? 0) - dt);
      const busy = this.busy[s.id] > 0 || this.heat[s.id]?.firing;
      const wave = Math.sin(this.time * 0.8 + i * 2.1);
      let offset = busy ? 0 : 0.55 * Math.sign(wave) * Math.sqrt(Math.abs(wave));
      if (busy && s.slot === 1) offset = Math.sin(this.time * 2.5 + i) * 0.9;
      if (busy && s.id === 'saw') offset = Math.sin(this.time * 4.5) * 1.2;
      const now = Math.atan2(Math.sin(s.group.rotation.y - s.center), Math.cos(s.group.rotation.y - s.center));
      s.group.rotation.y = s.center + now + (offset - now) * (1 - Math.exp(-(busy ? 12 : 3) * dt));
    });
  }

  stepGun(dt) {
    const b = this.boat;
    const gun = this.heat.machinegun;
    const { shots, overheatedNow } = stepGun(gun, b, dt, this.time);
    for (let i = 0; i < shots; i++) {
      const o = b.gunMount.getWorldPosition(new THREE.Vector3());
      const dir = gunDirection(b, new THREE.Vector3());
      dir.x += (Math.random() - 0.5) * 0.34;
      dir.y += (Math.random() - 0.4) * 0.1;
      dir.z += (Math.random() - 0.5) * 0.34;
      this.fx.beam(o, o.clone().addScaledVector(dir.normalize(), 28), 0xffe066, 0.12, 0.1, 2);
      flashGun(b);
      const port = b.gunSwivel.localToWorld(new THREE.Vector3(-0.55, 0.7, 0.1));
      const side = new THREE.Vector3(-1, 0, 0).applyQuaternion(b.gunSwivel.getWorldQuaternion(new THREE.Quaternion()));
      this.fx.casing(port, side, new THREE.Vector3());
      this.sfx.play('shoot');
    }
    this.afterHeat('machinegun', overheatedNow, b.gunMount);
  }

  stepLaser(dt) {
    const b = this.boat;
    const { beaming, overheatedNow } = stepLaser(this.heat.laser, b, dt, this.time);
    this.afterHeat('laser', overheatedNow, b.laserMount);
    this.laserHum = beaming ? (this.laserHum ?? 0) - dt : 0;
    if (!beaming) {
      aimLaserGun(b, null, dt);
      return;
    }
    const wobble = laserWobble(this.time, 0);
    aimLaserGun(b, wobble, dt);
    if (this.laserHum <= 0) {
      this.laserHum = 1.25;
      this.sfx.play('laser');
    }
    const muzzle = b.laserMount.getWorldPosition(new THREE.Vector3());
    const dir = laserDirection(b, new THREE.Vector3());
    dir.y = 0;
    const reach = 15;
    dir.normalize();
    dir.setY(wobble.lift * 2.5 - (muzzle.y - 0.2) / reach).normalize();
    const origin = pointLaserGun(b, dir, new THREE.Vector3());
    const end = origin.clone().addScaledVector(dir, reach * Math.hypot(1, (origin.y - 0.2) / reach));
    this.fx.beam(origin, end, 0xff2a2a, 0.5, 0.05, 1);
    if (end.y < 1.5) this.fx.scorch(end.x, waveHeight(end.x, end.z, this.time) + 0.15, end.z);
  }

  stepFlame(dt) {
    const b = this.boat;
    const { spraying, overheatedNow } = stepFlame(this.heat.flamethrower, b, dt, this.time);
    this.afterHeat('flamethrower', overheatedNow, b.flameMount);
    if (!spraying) return;
    const origin = b.flameMount.getWorldPosition(new THREE.Vector3());
    const dir = flameDirection(b, new THREE.Vector3()).setY(0).normalize();
    this.fx.flameSpray(origin, dir, new THREE.Vector3());
  }

  afterHeat(id, overheatedNow, mount) {
    if (overheatedNow) {
      this.autoFire[id] = 0;
      this.sfx.play('overheat');
    }
    if (this.heat[id].overheated && Math.random() < 0.4) {
      const p = mount.getWorldPosition(new THREE.Vector3());
      this.fx.smoke(p.x, p.y + 0.3, p.z);
    }
  }

  setFade(opacity) {
    const fading = opacity < 0.999;
    for (const m of this.boat.materials) {
      m.transparent = fading;
      m.opacity = opacity;
    }
    this.boat.body.traverse((o) => {
      if (!o.isMesh || !o.material.isShaderMaterial) return;
      if (!o.material.uniforms.uOpacity) {
        o.visible = !fading;
        return;
      }
      if (fading && !o.userData.solid) {
        o.userData.solid = o.material;
        o.material = o.material.clone();
        o.material.transparent = true;
        o.material.depthWrite = false;
      }
      if (!o.userData.solid) return;
      if (fading) o.material.uniforms.uOpacity.value = opacity;
      else {
        o.material.dispose();
        o.material = o.userData.solid;
        delete o.userData.solid;
      }
    });
  }

  render(dt) {
    this.time += dt;
    this.moveCamera(dt);
    this.turnWeapons(dt);
    const b = this.boat;
    const { root, body, saw, flag, spinners, flames } = b;

    this.spinVel *= Math.exp(-3 * dt);
    this.spin += dt * 0.35 + this.spinVel * dt * 0.02;
    root.rotation.y = this.spin;

    let lift = 0;
    if (this.jump) {
      this.jump.t += dt;
      const u = this.jump.t / this.jump.dur;
      lift = 2.4 * 4 * u * (1 - u);
      for (const f of flames) {
        f.visible = true;
        f.scale.set(0.32 + Math.random() * 0.1, 1.6 + Math.random() * 0.8, 0.32 + Math.random() * 0.1);
        const p = f.getWorldPosition(new THREE.Vector3());
        const back = this.forward().negate();
        this.fx.flame(p.x + back.x * 0.6, p.y, p.z + back.z * 0.6, back.x * 10, -1, back.z * 10);
      }
      if (u >= 1) {
        this.jump = null;
        for (const f of flames) f.visible = false;
        this.splashBoat(1.3);
        this.sfx.play('splash');
      }
    }
    root.position.set(0, waveHeight(0, 0, this.time) + 0.35 + lift, 0);
    if (!this.jump && Math.random() < dt * 2.5) {
      const a = Math.random() * Math.PI * 2;
      const x = Math.cos(a) * 3.5;
      const z = Math.sin(a) * 5;
      const p = this.world(new THREE.Vector3(x, 0, z));
      this.fx.splash(p.x, waveHeight(p.x, p.z, this.time), p.z, 0.25);
    }
    body.rotation.z = Math.sin(this.time * 1.3) * 0.05;
    body.rotation.x = Math.cos(this.time * 1.1) * 0.04 - (this.jump ? 0.15 : 0);

    this.squashVel += (-this.squash * 220 - this.squashVel * 11) * dt;
    this.squash += this.squashVel * dt;
    this.bristle = Math.max(0, this.bristle - dt * 1.8);
    const bristle = Math.sin(this.bristle * Math.PI * 3) * this.bristle * 0.12;
    const sq = Math.max(-0.35, Math.min(0.35, this.squash * 0.12));
    body.scale.set(1 - sq * 0.6 + bristle, 1 + sq + bristle, 1 - sq * 0.6 + bristle);

    if (this.fade > 0) {
      this.fade = Math.max(0, this.fade - dt);
      this.setFade(this.fade > 0 ? 1 - 0.8 * Math.sin((1 - this.fade / 1.8) * Math.PI) : 1);
    }

    this.sawBoost = Math.max(0, this.sawBoost - dt);
    if (saw) {
      const sawHeat = this.heat.saw;
      sawHeat.trigger = this.heldSlots.has(this.setup.items.indexOf('saw'));
      const { overheatedNow } = stepSaw(sawHeat, b, dt, this.time);
      this.afterHeat('saw', overheatedNow, b.saw);
      const active = this.sawBoost > 0 || sawHeat.firing;
      this.sawSpin += ((active ? 42 : 0) - this.sawSpin) * (1 - Math.exp(-(active ? 6 : 2) * dt));
      saw.rotation.x += this.sawSpin * dt;
      const glowAmount = active ? 0.55 + 0.25 * Math.sin(this.time * 45) : 0;
      b.sawShield.material.opacity += (glowAmount - b.sawShield.material.opacity) * (1 - Math.exp(-14 * dt));
    }
    this.swivelIdle(dt);
    updateMineHolder(b, dt);
    updateMissileTips(b, dt);
    for (const id of ['machinegun', 'laser', 'flamethrower']) {
      this.autoFire[id] = Math.max(0, this.autoFire[id] - dt);
      const slot = this.setup.items.indexOf(id);
      this.heat[id].trigger = slot >= 0 && (this.heldSlots.has(slot) || this.autoFire[id] > 0);
    }
    if (b.minigun) this.stepGun(dt);
    if (b.laserMount) this.stepLaser(dt);
    if (b.flameMount) this.stepFlame(dt);
    for (const sp of spinners) if (!sp.propeller) sp.mesh.rotation[sp.axis] += sp.speed * dt;
    if (b.empOrb) this.fx.empIdle(b, dt, 1, this.time);
    flag.rotation.y = Math.sin(this.time * 9) * 0.25;

    const due = this.timers.filter((t) => t.at <= this.time);
    this.timers = this.timers.filter((t) => t.at > this.time);
    for (const t of due) t.fn();

    this.movers = this.movers.filter((m) => {
      m.life -= dt;
      if (m.grapple) {
        m.t += dt;
        const from = b.hookMount.getWorldPosition(new THREE.Vector3());
        const k = m.t < 0.45 ? m.t / 0.45 : Math.max(0, 1 - (m.t - 0.45) / 0.45);
        const to = from.clone().addScaledVector(this.forward(), 24 * k).add(new THREE.Vector3(0, 2 * k, 0));
        m.mesh.position.copy(to);
        m.mesh.lookAt(to.clone().addScaledVector(this.forward(), 1));
        m.rope.position.copy(from);
        m.rope.lookAt(to);
        m.rope.scale.set(1, 1, Math.max(0.01, from.distanceTo(to)));
      } else if (m.float && m.mesh.position.y <= waveHeight(m.mesh.position.x, m.mesh.position.z, this.time) - 0.3) {
        if (!m.landed) {
          m.landed = true;
          this.fx.splash(m.mesh.position.x, m.mesh.position.y, m.mesh.position.z, 0.5);
        }
        m.mesh.position.y = waveHeight(m.mesh.position.x, m.mesh.position.z, this.time) - 0.3;
        m.mesh.rotation.x *= Math.exp(-4 * dt);
        m.mesh.rotation.z *= Math.exp(-4 * dt);
        m.mesh.userData.light.visible = (this.time * 4) % 1 < 0.5;
      } else {
        m.vel.y -= m.gravity * dt;
        m.mesh.position.addScaledVector(m.vel, dt);
        if (m.float) {
          m.mesh.rotation.x += dt * 7;
          m.mesh.rotation.z += dt * 4.5;
        }
        if (m.trail) {
          m.mesh.lookAt(m.mesh.position.clone().add(m.vel));
          this.fx.smoke(m.mesh.position.x, m.mesh.position.y, m.mesh.position.z);
        }
      }
      if (m.life <= 0) {
        m.end?.(m.mesh);
        this.scene.remove(m.mesh);
        return false;
      }
      return true;
    });

    this.water.update(this.time);
    this.sea.update(this.time);
    this.sky.position.copy(this.camera.position);
    this.yard.update(this.time);
    this.fx.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
