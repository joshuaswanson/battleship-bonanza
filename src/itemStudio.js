import * as THREE from 'three';
import { buildItemModel } from './boatModel.js';

const SIZE = 260;
const VIEW = new THREE.Vector3(1, 0.7, 1.25).normalize();
const FOV = 30;
const ICON_CROP = 0.82;
const TILE_CROP = 1.1;
const FOOT_LINE = -0.66;
const TALLEST = 0.64;

export class ItemStudio {
  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setSize(SIZE, SIZE);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9fd8e8, 1.6));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
    sun.position.set(4, 8, 6);
    this.scene.add(sun);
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
    const box = new THREE.Box3();
    model.traverseVisible((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingBox();
      box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
    });
    const { center, radius } = box.getBoundingSphere(new THREE.Sphere());
    model.position.sub(center);
    const pivot = new THREE.Group();
    pivot.add(model);
    const size = box.getSize(new THREE.Vector3());
    const tilt = Math.asin(VIEW.y);
    const foot = (-size.y / 2) * Math.cos(tilt) - (Math.min(size.x, size.z) / 2) * Math.sin(tilt);
    const frame = radius * TILE_CROP;
    const shrink = Math.min(1, (TALLEST * frame) / -foot);
    const lift = Math.max(0, FOOT_LINE * frame - foot * shrink) / Math.cos(tilt);
    return { pivot, lift, shrink, distance: radius / Math.sin(THREE.MathUtils.degToRad(FOV / 2)) };
  }

  shoot(id, angle, crop, raised = false) {
    const { pivot, distance, lift, shrink } = this.stand(id);
    pivot.rotation.y = angle;
    pivot.position.y = raised ? lift : 0;
    pivot.scale.setScalar(raised ? shrink : 1);
    this.scene.add(pivot);
    this.camera.position.copy(VIEW).multiplyScalar(distance * crop);
    this.camera.lookAt(0, 0, 0);
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(pivot);
  }

  icon(id) {
    if (!this.icons[id]) {
      this.shoot(id, 0, ICON_CROP);
      this.icons[id] = this.renderer.domElement.toDataURL('image/png');
    }
    return this.icons[id];
  }

  draw(id, canvas, angle) {
    this.shoot(id, angle, TILE_CROP, true);
    canvas.width = canvas.height = SIZE;
    canvas.getContext('2d').drawImage(this.renderer.domElement, 0, 0);
  }
}
