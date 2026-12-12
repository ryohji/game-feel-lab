import * as THREE from 'three';
import { CAMERA, FLOOR, LIGHT, RENDER } from './tuning';
import { startLoop } from './engine/loop';
import { Input } from './engine/input';

const app = document.getElementById('app')!;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, RENDER.maxPixelRatio));
renderer.setClearColor(RENDER.clearColor);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
camera.position.set(CAMERA.position.x, CAMERA.position.y, CAMERA.position.z);
camera.lookAt(CAMERA.lookAt.x, CAMERA.lookAt.y, CAMERA.lookAt.z);

scene.add(new THREE.AmbientLight(LIGHT.ambientColor, LIGHT.ambientIntensity));
const sun = new THREE.DirectionalLight(LIGHT.sunColor, LIGHT.sunIntensity);
sun.position.set(LIGHT.sunPosition.x, LIGHT.sunPosition.y, LIGHT.sunPosition.z);
scene.add(sun);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(FLOOR.size, FLOOR.size),
  new THREE.MeshStandardMaterial({ color: FLOOR.color }),
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const grid = new THREE.GridHelper(FLOOR.size, FLOOR.gridDivisions, FLOOR.gridCenterColor, FLOOR.gridColor);
grid.position.y = FLOOR.gridOffsetY;
scene.add(grid);

function resize() {
  const w = app.clientWidth;
  const h = app.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const input = new Input(renderer.domElement);

startLoop({
  update: () => {
    input.poll(); // PBI-02 以降でプレイヤー移動・攻撃に接続する
  },
  render: () => renderer.render(scene, camera),
});
