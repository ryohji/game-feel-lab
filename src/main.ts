import * as THREE from 'three';
import { CAMERA, FLOOR, LIGHT, RENDER } from './tuning';
import { startLoop } from './engine/loop';
import { Input } from './engine/input';
import { Player } from './game/player';
import { spawnEnemies } from './game/enemies';
import { Combat } from './game/combat';
import { createHud } from './game/hud';
import { layers } from './engine/layers';
import { createLayerPanel } from './game/layerPanel';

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

// --- 層0: ベースライン（フィールなし） ---
const player = new Player();
scene.add(player.root);
const enemies = spawnEnemies(scene, player.position);
const combat = new Combat(player, enemies);
const updateHud = createHud(app);

const debug = { hits: 0, swings: 0 };
(window as unknown as { __gfl: typeof debug }).__gfl = debug;

// フィール層トグル（テスト用に window.__layers も公開）
createLayerPanel(app);
(window as unknown as { __layers: typeof layers }).__layers = layers;

startLoop({
  update: (dt) => {
    const state = input.poll();
    player.update(dt, state);
    if (state.attackPressed) combat.tryStart();
    combat.update(dt);
    debug.hits = combat.hits;
    debug.swings = combat.swings;
    updateHud(combat.hits);
  },
  render: () => renderer.render(scene, camera),
});
