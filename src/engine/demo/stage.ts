import {
  BufferAttribute, Color, Group, Matrix4, MeshStandardMaterial, Quaternion, Vector2, Vector3, Vector4,
  type Mesh, type Object3D,
} from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Side } from '../../domain/plan';
import type { Clip, Demo } from '../../domain/schema';
import type { Palette } from '../palette';
import { Arm } from './arm';
import { moment, showFor, type Moment } from './motion';
import { isHand, POSES } from './poses';
import { makeTool, makeWall, materialsOf, RADIUS, type Tool } from './tools';

/** Finds the skin from outside: the first surface that a ray meets, and which way it faces. */
export type Skin = (from: Vector3, dir: Vector3, far: number) => { point: Vector3; normal: Vector3 } | null;

/** The path of one touch, laid onto the skin. */
interface Track { points: Vector3[]; normals: Vector3[]; length: number }
interface Actor { clip: Clip; track: Track; mirrored: boolean; body: Object3D; arm: Arm | null; tool: Tool | null }

/** What the overlay draws to say which way the touch moves. */
export interface Guide { kind: 'line' | 'both-ways' | 'circle'; points: Vector3[] }

const SAMPLES = 14;
/** The points of a path are given roughly; the skin is looked for this far outside them, and as far again and half inside. */
const REACH = 0.05;
/** Depth and width of the dent, in metres. */
const DENT: Record<Clip['actor'], readonly [number, number]> = {
  fingers: [0.005, 0.016], thumb: [0.006, 0.015], palm: [0.005, 0.045], grip: [0.006, 0.034], fist: [0.005, 0.024],
  forearm: [0.009, 0.05], ball: [0.008, 0.03], roller: [0.007, 0.06], towel: [0.003, 0.04],
};
/** The part of the arm that is shown, measured from the wrist towards the shoulder: fully down to the first number, gone at the second. */
const SLEEVE = { hand: [-0.1, -0.2], forearm: [-0.35, -0.45] } as const;
const ENTER = 0.45;
const mirror = (v: readonly [number, number, number], on: boolean) => new Vector3(on ? -v[0] : v[0], v[1], v[2]);

/** Shows one method on the body: hands or tools that move along the skin, and the dents they make. */
export class DemoStage {
  readonly group = new Group();
  /** Read by the shader of the body: where it is touched, and by how much the skin gives way. `by.w` is the width of the dent. */
  readonly dents = { at: { value: [new Vector3(), new Vector3()] }, by: { value: [new Vector4(0, 0, 0, 1), new Vector4(0, 0, 0, 1)] } };
  readonly wall = makeWall();
  playing = false;
  private readonly arms: { right: Arm; left: Arm }[] = [];
  private readonly tools = new Map<Tool, Mesh>();
  private readonly cover = { sleeve: { value: new Vector2() }, alpha: { value: 1 } };
  private readonly handLook = new MeshStandardMaterial({ roughness: 0.92, metalness: 0, transparent: true });
  private demo: Demo | null = null;
  private mirrored = false;
  private index = 0;
  private held = false;
  private time = 0;
  private entered = 1;
  private actors: Actor[] = [];
  private mark: Guide | null = null;

