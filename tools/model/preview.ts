/**
 * Renders the packed GLB with three.js in headless Chromium, the way the app will load it.
 *
 *   node tools/model/preview.ts <out.png> [--views front,back,...] [--mode grey|map|anatomy|sides] [--highlight ID] [--width 1600]
 *
 * grey    what a visitor sees: mannequin + muscles, one matte grey
 * map     every muscle id in its own colour, to see what can be picked where
 * anatomy muscles and bones without the mannequin
 * sides   the body's left muscles blue, right muscles orange
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const [out, ...rest] = process.argv.slice(2);
if (!out) throw new Error('usage: node tools/model/preview.ts <out.png> [options]');
const option = (name: string, fallback: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1]! : fallback;
};
const views = option('views', 'front,back,side,three').split(',');
const mode = option('mode', 'grey');
const highlight = option('highlight', '');
const height = Number(option('height', '900'));

const page = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#2b2d31}</style>
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
<canvas id="c"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// name -> [direction the camera sits in, target, view height, width/height]
const VIEWS = {
  front: [[0,0,1], [0,0.86,0], 1.82, 0.52], back: [[0,0,-1], [0,0.86,0], 1.82, 0.52],
  side: [[1,0,0], [0,0.86,0], 1.82, 0.40], three: [[0.6,0.08,0.8], [0,0.86,0], 1.82, 0.50],
  threeback: [[-0.6,0.08,-0.8], [0,0.86,0], 1.82, 0.50],
  head: [[0.5,0.05,0.86], [0,1.58,0.01], 0.40, 0.80], headfront: [[0,0,1], [0,1.58,0], 0.40, 0.80],
  headback: [[0,0,-1], [0,1.56,0], 0.40, 0.80], headside: [[1,0,0], [0,1.56,0], 0.40, 0.85],
  upperback: [[0,0,-1], [0,1.27,0], 0.62, 0.90], lowback: [[0,0,-1], [0,0.98,0], 0.55, 0.90],
  torso: [[0,0,1], [0,1.22,0], 0.66, 0.90], hips: [[0,0,1], [0,0.90,0], 0.50, 0.90],
  legs: [[0,0,1], [0,0.45,0], 0.95, 0.56], legsback: [[0,0,-1], [0,0.45,0], 0.95, 0.56],
  hand: [[0.25,0,1], [0.33,0.84,0], 0.28, 0.80], handback: [[-0.25,0,-1], [0.33,0.84,0], 0.28, 0.80],
  foot: [[0.55,0.45,0.7], [0.1,0.07,0.02], 0.36, 1.1], sole: [[0,-1,0], [0,0.04,0.02], 0.36, 1.0],
  neck: [[0.35,0.05,0.93], [0,1.46,0], 0.34, 1.0], axilla: [[0.3,-0.1,0.95], [0.14,1.27,0], 0.4, 0.9],
  below: [[0,-0.75,0.66], [0,0.84,0], 0.34, 1.0], belowback: [[0,-0.75,-0.66], [0,0.84,0], 0.34, 1.0],
  knee: [[0.25,0.05,0.97], [0.09,0.50,0], 0.30, 0.9], kneeback: [[0.1,0.05,-1], [0.09,0.50,0], 0.30, 0.9],
};
const q = ${JSON.stringify({ views, mode, highlight, height })};
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true });
const widths = q.views.map((v) => Math.round(q.height * VIEWS[v][3]));
renderer.setSize(widths.reduce((a, b) => a + b, 0), q.height);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2b2d31);
scene.add(new THREE.HemisphereLight(0xffffff, 0x555560, 1.6));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const gltf = await loader.loadAsync('/public/models/body.glb');
const colours = new Map();
const colourOf = (id) => {
  if (!colours.has(id)) colours.set(id, new THREE.Color().setHSL((colours.size * 0.618) % 1, 0.65, colours.size % 2 ? 0.42 : 0.6));
  return colours.get(id);
};
gltf.scene.traverse((o) => {
  if (!o.isMesh) return;
  const { kind, id } = o.userData;
  const mannequin = o.name === 'context__mannequin';
  o.visible = q.mode === 'anatomy' ? !mannequin && o.name !== 'context__soft' : kind === 'muscle' || mannequin;
  let colour = new THREE.Color(0xb9babd);
  if (q.mode === 'map' && kind === 'muscle') colour = colourOf(id);
  if (q.mode === 'sides' && kind === 'muscle') colour = new THREE.Color({ L: 0x3f7fe0, R: 0xe08a3f, C: 0x55aa55 }[o.userData.side]);
  if (q.highlight && id === q.highlight) colour = new THREE.Color(0x3f7fe0);
  o.material = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.78, metalness: 0 });
});
scene.add(gltf.scene);
const key = new THREE.DirectionalLight(0xffffff, 1.5);
const rim = new THREE.DirectionalLight(0xffffff, 0.5);
scene.add(key, rim, key.target, rim.target);
renderer.setScissorTest(true);
let x = 0;
q.views.forEach((name, i) => {
  const [dir, target, h, aspect] = VIEWS[name];
  const d = new THREE.Vector3(...dir).normalize();
  const t = new THREE.Vector3(...target);
  const half = h / 2;
  const camera = new THREE.OrthographicCamera(-half * aspect, half * aspect, half, -half, 0.05, 20);
  camera.position.copy(t).addScaledVector(d, 4);
  if (name === 'sole') camera.up.set(0, 0, 1);
  camera.lookAt(t);
  camera.updateMatrixWorld();
  const local = (a, b, c) => new THREE.Vector3(a, b, c).applyQuaternion(camera.quaternion);
  key.position.copy(t).add(local(-1.5, 1.6, 2)); key.target.position.copy(t);
  rim.position.copy(t).add(local(2, 0.4, 0.3)); rim.target.position.copy(t);
  renderer.setViewport(x, 0, widths[i], q.height);
  renderer.setScissor(x, 0, widths[i], q.height);
  renderer.render(scene, camera);
  x += widths[i];
});
window.done = { width: x, height: q.height, meshes: gltf.scene.children.length };
</script>`;

const server = createServer(async (request, response) => {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  if (path === '/') {
    response.writeHead(200, { 'content-type': 'text/html' }).end(page);
    return;
  }
  const file = resolve(root, `.${path}`);
  if (!file.startsWith(resolve(root))) {
    response.writeHead(403).end();
    return;
  }
  try {
    const type = file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': type }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const address = server.address();
if (!address || typeof address === 'string') throw new Error('no port');

// The installed Edge or Chrome, headless with a throwaway profile; set PREVIEW_CHANNEL to change it.
const browser = await chromium.launch({
  channel: process.env.PREVIEW_CHANNEL ?? 'msedge',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const tab = await browser.newPage({ viewport: { width: 800, height } });
  const errors: string[] = [];
  tab.on('pageerror', (e) => errors.push(e.message));
  tab.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await tab.goto(`http://127.0.0.1:${address.port}/`);
  const handle = await tab.waitForFunction('window.done', undefined, { timeout: 90_000 }).catch((e) => {
    throw new Error(`${e.message}\n${errors.join('\n')}`);
  });
  const done = (await handle.jsonValue()) as { width: number; height: number };
  mkdirSync(dirname(resolve(out)), { recursive: true });
  await tab.setViewportSize({ width: done.width, height: done.height });
  await tab.locator('#c').screenshot({ path: resolve(out) });
  console.log(`preview: ${out} (${done.width}x${done.height})`);
  if (errors.length) console.error(errors.join('\n'));
} finally {
  await browser.close();
  server.close();
}
