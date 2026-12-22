import {
  AddEquation, AmbientLight, Box3, BufferAttribute, CanvasTexture, Color, CustomBlending, DirectionalLight, FrontSide, HemisphereLight, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, Plane, PlaneGeometry, Raycaster, Scene, Spherical, SrcAlphaFactor, Vector2, Vector3, Vector4,
  WebGLRenderer, type Intersection, type Material, type Object3D, type WebGLProgramParametersWithUniforms,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Side } from '../domain/plan';
import type { Showing } from '../domain/schema';
import type { Spot } from '../domain/spot';
import { DemoStage, type Guide } from './demo/stage';
import { fitDistance, planDirection, viewDirection, type P2, type V3, type ViewName } from './framing';
import { makeBones, rig, SKIN_HEAD } from './move/skin';
import { BURIED } from './move/rig';
import { MotionStage } from './move/stage';
import { parseNodeName, type PartKind } from './naming';
import { readPalette, type Palette } from './palette';
import { coveringParts } from './peel';
import { ContactShading } from './shading';

export type Role = 'pain' | 'local' | 'connected';
export type Depth = 1 | 2 | 3;
export interface PartRef { kind: 'muscle' | 'bone'; id: string; side: Side }
export interface Highlight {
  kind: 'muscle' | 'bone'; id: string; side: Side; role: Role;
  /** The side of the body from which this part is best seen. What covers it from there turns translucent. */
  view: ViewName;
}

export interface SceneSpec {
  depth: Depth;
  /** `explore`: the layers above `depth` are translucent and the rest can be picked. `explain`: coloured parts are picked first, also through the body. */
  mode: 'explore' | 'explain';
  /** Vertebrae shown for orientation once the body is translucent: the painful area's own (`core`), and neighbours over which they fade out. */
  spine: { core: string[]; ends: string[] } | null;
  /** A painful area that no surface muscle stands for. The skin around these bones is tinted instead. */
  area: { bones: string[]; side: Side } | null;
  highlights: Highlight[];
  /** Muscle whose method is open: everything else steps back. */
  focus: { id: string; side: Side; view: ViewName } | null;
}

/** The whole area under the pointer: its muscles, or the skin around these bones where the muscles run on into other areas. */
export interface Lit { muscles: string[]; bones: string[]; side: Side }

export interface ViewerEvents {
  /** Returns what should light up under the pointer. */
  hover: (spot: Spot | null, at: P2) => Lit | null;
  pick: (spot: Spot) => void;
  frame: () => void;
  /** The demonstration went on to its next movement by itself. */
  clip: (index: number) => void;
  lost: () => void;
}

interface Part extends PartRef { key: string; layer: number; meshes: Mesh[]; box: Box3; samples: Vector3[]; centre: Vector3 }
interface Pose { target: Vector3; dir: Spherical; dist: number }