  constructor(private readonly skin: Skin, private readonly onClip: (index: number) => void) {
    this.group.visible = false;
    this.group.add(this.wall);
    this.handLook.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.cover);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float along; varying float vAlong;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = along;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAlong; uniform vec2 sleeve; uniform float alpha;')
        .replace('#include <opaque_fragment>', `
          outgoingLight *= 1.0 - 0.3 * pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 2.0 );
          diffuseColor.a = alpha * smoothstep( sleeve.y, sleeve.x, vAlong );
          #include <opaque_fragment>`);
    };
  }

  /** `root` is the scene of hand.glb. */
  setArm(root: Object3D): void {
    for (let i = 0; i < 2; i++) {
      const pair = [clone(root), clone(root)].map((o, left) => {
        const holder = new Group();
        const arm = new Arm(o);
        arm.mesh.material = this.handLook;
        arm.mesh.renderOrder = 2;
        if (left) o.scale.x = -1;
        holder.add(o);
        holder.visible = false;
        this.group.add(holder);
        return arm;
      });
      this.arms.push({ right: pair[0]!, left: pair[1]! });
    }
    // The distance from the wrist cannot be read from the packed positions, so it is unpacked once.
    const { geometry, skeleton } = this.arms[0]!.right.mesh;
    const unpack = skeleton.boneInverses[skeleton.bones.findIndex((b) => b.name === 'joint__hand')]!;
    const p = geometry.getAttribute('position'), v = new Vector3(), along = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) along[i] = v.fromBufferAttribute(p, i).applyMatrix4(unpack).z;
    geometry.setAttribute('along', new BufferAttribute(along, 1));
    if (this.demo) this.start();
  }

  get hasArm(): boolean { return this.arms.length > 0; }

  paint(palette: Palette): void {
    this.handLook.color.copy(palette.hand);
    this.wall.material.color.copy(palette.ground);
    for (const t of this.tools.values()) for (const m of materialsOf(t)) (m as MeshStandardMaterial).color.copy(palette.tool);
    this.tone = palette.tool;
  }
  private tone = new Color();

  /** Both sides are shown on the left, as everywhere else. */
  set(demo: Demo | null, side: Side): void {
    this.demo = demo;
    this.mirrored = side === 'R';
    this.index = 0;
    this.held = false;
    this.start();
  }

  /** Chooses a movement. A held one repeats; otherwise the next one follows by itself. */
  show(index: number, held: boolean): void {
    this.held = held;
    if (index === this.index || !this.demo?.clips[index]) return;
    this.index = index;
    this.start();
  }

  /** The skin path of every movement, for framing. */
  points(): Vector3[] { return this.demo?.clips.flatMap((c) => this.lay(c, this.mirrored).points) ?? []; }

  get guide(): Guide | null { return this.mark; }

  private start(): void {
    for (const { right, left } of this.arms) right.root.parent!.visible = left.root.parent!.visible = false;
    for (const t of this.tools.values()) t.visible = false;
    this.actors = [];
    this.mark = null;
    this.time = 0;
    this.entered = 0;
    const clip = this.demo?.clips[this.index];
    this.group.visible = clip !== undefined;
    this.wall.visible = false;
    if (clip) for (const [i, mirrored] of (clip.both ? [false, true] : [this.mirrored]).entries()) {
      const track = this.lay(clip, mirrored);
      const { actor } = clip;
      const at = { clip, track, mirrored };
      if (isHand(actor)) {
        const arms = this.arms[i];
        if (!arms) continue;
        // The body's left side is worked by the right hand, unless the clip asks for the hand on the same side.
        const right = (clip.hand === 'other') !== mirrored;
        const arm = right ? arms.right : arms.left;
        this.actors.push({ ...at, body: arm.root.parent!, arm, tool: null });
        const [full, gone] = SLEEVE[actor === 'forearm' ? 'forearm' : 'hand'];
        this.cover.sleeve.value.set(full, gone);
        this.cut(arm, gone);
      } else this.actors.push({ ...at, body: this.tool(actor), arm: null, tool: actor });
      if (!i) this.mark = this.guideOf(clip, track);
    }
    for (const a of this.actors) a.body.visible = true;
    this.place();
  }

  /** Leaves out the triangles beyond the sleeve: they are sorted from the fingertips on. */
  private cut(arm: Arm, gone: number): void {
    const { geometry } = arm.mesh;
    const index = geometry.getIndex()!, along = geometry.getAttribute('along');
    let lo = 0, hi = index.count / 3;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (Math.max(...[0, 1, 2].map((c) => along.getX(index.getX(mid * 3 + c)))) > gone) lo = mid + 1; else hi = mid; }
    geometry.setDrawRange(0, lo * 3);
  }

  private tool(kind: Tool): Mesh {
    const known = this.tools.get(kind);
    if (known) return known;
    const made = makeTool(kind);
    for (const m of materialsOf(made)) (m as MeshStandardMaterial).color.copy(this.tone);
    this.tools.set(kind, made);
    this.group.add(made);
    return made;
  }

  private lay(clip: Clip, mirrored: boolean): Track {
    const [a, b] = clip.path.map((p) => mirror(p, mirrored)) as [Vector3, Vector3];
    const out = mirror(clip.out, mirrored).normalize();
    const found = Array.from({ length: SAMPLES }, (_, i) => {
      const p = a.clone().lerp(b, i / (SAMPLES - 1));
      return this.skin(p.clone().addScaledVector(out, REACH), out.clone().negate(), REACH * 2.5) ?? { point: p, normal: out.clone() };
    });
    const near = (i: number, pick: (f: { point: Vector3; normal: Vector3 }) => Vector3, reach: number) => {
      const sum = new Vector3();
      let n = 0;
      for (let k = Math.max(0, i - reach); k <= Math.min(SAMPLES - 1, i + reach); k++) { sum.add(pick(found[k]!)); n++; }
      return sum.divideScalar(n);
    };
    // Small bumps would shake the hand, so heights and slopes are evened out.
    const points = found.map((f, i) => f.point.clone().addScaledVector(out, near(i, (x) => x.point, 1).sub(f.point).dot(out)));
    const normals = found.map((_, i) => near(i, (x) => x.normal, 3).add(out.clone().multiplyScalar(0.7)).normalize());
    return { points, normals, length: points[0]!.distanceTo(points.at(-1)!) };
  }

  private at({ track: { points, normals, length }, clip, mirrored }: Actor, along: number) {
    const x = Math.min(1, Math.max(0, along)) * (SAMPLES - 1), i = Math.min(SAMPLES - 2, Math.floor(x));
    const normal = normals[i]!.clone().lerp(normals[i + 1]!, x - i).normalize();
    // Where the touch stays in one place, any direction on the skin will do.
    const way = length > 0.004 ? points.at(-1)!.clone().sub(points[0]!) : mirror(clip.toward ?? [0, 1, 0], mirrored);
    const tangent = way.addScaledVector(normal, -way.dot(normal));
    if (tangent.lengthSq() < 1e-8) tangent.set(1, 0, 0);
    tangent.normalize();
    return { point: points[i]!.clone().lerp(points[i + 1]!, x - i), normal, tangent, across: normal.clone().cross(tangent) };
  }

  private guideOf(clip: Clip, track: Track): Guide | null {
    const off = (p: Vector3, n: Vector3) => p.clone().addScaledVector(n, 0.006);
    if (clip.move === 'circle') {
      const f = this.at({ track, clip, mirrored: this.mirrored } as Actor, 0.5), r = clip.actor === 'ball' ? 0.05 : 0.03;
      return { kind: 'circle', points: Array.from({ length: 26 }, (_, i) => { const a = 0.4 + (i / 25) * 5.2; return off(f.point, f.normal).addScaledVector(f.tangent, r * Math.cos(a)).addScaledVector(f.across, r * Math.sin(a)); }) };
    }
    if (track.length < 0.03 || !['stroke', 'glide', 'roll'].includes(clip.move)) return null;
    return { kind: clip.move === 'roll' ? 'both-ways' : 'line', points: track.points.map((p, i) => off(p, track.normals[i]!)) };
  }

  /** Moves on by `dt` seconds. Returns true while there is something new to draw. */
  update(dt: number): boolean {
    if (!this.group.visible) return false;
    const entering = this.entered < 1;
    if (!this.playing && !entering) return false;
    this.entered = this.playing ? Math.min(1, this.entered + dt / ENTER) : 1;
    if (this.playing && !entering) this.time += dt;
    const { clips } = this.demo!;
    if (!this.held && clips.length > 1 && this.time >= showFor(clips[this.index]!.move)) {
      this.index = (this.index + 1) % clips.length;
      this.start();
      this.onClip(this.index);
      return true;
    }
    this.place();
    return this.playing;
  }

  private place(): void {
    for (const by of this.dents.by.value) by.set(0, 0, 0, 1);
    const come = 1 - (1 - this.entered) ** 3;
    this.cover.alpha.value = come;
    this.actors.forEach((a, i) => {
      const { clip } = a;
      const now = moment(clip.move, this.time);
      const { point, normal, tangent, across } = this.at(a, now.along);
      point.addScaledVector(tangent, now.shift[0]).addScaledVector(across, now.shift[1]);
      const [depth, width] = DENT[clip.actor];
      const sink = depth * now.press * come;
      if (now.lift < 0.01) { this.dents.at.value[i]!.copy(point); this.dents.by.value[i]!.set(-normal.x * sink, -normal.y * sink, -normal.z * sink, width); }
      const touch = point.clone().addScaledVector(normal, now.lift - sink + 0.05 * (1 - come));
      if (a.arm) this.placeArm(a, a.arm, now, touch, normal);
      else this.placeTool(a, touch, point, normal, tangent, across, now.along);
    });
  }

  private placeArm({ clip, body, mirrored }: Actor, arm: Arm, now: Moment, touch: Vector3, normal: Vector3): void {
    const pose = POSES[clip.actor as keyof typeof POSES];
    arm.pose(pose.open, pose.closed, now.close);
    const { at, down } = arm.touch(pose.open.touch);
    if (arm.root.scale.x < 0) { at.x = -at.x; down.x = -down.x; }
    // Turn the arm so that its touching side meets the skin and the fingers point where the clip says.
    const basis = (d: Vector3, forward: Vector3) => {
      const f = forward.clone().addScaledVector(d, -forward.dot(d)).normalize();
      return new Matrix4().makeBasis(d.clone().cross(f), d, f);
    };
    const wanted = basis(normal.clone().negate(), mirror(clip.toward!, mirrored));
    body.quaternion.copy(new Quaternion().setFromRotationMatrix(wanted.multiply(basis(down, new Vector3(0, 0, 1)).transpose())));
    body.position.copy(touch).sub(at.applyQuaternion(body.quaternion));
  }

  private placeTool({ clip, body, tool, track }: Actor, touch: Vector3, point: Vector3, normal: Vector3, tangent: Vector3, across: Vector3, along: number): void {
    const r = RADIUS[tool!];
    body.position.copy(touch).addScaledVector(normal, r);
    const axis = tool === 'ball' ? across : clip.path[0][0] === 0 ? new Vector3(1, 0, 0) : across;
    const upright = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(axis, normal, axis.clone().cross(normal)));
    const rolled = clip.move === 'circle' ? point.clone().sub(track.points[0]!) : null;
    const turn = rolled ? new Quaternion().setFromAxisAngle(tangent, rolled.dot(across) / r).multiply(new Quaternion().setFromAxisAngle(across, -rolled.dot(tangent) / r)) : new Quaternion().setFromAxisAngle(axis, (along * track.length) / r);
    body.quaternion.copy(turn.multiply(upright));
    // The wall stands still while the body rolls the tool along it.
    const mid = Math.floor(SAMPLES / 2), n = track.normals[mid]!;
    this.wall.visible = tool !== 'towel';
    this.wall.position.copy(track.points[mid]!).addScaledVector(n, 2 * r);
    this.wall.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), n);
  }

  dispose(): void {
    this.handLook.dispose();
    for (const m of [this.wall, ...this.tools.values()]) for (const x of materialsOf(m)) { (x as MeshStandardMaterial).map?.dispose(); x.dispose(); }
  }
}
