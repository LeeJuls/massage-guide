import {
  AmbientLight, Box3, BufferAttribute, CanvasTexture, CatmullRomCurve3, DirectionalLight, FrontSide, HemisphereLight, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Plane, PlaneGeometry, Raycaster, Scene, Spherical, Vector2, Vector3,
  WebGLRenderer, type Intersection, type Material, type Object3D,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Side } from '../domain/plan';
import { fitDistance, planDirection, viewDirection, type P2, type V3, type ViewName } from './framing';
import { parseNodeName, type PartKind } from './naming';
import { readPalette, type Palette } from './palette';
import { coveringParts, type PeelPart } from './peel';

export type Role = 'pain' | 'local' | 'connected';
export type Depth = 1 | 2 | 3;
export interface PartRef { kind: 'muscle' | 'bone'; id: string; side: Side }
export interface PickHit extends PartRef { point: V3 }
export interface Highlight {
  kind: 'muscle' | 'bone'; id: string; side: Side; role: Role;
  /** The side of the body from which this part is best seen. What covers it from there is peeled away. */
  view: ViewName;
}

export interface SceneSpec {
  depth: Depth;
  /** `explore`: natural colours, every layer above `depth` removed. `explain`: the body turns to plaster, only highlights are coloured. */
  mode: 'explore' | 'explain';
  highlights: Highlight[];
  /** Muscle whose method is open: fully uncovered, everything else steps back. */
  focus: { id: string; side: Side; view: ViewName } | null;
}

export interface ViewerEvents {
  hover: (hit: PickHit | null, at: P2) => void;
  pick: (hit: PickHit) => void;
  frame: () => void;
  lost: () => void;
}

interface Part extends PartRef { key: string; layer: number; meshes: Mesh[]; box: Box3; samples: Vector3[]; centre: Vector3; tone: number }
interface Pose { target: Vector3; dir: Spherical; dist: number }

const FOV = 26;
const partKey = (kind: PartKind, id: string, side: Side) => `${kind}:${id}:${side}`;
const v3 = (v: Vector3): V3 => [v.x, v.y, v.z];

