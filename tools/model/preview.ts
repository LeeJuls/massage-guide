/**
 * Renders the packed GLB with three.js in headless Chromium, the way the app will load it.
 *
 *   node tools/model/preview.ts <out.png> [--views front,back,...] [--mode grey|map|anatomy|sides|light|dark|ghost]
 *        [--highlight ID] [--height 900] [--glb other.glb] [--spot x,y,z,size,dirx,dirz]
 *
 * grey    what a visitor sees: mannequin + muscles, one matte grey
 * map     every muscle id in its own colour, to see what can be picked where
 * anatomy muscles and bones without the mannequin
 * sides   the body's left muscles blue, right muscles orange
 * light   the app's own lighting, material and contact shading, light theme
 * dark    the same in the dark theme
 * ghost   the app's see-through body, dark theme
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { transformWithOxc } from 'vite';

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
const spot = option('spot', '').split(',').filter(Boolean).map(Number);
const glb = resolve(option('glb', fileURLToPath(new URL('../../public/models/body.glb', import.meta.url))));

const page = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#2b2d31}</style>
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
<canvas id="c" hidden></canvas><canvas id="sheet"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ContactShading } from '/src/engine/shading.ts';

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
  waist: [[0,0.1,-1], [0,1.04,0], 0.34, 1.1], waistside: [[-0.7,0.1,-0.7], [-0.05,1.02,0], 0.34, 0.9],
  buttocks: [[0,0,-1], [0,0.90,0], 0.34, 1.1], buttocksthree: [[0.55,0,-0.85], [0.03,0.90,0], 0.34, 0.9],
  elbowback: [[0.15,0,-1], [0.27,1.09,0], 0.30, 0.8], elbowfront: [[0.1,0,1], [0.27,1.09,0], 0.30, 0.8],
  forearm: [[0.25,0,1], [0.29,0.98,0], 0.36, 0.7], forearmback: [[-0.25,0,-1], [0.29,0.98,0], 0.36, 0.7],
  collar: [[0,0.1,1], [0,1.40,0], 0.30, 1.2],
};
const q = ${JSON.stringify({ views, mode, highlight, height, spot })};
// "spot" is a view of any place: target, size and the side it is seen from
if (q.spot.length) VIEWS.spot = [[q.spot[4], 0.05, q.spot[5]], q.spot.slice(0, 3), q.spot[3], 1];
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true, alpha: true });
const widths = q.views.map((v) => Math.round(q.height * VIEWS[v][3]));
const scene = new THREE.Scene();
const app = ['light', 'dark', 'ghost'].includes(q.mode);
// The theme colours of the app (src/app/styles.css).
const theme = q.mode === 'light'
  ? { body: '#d9d8d5', ground: '#8e969b', light: '#ffffff', stage: '#dfe3e4', low: '#b9c1c4' }
  : { body: '#c3c4c3', ground: '#4d565c', light: '#f7f9fa', stage: '#4a5256', low: '#1f2528' };
if (!app) {
  scene.background = new THREE.Color(0x2b2d31);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x555560, 1.6));
} else {
  renderer.setClearAlpha(0);
  scene.add(new THREE.HemisphereLight(theme.light, theme.ground, 1.75), new THREE.AmbientLight(theme.light, 0.42));
}
// One matte material as in the app: surfaces that turn away darken softly.
const clay = (colour, ghost) => {
  const m = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.92, metalness: 0 });
  if (ghost) Object.assign(m, { transparent: true, opacity: 0.34, depthWrite: false });
  m.onBeforeCompile = (s) => {
    // (no backticks here: this script sits inside a template string)
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', [
      'float turned = 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) );',
      'outgoingLight *= 1.0 - 0.3 * pow( turned, 2.0 );',
      ghost ? 'diffuseColor.a = mix( diffuseColor.a, 0.82, pow( turned, 1.8 ) );' : '',
      '#include <opaque_fragment>',
    ].join('\\n'));
  };
  m.customProgramCacheKey = () => (ghost ? 'shell' : 'clay');
  return m;
};
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const gltf = await loader.loadAsync('/model.glb');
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
  if (!app) o.material = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.78, metalness: 0 });
  else if (q.mode !== 'ghost') o.material = clay(q.highlight && id === q.highlight ? colour : new THREE.Color(theme.body), false);
  else {
    // As the app does it: first claim the nearest surface, then colour only that one.
    const shell = clay(new THREE.Color(theme.body), true);
    o.geometry.clearGroups();
    o.geometry.addGroup(0, Infinity, 0);
    o.geometry.addGroup(0, Infinity, 1);
    o.material = [new THREE.MeshBasicMaterial({ colorWrite: false }), shell];
    o.renderOrder = 1;
  }
});
scene.add(gltf.scene);
const key = new THREE.DirectionalLight(app ? theme.light : 0xffffff, app ? 1.15 : 1.5);
const fill = new THREE.DirectionalLight(app ? theme.light : 0xffffff, app ? 0.3 : 0.5);
scene.add(key, fill, key.target, fill.target);
const shading = app && q.mode !== 'ghost' ? new ContactShading(renderer) : null;
// Every view is drawn on its own and copied next to the others.
const sheet = document.getElementById('sheet');
sheet.width = widths.reduce((a, b) => a + b, 0);
sheet.height = q.height;
const paper = sheet.getContext('2d');
let x = 0;
q.views.forEach((name, i) => {
  const [dir, target, h, aspect] = VIEWS[name];
  const d = new THREE.Vector3(...dir).normalize();
  const t = new THREE.Vector3(...target);
  const fov = 26;
  const distance = h / 2 / Math.tan((fov * Math.PI) / 360);
  const camera = new THREE.PerspectiveCamera(fov, widths[i] / q.height, 0.05, 30);
  camera.position.copy(t).addScaledVector(d, distance);
  if (name === 'sole') camera.up.set(0, 0, 1);
  camera.lookAt(t);
  camera.updateMatrixWorld();
  const local = (a, b, c) => new THREE.Vector3(a, b, c).applyQuaternion(camera.quaternion);
  // the app's two lights travel with the camera
  key.position.copy(t).add(app ? local(-1.9, 2.8, 2.6) : local(-1.5, 1.6, 2)); key.target.position.copy(t);
  fill.position.copy(t).add(app ? local(2.6, 0.4, 1.6) : local(2, 0.4, 0.3)); fill.target.position.copy(t);
  renderer.setSize(widths[i], q.height, false);
  renderer.render(scene, camera);
  if (shading) { shading.resize(); shading.over(scene, camera, null); }
  if (app) {
    const g = paper.createRadialGradient(x + widths[i] / 2, q.height * 0.42, 0, x + widths[i] / 2, q.height * 0.42, q.height * 0.7);
    g.addColorStop(0, theme.stage); g.addColorStop(1, theme.low);
    paper.fillStyle = g; paper.fillRect(x, 0, widths[i], q.height);
  }
  paper.drawImage(renderer.domElement, x, 0);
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
  const file = path === '/model.glb' ? glb : resolve(root, `.${path}`);
  if (file !== glb && !file.startsWith(resolve(root))) {
    response.writeHead(403).end();
    return;
  }
  try {
    const type = /\.(js|ts)$/.test(file) ? 'text/javascript' : 'application/octet-stream';
    let body: Buffer | string = await readFile(file);
    // The app's contact shading is used as it is.
    if (file.endsWith('.ts')) body = (await transformWithOxc(body.toString('utf8'), file)).code;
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
  await tab.locator('#sheet').screenshot({ path: resolve(out) });
  console.log(`preview: ${out} (${done.width}x${done.height})`);
  if (errors.length) console.error(errors.join('\n'));
} finally {
  await browser.close();
  server.close();
}