const FOV = 26;
type Clay = Role | `${Role}-aside` | 'body' | 'spine' | 'hover';
/** How long a colour takes to rise, and how long the connected muscles wait for the line to set off. */
const GLOW = { ms: 700, wait: { pain: 0, local: 500, connected: 1000, hover: 0 } } as const;
/** An unhurried turn of the camera. */
const TURN = 1100;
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
  private spec: SceneSpec = { depth: 1, mode: 'explore', spine: null, area: null, highlights: [], focus: null };
  private readonly glow = new Map<Role | 'hover', { start: number; level: number; ms: number }>();
  /** Shared by every material: soft patches of colour on the skin. 0 is the area under the pointer, 1 and 2 the painful area, once for each side. */
  private readonly patch = { centre: { value: [0, 1, 2].map(() => new Vector3()) }, half: { value: [0, 1, 2].map(() => new Vector3(1, 1, 1)) }, tint: { value: [0, 1, 2].map(() => new Color()) }, amount: { value: [0, 0, 0] }, spine: { value: new Vector4() }, on: [false, false, false] };
  /** How the body stands. Shared by every material that draws it. */
  private readonly bones = makeBones();
  private readonly demo: DemoStage;
  private readonly motion: MotionStage;
  /** Meshes that do not know their joints yet. */
  private stiff: Mesh[] = [];
  private readonly shading: ContactShading;
  /** Switched off for good where a frame takes too long. */
  private shaded = true;
  private slow = 0;
  private last = 0;
  private inside = false;
  private lit: Lit | null = null;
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
    this.shading = new ContactShading(this.renderer, this.bones);
    this.demo = new DemoStage((from, dir, far) => this.skinAt(from, dir, far), on.clip);
    this.demo.paint(this.palette);
    this.motion = new MotionStage(this.bones, this.demo.dents, on.clip);
    this.motion.paint(this.palette);
    this.scene.add(this.demo.group, this.motion.group);
    const { sky, key, fill, base } = this.lights;
    // Key and fill travel with the camera: the side being looked at is always readable.
    key.position.set(-1.9, 2.8, 2.6);
    fill.position.set(2.6, 0.4, 1.6);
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
      if (name.kind === 'context') { for (const mesh of meshes) { layered(mesh); this.context.push({ id: name.id, mesh }); } return; }
      this.addPart({ kind: name.kind, id: name.id, side: name.side }, Number(node.userData.layer ?? 1), meshes);
    });
    if (![...this.parts.values()].some((p) => p.kind === 'muscle')) throw new Error('The model has no named muscles');
    this.scene.add(gltf.scene);
    this.stiff = [...[...this.parts.values()].flatMap((p) => p.meshes), ...this.context.filter((c) => c.id === 'mannequin').map((c) => c.mesh)];
    this.body.setFromObject(gltf.scene);
    this.addFloor();
    this.paint();
    this.home(false);
  }

  /** The arm that demonstrates. Without it, tools are still shown. */
  async loadArm(glb: ArrayBuffer): Promise<void> {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(glb, '');
    if (this.abort.signal.aborted) return;
    this.demo.setArm(gltf.scene);
    this.request();
  }

  private addPart(ref: PartRef, layer: number, meshes: Mesh[]): void {
    const key = partKey(ref.kind, ref.id, ref.side);
    const known = this.parts.get(key);
    const part: Part = known ?? { ...ref, key, layer, meshes: [], box: new Box3(), samples: [], centre: new Vector3() };
    for (const mesh of meshes) {
      const pos = mesh.geometry.getAttribute('position') as BufferAttribute;
      const step = Math.max(1, Math.floor(pos.count / 160));
      for (let i = 0; i < pos.count; i += step) part.samples.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
      part.box.expandByObject(mesh);
      layered(mesh);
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
    this.demo.paint(this.palette);
    this.motion.paint(this.palette);
    if (this.floor) (this.floor.material as MeshBasicMaterial).color.copy(this.palette.shadow);
    this.paint();
  }

  // ---------- demonstration ----------

  setDemo(shown: Showing | null, side: Side): void {
    const motion = shown && 'base' in shown ? shown : null;
    this.demo.set(shown && !('base' in shown) ? shown : null, side);
    if (motion) this.bend(Infinity);
    const changed = motion !== null || this.motion.active;
    this.motion.set(motion, side);
    if (changed) { this.setHover(null, { x: 0, y: 0 }); this.layFloor(); this.paint(); }
    this.request();
  }

  /** Works out the joints ahead of time, a little in every pause, so that opening a method does not stall. */
  prepareMotion(): void {
    if (this.abort.signal.aborted || !this.stiff.length) return;
    this.bend(8);
    setTimeout(() => this.prepareMotion(), 16);
  }

  private bend(ms: number): void {
    const start = performance.now();
    while (this.stiff.length && performance.now() - start < ms) rig(this.stiff.pop()!);
  }

  /** The shadow lies under the body, however that stands, sits or lies. */
  private layFloor(): void {
    if (!this.floor) return;
    const s = this.motion.active ? this.motion.shadow() : { x: 0, z: 0.02, w: 1, d: 0.72 };
    this.floor.position.x = s.x; this.floor.position.z = s.z;
    this.floor.scale.set(s.w, s.d / 0.72, 1);
  }

  /** `held` repeats this movement; otherwise the next one follows. */
  showClip(index: number, held: boolean): void { this.demo.show(index, held); this.motion.show(index, held); this.request(); }

  playDemo(on: boolean): void { this.demo.playing = this.motion.playing = on; this.last = performance.now(); this.request(); }

  /** Which way the touch moves, for the overlay. */
  get demoGuide(): Guide | null { return this.demo.guide; }

  private skinAt(from: Vector3, dir: Vector3, far: number): { point: Vector3; normal: Vector3 } | null {
    this.ray.set(from, dir);
    this.ray.far = far;
    const outer = [...[...this.parts.values()].filter((p) => p.kind === 'muscle' && p.box.distanceToPoint(from) < far).flatMap((p) => p.meshes), ...this.context.filter((c) => c.id === 'mannequin').map((c) => c.mesh)];
    const hit = this.ray.intersectObjects(outer, false)[0];
    this.ray.far = Infinity;
    return hit?.face ? { point: hit.point, normal: hit.face.normal.clone().transformDirection(hit.object.matrixWorld) } : null;
  }

  /** Lets the skin give way where it is touched. Every material that draws the body needs it, or its layers would drift apart. */
  private yielding(s: WebGLProgramParametersWithUniforms): void {
    Object.assign(s.uniforms, { dentAt: this.demo.dents.at, dentBy: this.demo.dents.by }, this.bones);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld; uniform vec3 dentAt[2]; uniform vec4 dentBy[2];${SKIN_HEAD}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\ngatherBones(); objectNormal = turnedByBones( objectNormal );')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        vec3 dented = vWorld;
        for ( int i = 0; i < 2; i ++ ) { vec3 d = vWorld - dentAt[ i ]; dented += dentBy[ i ].xyz * exp( - dot( d, d ) / ( dentBy[ i ].w * dentBy[ i ].w ) ); }
        gatherBones();
        // Colours and dents belong to the resting body; only then does it take its posture.
        mvPosition = viewMatrix * vec4( movedByBones( dented ), 1.0 );
        gl_Position = projectionMatrix * mvPosition;`);
  }

  private applyPaletteToLights(): void {
    const { sky, key, fill, base } = this.lights;
    const { light, ground } = this.palette;
    // One large soft light from above, a weaker one from the side: the relief shows in the shading, not in shine.
    sky.color.copy(light); sky.groundColor.copy(ground); sky.intensity = 1.75;
    base.color.copy(light); base.intensity = 0.42;
    key.color.copy(light); key.intensity = 1.15;
    fill.color.copy(light); fill.intensity = 0.3;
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
    if (spec.area) roles.set('area', 'pain');
    this.warm(new Set(roles.values()));

    // As soon as something lies under the surface, the whole body becomes a translucent shell around it. Nothing is taken away.
    const covering = coveringParts([...this.parts.values()].map((p) => ({ key: p.key, layer: p.kind === 'bone' ? 9 : p.layer, min: v3(p.box.min), max: v3(p.box.max) })), shown);
    const deeper = spec.mode === 'explore' && spec.depth > 1;
    this.inside = deeper || covering.size > 0;
    const spine = new Set(this.inside && spec.spine ? [...spec.spine.core, ...spec.spine.ends] : []);
    this.fadeSpine();
    this.placePatch(1, spec.area?.bones ?? [], spec.area?.side === 'R' ? 'R' : 'L');
    this.placePatch(2, spec.area?.side === 'C' ? spec.area.bones : [], 'R');
    const lit = new Set(this.lit && !this.lit.bones.length ? this.lit.muscles.flatMap((id) => this.resolve('muscle', id, this.lit!.side)) : []);
    // Seen from below, the rest of the body would loom behind the feet.
    this.renderer.clippingPlanes = spec.focus?.view === 'bottom' && !this.motion.active ? [new Plane(new Vector3(0, -1, 0), 0.42)] : [];

    for (const p of this.parts.values()) {
      const role = roles.get(p.key);
      const aside = spec.focus !== null && !focused.includes(p);
      const solid = deeper && p.layer >= spec.depth;
      let name: string | null;
      if (p.kind === 'bone') name = role ?? (spine.has(p.id) ? 'spine' : null);
      else if (role) name = `${role}${aside ? '-aside' : ''}${this.inside && (aside || covering.has(p.key)) ? '-shell' : ''}`;
      else name = `${lit.has(p) ? 'hover' : 'body'}${this.inside && !solid ? '-shell' : ''}`;
      if (this.motion.active && !role && BURIED.has(p.id)) name = null;
      for (const m of p.meshes) this.dress(m, name);
    }
    // The bones and soft parts without a name stay hidden: this is a mannequin, not a dissection.
    for (const { id, mesh } of this.context) this.dress(mesh, id === 'mannequin' ? (this.inside ? 'body-shell' : 'body') : null);
    this.request();
  }

  /** Lays a soft patch over the skin around the given bones. */
  private placePatch(i: 0 | 1 | 2, bones: readonly string[], side: Side): void {
    const box = this.areaBox(bones, side);
    this.patch.on[i] = !box.isEmpty();
    this.tint(i ? 'pain' : 'hover');
    if (box.isEmpty()) return;
    box.getCenter(this.patch.centre.value[i]!);
    box.getSize(this.patch.half.value[i]!).multiplyScalar(0.5);
  }

  private areaBox(bones: readonly string[], side: Side): Box3 {
    const box = this.boxOf(bones.map((id) => ({ kind: 'bone', id, side })));
    if (box.isEmpty()) return box;
    // Along the spine the area is as wide as the back; a single bone, such as the kneecap, only has a rim.
    if (bones[0]!.startsWith('vertebra-') || bones.length > 1) { box.min.x = -0.12; box.max.x = 0.12; box.min.y -= 0.02; box.max.y += 0.02; box.min.z -= 0.12; box.max.z = (box.min.z + 0.12 + box.max.z) / 2 + 0.02; }
    else box.expandByScalar(0.035);
    return box;
  }

  private fadeSpine(): void {
    const { spine } = this.spec;
    const range = (ids: readonly string[]) => this.boxOf(ids.map((id) => ({ kind: 'bone', id, side: 'C' })));
    const core = range(spine?.core ?? []);
    if (core.isEmpty()) return;
    const all = core.clone().union(range(spine!.ends));
    // Where the row has no neighbour to fade over, it fades within its own last bone.
    const step = 0.03;
    this.patch.spine.value.set(all.min.y, Math.max(core.min.y, all.min.y + step), Math.min(core.max.y, all.max.y - step), all.max.y);
  }

  private dress(mesh: Mesh, name: string | null): void {
    mesh.visible = name !== null;
    if (!name) return;
    const shell = name.endsWith('-shell');
    // The shell first claims its nearest surface, then colours only that one, so overlapping muscles do not pile up into a haze.
    mesh.material = shell ? [this.material('claim'), this.material(name)] : this.material(name);
    mesh.renderOrder = shell ? 1 : 0;
  }

  private material(name: string): Material {
    const known = this.materials.get(name);
    if (known) return known;
    const made = name === 'claim'
      ? Object.assign(new MeshBasicMaterial({ colorWrite: false }), { onBeforeCompile: (s: WebGLProgramParametersWithUniforms) => this.yielding(s), customProgramCacheKey: () => 'claim' })
      : this.clay(name);
    this.materials.set(name, made);
    return made;
  }

  /** One matte material for everything; only its colour and its translucency differ. */
  private clay(name: string): MeshStandardMaterial {
    const shell = name.endsWith('-shell');
    const base = name.replace('-shell', '') as Clay;
    const spine = base === 'spine';
    const m = new MeshStandardMaterial({ color: this.colour(base), roughness: 0.92, metalness: 0, side: FrontSide });
    if (shell) Object.assign(m, { transparent: true, opacity: base === 'body' ? 0.34 : 0.55, depthWrite: false });
    // Drawn before the shell although it is translucent, so it must blend without counting as transparent.
    if (spine) Object.assign(m, { blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor });
    // Surfaces that turn away darken softly, which draws the grooves between muscles. On the shell they also become denser, like frosted glass.
    m.onBeforeCompile = (s) => {
      const { centre, half, tint, amount, spine: row } = this.patch;
      Object.assign(s.uniforms, { patchCentre: centre, patchHalf: half, patchTint: tint, patchAmount: amount, spineRow: row });
      this.yielding(s);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; uniform vec3 patchCentre[3], patchHalf[3], patchTint[3]; uniform float patchAmount[3]; uniform vec4 spineRow;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float patched = 0.0;
          for ( int i = 0; i < 3; i ++ ) {
            vec3 q = abs( vWorld - patchCentre[ i ] ) / patchHalf[ i ];
            float k = patchAmount[ i ] * ( 1.0 - smoothstep( 0.45, 1.05, pow( q.x * q.x * q.x + q.y * q.y * q.y + q.z * q.z * q.z, 0.3333 ) ) );
            ${spine ? '' : 'diffuseColor.rgb = mix( diffuseColor.rgb, patchTint[ i ], k ); patched = max( patched, k );'}
          }`)
        .replace('#include <opaque_fragment>', `
          float turned = 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) );
          outgoingLight *= 1.0 - ${spine ? '0.15' : '0.3'} * pow( turned, 2.0 );
          ${shell ? 'diffuseColor.a = max( mix( diffuseColor.a, 0.82, pow( turned, 1.8 ) ), 0.6 * patched );' : ''}
          ${spine ? 'diffuseColor.a = 0.62 * smoothstep( spineRow.x, spineRow.y, vWorld.y ) * ( 1.0 - smoothstep( spineRow.z, spineRow.w, vWorld.y ) );' : ''}
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => (shell ? 'shell' : spine ? 'spine' : 'clay');
    return m;
  }

  private colour(base: Clay): Color {
    const { palette } = this;
    if (base === 'hover') return palette.body.clone().lerp(palette.pain, 0.42 * (this.glow.get('hover')?.level ?? 1));
    if (base === 'body' || base === 'spine') return palette[base].clone();
    const role = base.replace('-aside', '') as Role;
    return palette.body.clone().lerp(palette[role], (this.glow.get(role)?.level ?? 1) * (base === role ? 1 : 0.4));
  }

  /** Colours that were not there before rise slowly out of the grey. */
  private warm(roles: ReadonlySet<Role>): void {
    for (const role of [...this.glow.keys()]) if (role !== 'hover' && !roles.has(role)) this.glow.delete(role);
    for (const role of roles) if (!this.glow.has(role)) this.rise(role, GLOW.ms, this.spec.mode === 'explain' ? GLOW.wait[role] : 0);
  }

  private rise(what: Role | 'hover', ms: number, wait = 0): void {
    this.glow.set(what, { start: performance.now() + wait, level: this.reduceMotion.matches ? 1 : 0, ms });
    this.tint(what);
  }

  private tint(role: Role | 'hover'): void {
    const level = this.glow.get(role)?.level ?? 0;
    for (const i of role === 'hover' ? [0] : role === 'pain' ? [1, 2] : []) {
      this.patch.tint.value[i]!.copy(this.palette.pain);
      this.patch.amount.value[i] = this.patch.on[i] ? (i ? 0.8 : 0.42) * level : 0;
    }
    for (const base of role === 'hover' ? ([role] as const) : ([role, `${role}-aside`] as const)) for (const end of ['', '-shell'])
      (this.materials.get(base + end) as MeshStandardMaterial | undefined)?.color.copy(this.colour(base));
  }

  // ---------- camera ----------

  view(name: ViewName, side: Side = 'L'): void {
    this.go(() => this.frameBox(this.whole(), viewDirection(name, side), 1.02));
  }

  home(animate = true): void {
    this.go(() => this.frameBox(this.whole(), [0.22, 0.02, 1], 1.02), animate);
  }

  private whole(): Box3 { return this.motion.active ? this.motion.box() : this.body; }

  /** Shows the painful spot together with all its targets. */
  framePlan(pain: ViewName, targets: readonly ViewName[], side: Side, around = 0.06): void {
    this.go(() => {
      const box = this.boxOf(this.spec.highlights).union(this.areaBox(this.spec.area?.bones ?? [], this.spec.area?.side ?? 'C'));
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

  /** Shows the whole demonstration: the path of the hands on the skin, with room for the hands themselves. */
  frameDemo(look: V3, side: Side): void {
    this.go(() => {
      const way: V3 = side === 'R' ? [-look[0], look[1], look[2]] : look;
      if (this.motion.active) return this.frameBox(this.motion.box(), way, 1.03);
      const points = this.demo.points();
      if (!points.length) return null;
      const box = new Box3().setFromPoints(points).expandByScalar(0.115);
      return this.frameBox(box, way, 1.05);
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
    this.readInset();
    this.setHover(null, { x: 0, y: 0 });
    this.lastPose = () => { const p = pose(); if (p) this.apply(p); };
    const to = pose();
    if (!to) return;
    if (!animate || this.reduceMotion.matches) { this.tween = null; this.apply(to); return; }
    const offset = this.camera.position.clone().sub(this.controls.target);
    const from: Pose = { target: this.controls.target.clone(), dist: offset.length(), dir: new Spherical().setFromVector3(offset) };
    // Turn the short way round.
    from.dir.theta = to.dir.theta + ((((from.dir.theta - to.dir.theta) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    this.tween = { from, to, start: performance.now(), ms: TURN };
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
      if (hit) this.on.pick(hit.spot);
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

  private hit(at: P2): { part: Part | null; spot: Spot } | null {
    // Rays meet the resting body, not the posture on the picture.
    if (this.motion.active) return null;
    this.ray.setFromCamera(new Vector2((at.x / this.size.w) * 2 - 1, 1 - (at.y / this.size.h) * 2), this.camera);
    const { mode, depth } = this.spec;
    const first = (meshes: Mesh[]): Intersection | undefined => this.ray.intersectObjects(meshes, false)[0];
    const of = (test: (p: Part) => boolean) => [...this.parts.values()].filter(test).flatMap((p) => p.meshes);
    const found = (hit: Intersection, part: Part | null) => ({ part, spot: this.spot(hit.point, part) });
    if (mode === 'explain') {
      const coloured = first(of((p) => p.meshes.some((m) => m.visible && !Array.isArray(m.material)) && this.spec.highlights.some((h) => h.id === p.id)));
      if (coloured) return found(coloured, this.partOf.get(coloured.object)!);
    }
    const deeper = mode === 'explore' && depth > 1;
    const muscle = first(of((p) => (p.kind === 'muscle' ? !deeper || p.layer >= depth : deeper && p.meshes.some((m) => m.visible))));
    const filler = deeper ? undefined : first(this.context.filter((c) => c.id === 'mannequin').map((c) => c.mesh));
    // The filler hides what lies well behind it, but not what it only just covers.
    if (muscle && !(filler && filler.distance < muscle.distance - 0.03)) return found(muscle, this.partOf.get(muscle.object)!);
    return filler ? found(filler, null) : null;
  }

  private spot(point: Vector3, part: Part | null): Spot {
    let near: Part | null = null;
    let best = 0.05 ** 2;
    if (!part) for (const p of this.parts.values()) for (const s of p.samples) { const d = s.distanceToSquared(point); if (d < best) { best = d; near = p; } }
    let level: Part | null = null;
    if (Math.abs(point.x) < 0.1) for (const p of this.parts.values()) {
      if (p.kind !== 'bone' || !p.id.startsWith('vertebra-') || point.z > p.centre.z) continue;
      // The spinous processes slope down, so heights are compared at the centre of each vertebra.
      if (Math.abs(p.centre.y - point.y) < Math.min(0.03, level ? Math.abs(level.centre.y - point.y) : 1)) level = p;
    }
    const ref = (p: Part | null) => p && { kind: p.kind, id: p.id, side: p.side };
    return { part: ref(part), near: ref(near), level: (level as Part | null)?.id ?? null, point: v3(point) };
  }

  private setHover(hit: { part: Part | null; spot: Spot } | null, at: P2): void {
    const lit = this.on.hover(hit?.spot ?? null, at);
    this.canvas.style.cursor = lit ? 'pointer' : '';
    if (JSON.stringify(lit) === JSON.stringify(this.lit)) return;
    this.lit = lit;
    this.glow.delete('hover');
    this.placePatch(0, lit?.bones ?? [], lit?.side ?? 'C');
    if (lit) this.rise('hover', 260);
    this.paint();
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
      const e = k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
      const mix = (a: number, b: number) => a + (b - a) * e;
      this.apply({ target: from.target.clone().lerp(to.target, e), dist: mix(from.dist, to.dist), dir: new Spherical(1, mix(from.dir.phi, to.dir.phi), mix(from.dir.theta, to.dir.theta)) });
      if (k >= 1) this.tween = null;
    }
    for (const [role, g] of this.glow) if (g.level < 1) {
      const k = Math.min(1, Math.max(0, (now - g.start) / g.ms));
      g.level = k * k * (3 - 2 * k);
      this.tint(role);
      this.request();
    }
    const dt = Math.min(0.1, Math.max(0, now - this.last) / 1000);
    if (this.demo.update(dt)) this.request();
    if (this.motion.update(dt)) { this.layFloor(); this.request(); }
    if (this.controls.update()) this.request();
    if (this.pendingHover) { const at = this.pendingHover; this.pendingHover = null; this.camera.updateMatrixWorld(); this.setHover(this.hit(at), at); }
    this.renderer.render(this.scene, this.camera);
    if (this.shaded && this.parts.size) this.shading.over(this.scene, this.camera, this.floor ? [this.floor, this.demo.wall] : []);
    this.watchPace(now);
    this.on.frame();
  };

  /** Contact shading is a finish, not a need: a machine that cannot keep up during a camera move does without it. */
  private watchPace(now: number): void {
    const gap = now - this.last;
    this.last = now;
    if (!(this.tween || this.demo.playing) || !this.shaded) return;
    this.slow = gap > 45 && gap < 1000 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow >= 6) this.shaded = false;
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.size = { w, h };
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.shading.resize();
    this.camera.aspect = w / h;
    this.readInset();
    this.tween = null;
    this.lastPose?.();
    // Resizing clears the canvas; draw at once so it never flashes.
    if (this.parts.size) { cancelAnimationFrame(this.queued); this.queued = 0; this.draw(performance.now()); }
  }

  /** The controls over the picture differ between screens, so this is read again before anything is framed. */
  private readInset(): void {
    const { w, h } = this.size;
    const css = getComputedStyle(this.host);
    this.inset = { top: parseFloat(css.getPropertyValue('--inset-top')) || 0, bottom: parseFloat(css.getPropertyValue('--inset-bottom')) || 0 };
    this.camera.setViewOffset(w, h, 0, (this.inset.bottom - this.inset.top) / 2, w, h);
  }

  dispose(): void {
    this.abort.abort();
    cancelAnimationFrame(this.queued);
    this.watcher.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => { if ((o as Mesh).isMesh) (o as Mesh).geometry.dispose(); });
    for (const m of this.materials.values()) m.dispose();
    this.shading.dispose();
    this.demo.dispose();
    this.motion.dispose();
    this.renderer.dispose();
  }
}

/** Lets one mesh carry two materials over the same triangles: see `dress`. */
function layered({ geometry }: Mesh): void {
  if (geometry.groups.length) return;
  geometry.addGroup(0, Infinity, 0);
  geometry.addGroup(0, Infinity, 1);
}