/** The 3D body. Knows nothing about React or about strings; it reports ids and points. */
export class Viewer {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.05, 30);
  private readonly controls: OrbitControls;
  private readonly ray = new Raycaster();
  private readonly parts = new Map<string, Part>();
  private readonly partOf = new Map<Object3D, Part>();
  private readonly context: { id: string; mesh: Mesh }[] = [];
  private readonly body = new Box3();
  private readonly lights = { sky: new HemisphereLight(), key: new DirectionalLight(), fill: new DirectionalLight(), base: new AmbientLight() };
  private readonly materials = new Map<string, Material>();
  private readonly watcher: ResizeObserver;
  private readonly reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly abort = new AbortController();
  private palette: Palette;
  private floor: Mesh | null = null;
  private spec: SceneSpec = { depth: 1, mode: 'explore', highlights: [], focus: null };
  private hovered: Part | null = null;
  private pointer: { x: number; y: number; moved: boolean; id: number } | null = null;
  private pendingHover: P2 | null = null;
  private tween: { from: Pose; to: Pose; start: number; ms: number } | null = null;
  private queued = 0;
  private size = { w: 1, h: 1 };
  /** Pixels at the top and bottom that controls cover. Read from `--inset-top` and `--inset-bottom`. */
  private inset = { top: 0, bottom: 0 };
  private lastPose: (() => void) | null = null;

  /** Throws if WebGL is not available. */
  constructor(private readonly host: HTMLElement, private readonly canvas: HTMLCanvasElement, private readonly on: ViewerEvents) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearAlpha(0);
    this.palette = readPalette(host);
    const { sky, key, fill, base } = this.lights;
    // Key and fill travel with the camera: the side being looked at is always readable.
    key.position.set(-1.6, 2.2, 3);
    fill.position.set(2.4, 0.2, 1.2);
    this.camera.add(key, fill);
    this.scene.add(this.camera, sky, base);
    this.applyPaletteToLights();

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.12, rotateSpeed: 0.8, zoomSpeed: 0.9, minDistance: 0.35, maxDistance: 7, minPolarAngle: 0.05, maxPolarAngle: Math.PI - 0.05 });
    this.controls.addEventListener('change', this.request);
    this.controls.addEventListener('start', () => { this.tween = null; this.lastPose = null; });

    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(host);
    this.resize();
    this.listen();
  }

  // ---------- loading ----------

  async load(glb: ArrayBuffer): Promise<void> {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(glb, '');
    if (this.abort.signal.aborted) return;
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((node) => {
      const name = parseNodeName(node.name) ?? parseNodeName(String(node.userData.name ?? ''));
      if (!name) return;
      const meshes: Mesh[] = [];
      node.traverse((m) => { if ((m as Mesh).isMesh) meshes.push(m as Mesh); });
      if (!meshes.length) return;
      if (name.kind === 'context') { for (const mesh of meshes) this.context.push({ id: name.id, mesh }); return; }
      this.addPart({ kind: name.kind, id: name.id, side: name.side }, Number(node.userData.layer ?? 1), meshes);
    });
    if (![...this.parts.values()].some((p) => p.kind === 'muscle')) throw new Error('The model has no named muscles');
    this.scene.add(gltf.scene);
    this.body.setFromObject(gltf.scene);
    this.addFloor();
    this.paint();
    this.home(false);
  }

  private addPart(ref: PartRef, layer: number, meshes: Mesh[]): void {
    const key = partKey(ref.kind, ref.id, ref.side);
    const known = this.parts.get(key);
    const part: Part = known ?? { ...ref, key, layer, meshes: [], box: new Box3(), samples: [], centre: new Vector3(), tone: hash(ref.id) % 5 };
    for (const mesh of meshes) {
      const pos = mesh.geometry.getAttribute('position') as BufferAttribute;
      const step = Math.max(1, Math.floor(pos.count / 160));
      for (let i = 0; i < pos.count; i += step) part.samples.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
      part.box.expandByObject(mesh);
      part.meshes.push(mesh);
      this.partOf.set(mesh, part);
    }
    part.centre.set(0, 0, 0);
    for (const s of part.samples) part.centre.add(s);
    part.centre.divideScalar(part.samples.length || 1);
    this.parts.set(key, part);
  }

  private addFloor(): void {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    r.addColorStop(0, 'rgba(255,255,255,.55)');
    r.addColorStop(0.5, 'rgba(255,255,255,.2)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
    this.floor = new Mesh(new PlaneGeometry(1, 0.72), new MeshBasicMaterial({ map: new CanvasTexture(c), color: this.palette.shadow, transparent: true, depthWrite: false }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(0, this.body.min.y - 0.004, 0.02);
    this.scene.add(this.floor);
  }

  // ---------- scene state ----------

  setScene(spec: SceneSpec): void {
    this.spec = spec;
    this.paint();
  }

  /** Call when the colour theme changes. */
  refreshPalette(): void {
    this.palette = readPalette(this.host);
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    this.applyPaletteToLights();
    if (this.floor) (this.floor.material as MeshBasicMaterial).color.copy(this.palette.shadow);
    this.paint();
  }

  private applyPaletteToLights(): void {
    const { sky, key, fill, base } = this.lights;
    sky.color.copy(this.palette.light); sky.groundColor.copy(this.palette.muscle); sky.intensity = 1.15;
    base.color.copy(this.palette.light); base.intensity = 0.55;
    key.color.set('#fff6ee'); key.intensity = 1.9;
    fill.color.copy(this.palette.light); fill.intensity = 0.5;
  }

  /** The two sides of a paired muscle, or the single midline part, that a reference stands for. */
  private resolve(kind: 'muscle' | 'bone', id: string, side: Side): Part[] {
    const at = (s: Side) => this.parts.get(partKey(kind, id, s));
    const wanted = side === 'C' ? [at('C'), at('L'), at('R')] : [at(side) ?? at('C')];
    return wanted.filter((p): p is Part => p !== undefined);
  }

  private paint(): void {
    const { spec } = this;
    const roles = new Map<string, Role>();
    const shown = new Map<string, V3>();
    const show = (parts: Part[], view: ViewName) => { for (const p of parts) shown.set(p.key, viewDirection(view, p.side)); };
    // Pain is painted last: it wins when the sore muscle is also a target.
    for (const role of ['connected', 'local', 'pain'] as const)
      for (const h of spec.highlights) if (h.role === role) for (const p of this.resolve(h.kind, h.id, h.side)) { roles.set(p.key, role); if (!spec.focus) show([p], h.view); }

    const focused = spec.focus ? this.resolve('muscle', spec.focus.id, spec.focus.side) : [];
    if (spec.focus) show(focused, spec.focus.view);
    const focus = new Set(focused.map((p) => p.key));
    const muscles: PeelPart[] = [...this.parts.values()].map((p) => ({ key: p.key, layer: p.kind === 'bone' ? 9 : p.layer, min: v3(p.box.min), max: v3(p.box.max) }));
    const peeled = coveringParts(muscles, shown);

    // Once there is a reason to look under the surface, the closed shell turns into an outline and the skeleton appears.
    const deep = (p: Part) => p.kind === 'bone' || p.layer > 1;
    const inside = focused.length ? focused.some(deep) : (spec.mode === 'explore' && spec.depth > 1) || [...roles.keys()].some((k) => deep(this.parts.get(k)!));
    // Seen from below, the rest of the body would loom behind the feet.
    this.renderer.clippingPlanes = spec.focus?.view === 'bottom' ? [new Plane(new Vector3(0, -1, 0), 0.42)] : [];

    for (const p of this.parts.values()) {
      const role = roles.get(p.key);
      let material: Material | null;
      if (focus.has(p.key)) material = this.material(role ?? 'local', p.tone);
      else if (p.kind === 'muscle' && peeled.has(p.key)) material = spec.mode === 'explain' && !role ? this.material('ghost', 0) : role ? this.material(`${role}-ghost`, 0) : null;
      else if (role) material = this.material(role, p.tone);
      else if (p.kind === 'bone') material = inside ? this.material('bone', 0) : null;
      else if (spec.mode === 'explore' && p.layer < spec.depth) material = null;
      else material = this.material(spec.mode === 'explain' ? 'plaster' : 'muscle', p.tone);
      if (p === this.hovered && material && !role) material = this.material('hover', 0);
      for (const m of p.meshes) { m.visible = material !== null; if (material) m.material = material; }
    }
    for (const { id, mesh } of this.context) {
      // The mannequin closes the head, hands and feet and fills the gaps between muscles.
      mesh.visible = id === 'mannequin' || (id === 'bones' && inside);
      mesh.material = id === 'bones' ? this.material('bone', 0) : inside ? this.material('ghost', 0) : this.material(spec.mode === 'explain' ? 'plaster' : 'soft', 2);
      mesh.renderOrder = id === 'mannequin' && inside ? 1 : 0;
    }
    this.request();
  }

  private material(name: string, tone: number): Material {
    const key = `${name}/${tone}`;
    const known = this.materials.get(key);
    if (known) return known;
    const { palette } = this;
    const ghost = name.endsWith('ghost');
    const base = name.replace(/-?ghost$/, '') || 'plaster';
    const color = (base === 'hover' ? palette.muscle.clone().lerp(palette.pain, 0.55) : palette[base as keyof Palette] ?? palette.muscle).clone();
    // Neighbouring muscles differ slightly, so their borders stay readable without outlines.
    if (base === 'muscle' || base === 'plaster') color.offsetHSL((tone - 2) * 0.004, 0, (tone - 2) * 0.014);
    const m = new MeshStandardMaterial({ color, roughness: 0.72, metalness: 0, side: FrontSide });
    if (ghost) Object.assign(m, { transparent: true, opacity: base === 'plaster' ? 0.06 : 0.28, depthWrite: false });
    if (base === 'pain' || base === 'local' || base === 'connected') { m.emissive = color.clone(); m.emissiveIntensity = 0.16; }
    // Edges that turn away from the viewer darken a little, as in a printed anatomy plate.
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <opaque_fragment>',
        'outgoingLight *= 1.0 - 0.42 * pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 2.2 );\n#include <opaque_fragment>',
      );
    };
    this.materials.set(key, m);
    return m;
  }

  // ---------- camera ----------

  view(name: ViewName, side: Side = 'L'): void {
    this.go(() => this.frameBox(this.body, viewDirection(name, side), 1.08));
  }

  home(animate = true): void {
    this.go(() => this.frameBox(this.body, [0.22, 0.02, 1], 1.08), animate);
  }

  /** Shows the painful spot together with all its targets. */
  framePlan(pain: ViewName, targets: readonly ViewName[], side: Side, around = 0.06): void {
    this.go(() => {
      const box = this.boxOf(this.spec.highlights);
      if (box.isEmpty()) return null;
      box.expandByScalar(around);
      return this.frameBox(box, planDirection(pain, targets, side), 1.12);
    });
  }

  /** Shows one part closely enough to see where to put the hands, with some body around it for orientation. */
  framePart(ref: PartRef, view: ViewName): void {
    this.go(() => {
      const box = this.boxOf([ref]);
      if (box.isEmpty()) return null;
      const size = box.getSize(new Vector3()).length();
      box.expandByScalar(Math.max(0.05, 0.2 - size * 0.25));
      const [x, y, z] = viewDirection(view, ref.side);
      const s = ref.side === 'R' ? -1 : 1;
      // A small turn shows depth, except from below, where it would only twist the feet.
      return this.frameBox(box, view === 'side' ? [x, 0.05, 0.25] : view === 'bottom' ? [x, y, z] : [x + s * 0.28, y + 0.06, z], 1.15);
    });
  }

  private boxOf(refs: readonly { kind: 'muscle' | 'bone'; id: string; side: Side }[]): Box3 {
    const box = new Box3();
    for (const r of refs) for (const p of this.resolve(r.kind, r.id, r.side)) box.union(p.box);
    return box;
  }

  private frameBox(box: Box3, dir: V3, margin: number): Pose {
    const { min, max } = box;
    const corners: V3[] = [];
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners.push([x, y, z]);
    const target = box.getCenter(new Vector3());
    const { w, h } = this.size;
    const free = Math.max(h * 0.3, h - this.inset.top - this.inset.bottom);
    const fov = (Math.atan(Math.tan((FOV * Math.PI) / 360) * (free / h)) * 360) / Math.PI;
    const dist = fitDistance(corners, v3(target), dir, fov, w / free, margin);
    return { target, dir: new Spherical().setFromVector3(new Vector3(...dir).normalize()), dist };
  }

  /** Keeps the recipe, not the result: after a resize the same thing is framed again. */
  private go(pose: () => Pose | null, animate = true): void {
    if (!this.parts.size) return;
    this.pendingHover = null;
    this.setHover(null, { x: 0, y: 0 });
    this.lastPose = () => { const p = pose(); if (p) this.apply(p); };
    const to = pose();
    if (!to) return;
    if (!animate || this.reduceMotion.matches) { this.tween = null; this.apply(to); return; }
    const offset = this.camera.position.clone().sub(this.controls.target);
    const from: Pose = { target: this.controls.target.clone(), dist: offset.length(), dir: new Spherical().setFromVector3(offset) };
    // Turn the short way round.
    from.dir.theta = to.dir.theta + ((((from.dir.theta - to.dir.theta) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    this.tween = { from, to, start: performance.now(), ms: 650 };
    this.request();
  }

  private apply(p: Pose): void {
    this.controls.target.copy(p.target);
    this.camera.position.setFromSpherical(new Spherical(p.dist, Math.min(Math.PI - 0.06, Math.max(0.06, p.dir.phi)), p.dir.theta)).add(p.target);
    this.camera.lookAt(p.target);
    this.request();
  }

  zoom(factor: number): void {
    this.tween = null; this.lastPose = null;
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.setLength(Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, offset.length() / factor)));
    this.camera.position.copy(this.controls.target).add(offset);
    this.request();
  }

  rotate(dTheta: number, dPhi: number): void {
    this.tween = null; this.lastPose = null;
    const s = new Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    this.apply({ target: this.controls.target.clone(), dist: s.radius, dir: new Spherical(1, s.phi + dPhi, s.theta + dTheta) });
  }

  // ---------- points for the 2D overlay ----------

  /** A point on the part's surface, on the side from which that part is usually looked at. */
  anchor(ref: PartRef, view: ViewName): Vector3 | null {
    const found = this.resolve(ref.kind, ref.id, ref.side);
    const p = found.find((q) => q.side === 'C') ?? found.find((q) => q.side === 'L') ?? found[0];
    if (!p) return null;
    const dir = new Vector3(...viewDirection(view, p.side));
    let best: Vector3 | null = null;
    let score = Infinity;
    for (const s of p.samples) {
      const off = s.clone().sub(p.centre);
      const along = off.dot(dir);
      const v = off.lengthSq() - along * along - along * 0.02;
      if (along > -0.004 && v < score) { score = v; best = s; }
    }
    return (best ?? p.centre).clone();
  }

  anchorAt(p: V3): Vector3 { return new Vector3(...p); }

  /** An arc from `a` to `b` that swings clear of the body, as points in space. */
  arc(a: Vector3, b: Vector3, segments = 28): Vector3[] {
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const axis = new Vector3(this.body.getCenter(new Vector3()).x, mid.y, 0);
    const out = mid.clone().sub(axis).setY(0);
    if (out.length() < 0.03) out.copy(this.camera.position).sub(mid).setY(0);
    mid.add(out.normalize().multiplyScalar(0.07 + a.distanceTo(b) * 0.3));
    return new CatmullRomCurve3([a, mid, b], false, 'centripetal').getPoints(segments);
  }

  /** Canvas position of a point, in CSS pixels, and whether it faces the viewer. */
  project(p: Vector3): P2 & { facing: boolean } {
    const n = p.clone().project(this.camera);
    const out = p.clone().setY(0).normalize();
    const cam = this.camera.position.clone().sub(p).setY(0).normalize();
    return { x: ((n.x + 1) / 2) * this.size.w, y: ((1 - n.y) / 2) * this.size.h, facing: out.dot(cam) > -0.25 };
  }

  get viewport(): { w: number; h: number } { return this.size; }

  // ---------- input ----------

  private listen(): void {
    const o = { signal: this.abort.signal };
    const at = (e: PointerEvent): P2 => { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    this.canvas.addEventListener('pointerdown', (e) => { this.pointer = this.pointer ? null : { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId }; this.setHover(null, at(e)); }, o);
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.pointer && Math.hypot(e.clientX - this.pointer.x, e.clientY - this.pointer.y) > 6) this.pointer.moved = true;
      if (e.pointerType === 'mouse' && e.buttons === 0) { this.pendingHover = at(e); this.request(); }
    }, o);
    this.canvas.addEventListener('pointerup', (e) => {
      const p = this.pointer;
      this.pointer = null;
      if (!p || p.moved || p.id !== e.pointerId || e.button !== 0) return;
      const hit = this.hit(at(e));
      if (hit) this.on.pick({ kind: hit.part.kind, id: hit.part.id, side: hit.part.side, point: v3(hit.point) });
    }, o);
    this.canvas.addEventListener('pointercancel', () => { this.pointer = null; }, o);
    this.canvas.addEventListener('pointerleave', (e) => { this.pendingHover = null; this.setHover(null, at(e)); }, o);
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.on.lost(); }, o);
    this.canvas.addEventListener('keydown', (e) => {
      const step = 0.22;
      const act: Record<string, () => void> = {
        ArrowLeft: () => this.rotate(-step, 0), ArrowRight: () => this.rotate(step, 0),
        ArrowUp: () => this.rotate(0, -step), ArrowDown: () => this.rotate(0, step),
        '+': () => this.zoom(1.2), '=': () => this.zoom(1.2), '-': () => this.zoom(1 / 1.2), '0': () => this.home(),
      };
      const run = e.ctrlKey || e.metaKey || e.altKey ? undefined : act[e.key];
      if (run) { e.preventDefault(); run(); }
    }, o);
  }

  private hit(at: P2): { part: Part; point: Vector3 } | null {
    this.ray.setFromCamera(new Vector2((at.x / this.size.w) * 2 - 1, 1 - (at.y / this.size.h) * 2), this.camera);
    const solid = (m: Mesh) => m.visible && !(m.material as Material).transparent;
    const meshes = [...this.partOf.keys()].filter((m) => solid(m as Mesh));
    const first: Intersection | undefined = this.ray.intersectObjects(meshes, false)[0];
    if (!first) return null;
    // Unnamed bones and throat muscles hide what lies well behind them, but not what they only just cover.
    const wall = this.ray.intersectObjects(this.context.map((c) => c.mesh).filter(solid), false)[0];
    if (wall && wall.distance < first.distance - 0.03) return null;
    return { part: this.partOf.get(first.object)!, point: first.point };
  }

  private setHover(hit: { part: Part; point: Vector3 } | null, at: P2): void {
    const part = hit?.part ?? null;
    if (part !== this.hovered) { this.hovered = part; this.canvas.style.cursor = part ? 'pointer' : ''; this.paint(); }
    this.on.hover(hit && part ? { kind: part.kind, id: part.id, side: part.side, point: v3(hit.point) } : null, at);
  }

  // ---------- frames ----------

  /** Draws one frame soon. Nothing is drawn while nothing changes. */
  readonly request = (): void => {
    if (!this.queued && !this.abort.signal.aborted) this.queued = requestAnimationFrame(this.draw);
  };

  private readonly draw = (now: number): void => {
    this.queued = 0;
    if (this.tween) {
      const { from, to, start, ms } = this.tween;
      const k = Math.min(1, Math.max(0, (now - start) / ms));
      const e = 1 - (1 - k) ** 3;
      const mix = (a: number, b: number) => a + (b - a) * e;
      this.apply({ target: from.target.clone().lerp(to.target, e), dist: mix(from.dist, to.dist), dir: new Spherical(1, mix(from.dir.phi, to.dir.phi), mix(from.dir.theta, to.dir.theta)) });
      if (k >= 1) this.tween = null;
    }
    if (this.controls.update()) this.request();
    if (this.pendingHover) { const at = this.pendingHover; this.pendingHover = null; this.camera.updateMatrixWorld(); this.setHover(this.hit(at), at); }
    this.renderer.render(this.scene, this.camera);
    this.on.frame();
  };

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.size = { w, h };
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    const css = getComputedStyle(this.host);
    this.inset = { top: parseFloat(css.getPropertyValue('--inset-top')) || 0, bottom: parseFloat(css.getPropertyValue('--inset-bottom')) || 0 };
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, 0, (this.inset.bottom - this.inset.top) / 2, w, h);
    this.tween = null;
    this.lastPose?.();
    // Resizing clears the canvas; draw at once so it never flashes.
    if (this.parts.size) { cancelAnimationFrame(this.queued); this.queued = 0; this.draw(performance.now()); }
  }

  dispose(): void {
    this.abort.abort();
    cancelAnimationFrame(this.queued);
    this.watcher.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => { if ((o as Mesh).isMesh) (o as Mesh).geometry.dispose(); });
    for (const m of this.materials.values()) m.dispose();
    this.renderer.dispose();
  }
}

function hash(s: string): number {
  let h = 7;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

