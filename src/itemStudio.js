import * as THREE from 'three';
import { buildItemModel } from './boatModel.js';

const ICON_SIZE = 220;
const FRAME = 1000;
const FOV = 50;
const CAMERA_HEIGHT = 0.16;
const MAX_SAMPLES = 2500;
const POSES = {
  machinegun: { yaw: -0.86, pitch: -0.42, roll: -0.22 },
  laser: { yaw: -0.44, pitch: -0.34, roll: -0.06 },
  saw: { yaw: -0.72, pitch: -0.24, roll: -0.05 },
  missiles: { yaw: -0.6, pitch: -0.22, roll: -0.05 },
  mines: { yaw: -0.5, pitch: 0.05, roll: -0.07, size: 0.86 },
  flamethrower: { yaw: -0.52, pitch: -0.22, roll: -0.05 },
  spikes: { yaw: -0.5, pitch: -0.62, roll: -0.16 },
  armor: { yaw: -0.5, pitch: -0.62, roll: -0.16 },
  camo: { yaw: -0.5, pitch: -0.62, roll: -0.16 },
  jetpack: { yaw: -0.62, pitch: -0.4, roll: -0.06 },
  grapple: { yaw: -0.5, pitch: -0.36, roll: -0.06 },
  emp: { yaw: -0.5, pitch: -0.06, roll: -0.08 },
};

export class ItemStudio {
  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8fc4e0, 1.5));
    const key = new THREE.DirectionalLight(0xfff0d8, 2.5);
    key.position.set(-5, 7, 6);
    this.scene.add(key);
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
    this.stands = {};
    this.icons = {};
  }

  stand(id) {
    return (this.stands[id] ??= this.build(id));
  }

  build(id) {
    const model = buildItemModel(id, 0xff5a5f);
    model.updateMatrixWorld(true);
    const points = [];
    const box = new THREE.Box3();
    model.traverseVisible((o) => {
      if (!o.isMesh) return;
      const { position } = o.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        const p = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld);
        box.expandByPoint(p);
        points.push(p);
      }
    });
    const { center, radius } = box.getBoundingSphere(new THREE.Sphere());
    model.position.sub(center);
    const pivot = new THREE.Group();
    pivot.rotation.order = 'ZXY';
    pivot.add(model);
    const stand = { id, pivot, distance: radius / Math.sin(THREE.MathUtils.degToRad(FOV / 2)) };
    this.pose(stand, POSES[id].yaw);
    this.camera.clearViewOffset();
    pivot.updateMatrixWorld(true);
    const stride = Math.ceil(points.length / MAX_SAMPLES);
    const bounds = new THREE.Box2();
    for (let i = 0; i < points.length; i += stride) {
      const p = points[i].sub(center).applyMatrix4(pivot.matrixWorld).project(this.camera);
      bounds.expandByPoint(new THREE.Vector2(((p.x + 1) / 2) * FRAME, ((1 - p.y) / 2) * FRAME));
    }
    return Object.assign(stand, { bounds });
  }

  pose({ id, pivot, distance }, yaw) {
    const { pitch, roll } = POSES[id];
    pivot.rotation.set(pitch, yaw, roll);
    this.camera.position.set(0, CAMERA_HEIGHT, 1).setLength(distance);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld(true);
  }

  // `area` is where the subject stands inside the picture, as fractions of its size.
  shoot(id, yaw, width, height, area) {
    const stand = this.stand(id);
    this.pose(stand, yaw);
    const { min, max } = stand.bounds;
    const scale = (POSES[id].size ?? 1) * Math.min((area.width * width) / (max.x - min.x), (area.height * height) / (max.y - min.y));
    const left = Math.max((min.x + max.x) / 2 - width / 2 / scale, max.x - (area.right * width) / scale);
    this.camera.setViewOffset(FRAME, FRAME, left, max.y - (area.bottom * height) / scale, width / scale, height / scale);
    const { domElement } = this.renderer;
    if (domElement.width !== width || domElement.height !== height) this.renderer.setSize(width, height, false);
    this.scene.add(stand.pivot);
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(stand.pivot);
    return domElement;
  }

  restYaw(id) {
    return POSES[id].yaw;
  }

  icon(id) {
    return (this.icons[id] ??= this.shoot(id, this.restYaw(id), ICON_SIZE, ICON_SIZE, { width: 0.96, height: 0.96, right: 0.98, bottom: 0.98 }).toDataURL('image/png'));
  }

  draw(id, canvas, yaw, area) {
    const ratio = Math.min(2, devicePixelRatio) * 1.25;
    const width = Math.round(canvas.offsetWidth * ratio);
    const height = Math.round(canvas.offsetHeight * ratio);
    if (!width || !height) return;
    const picture = this.shoot(id, yaw, width, height, area);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const pen = canvas.getContext('2d');
    pen.clearRect(0, 0, width, height);
    pen.drawImage(picture, 0, 0);
  }
}
