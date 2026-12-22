import { Box3, Group, MeshStandardMaterial, Vector3, type Mesh, type Vector4 } from 'three';
import type { Side } from '../../domain/plan';
import type { Motion } from '../../domain/schema';
import type { Palette } from '../palette';
import { between, mirrored, pointOn, solve, type Solved } from './posture';
import { makeBand, makeProp, type Looks } from './props';
import { INDEX } from './rig';
import { load, type Bones } from './skin';
import { howFar, roundOf, shownFor, type Timed } from './timing';

type Posture = Motion['base'];
/** Seconds from one movement to the next. */
const CHANGE = 0.9;
/** Where the belly rises with the breath, on the resting body. */
const BELLY = { at: new Vector3(0, 1.03, 0.1), rise: 0.03, width: 0.12 } as const;

/** Counts as transparent only to be drawn after the body: what stands behind a translucent body must not show through it. */
const matte = () => new MeshStandardMaterial({ roughness: 0.96, metalness: 0, transparent: true });

/** Lets the body itself perform a method, together with the things it needs for it. */
export class MotionStage {
  readonly group = new Group();
  playing = false;
  private readonly looks: Looks = { hard: matte(), soft: matte() };
  private motion: Motion | null = null;
  private mirrored = false;
  private index = 0;
  private held = false;
  private time = 0;
  private changed = 1;
  /** The posture from which the change to the next movement starts. */
  private before: Solved | null = null;
  private now: Solved | null = null;
  private bands: Mesh[] = [];

  constructor(private readonly bones: Bones, private readonly dents: { at: { value: Vector3[] }; by: { value: Vector4[] } }, private readonly onClip: (index: number) => void) {
    this.group.visible = false;
  }

  get active(): boolean { return this.motion !== null; }

  paint(palette: Palette): void {
    (this.looks.hard as MeshStandardMaterial).color.copy(palette.body).lerp(palette.tool, 0.35);
    (this.looks.soft as MeshStandardMaterial).color.copy(palette.tool);
  }

  set(motion: Motion | null, side: Side): void {
    if (this.motion !== motion) this.furnish(motion);
    this.motion = motion;
    this.mirrored = side === 'R';
    this.group.scale.x = this.mirrored ? -1 : 1;
    this.index = 0;
    this.held = false;
    this.before = this.now = null;
    this.bones.moving.value = motion ? 1 : 0;
    this.group.visible = motion !== null;
    if (motion) this.start();
    else this.dents.by.value[0]!.set(0, 0, 0, 1);
  }

  show(index: number, held: boolean): void {
    this.held = held;
    if (index === this.index || !this.motion?.clips[index]) return;
    this.index = index;
    this.start();
  }

  /** Everything that has to be in the picture, over all movements. */
  box(): Box3 {
    const { motion } = this, out = new Box3();
    if (!motion) return out;
    const all = motion.clips.flatMap((c) => this.stops(c).map((p) => solve(p, p, 1)));
    const wanted = motion.near?.map((n) => INDEX.get(n)!);
    for (const s of all) (wanted ?? s.at.map((_, i) => i)).forEach((i) => out.expandByPoint(s.at[i]!));
    if (!wanted) for (const s of all) out.expandByPoint(pointOn(s, 'head', [0, 1.708, -0.02])).expandByPoint(pointOn(s, 'toesL', [0.1, 0, 0.145])).expandByPoint(pointOn(s, 'toesR', [-0.1, 0, 0.145]));
    out.expandByScalar(wanted ? 0.1 : 0.06);
    if (this.mirrored) { const { min, max } = out; [min.x, max.x] = [-max.x, -min.x]; }
    return out;
  }

  private stops(clip: Motion['clips'][number]): Posture[] {
    const start = { ...this.motion!.base, ...clip.from };
    return [start, ...clip.path.map((p) => ({ ...start, ...p }))];
  }

  private furnish(motion: Motion | null): void {
    this.group.traverse((o) => (o as Mesh).geometry?.dispose());
    this.group.clear();
    this.bands = [];
    for (const p of motion?.props ?? []) {
      if (p.kind === 'strap') this.bands = [0, 1, 2].map(() => makeBand(this.looks));
      else this.group.add(makeProp(p, this.looks));
    }
    if (this.bands.length) this.group.add(...this.bands);
    this.group.traverse((o) => { o.renderOrder = 2; });
  }

  private get clip(): Motion['clips'][number] { return this.motion!.clips[this.index]!; }

  private start(): void {
    this.before = this.now;
    this.changed = this.before ? 0 : 1;
    // A picture that stands still shows the goal, not the start.
    this.time = this.playing ? 0 : (this.clip.pace ?? 2.2);
    this.place();
  }

  update(dt: number): boolean {
    if (!this.motion) return false;
    const changing = this.changed < 1;
    if (!this.playing && !changing) return false;
    this.changed = Math.min(1, this.changed + dt / CHANGE);
    if (this.playing && !changing) this.time += dt;
    const { clips } = this.motion;
    if (!this.held && clips.length > 1 && this.playing && this.time >= shownFor(this.clip)) {
      this.index = (this.index + 1) % clips.length;
      this.start();
      this.onClip(this.index);
      return true;
    }
    this.place();
    return this.playing || this.changed < 1;
  }

  private place(): void {
    const stops = this.stops(this.clip), clip: Timed = this.clip;
    const { from, to, k } = howFar(clip, this.time % roundOf(clip));
    const a = stops[from]!, b = stops[to]!;
    let body = solve(a, b, k);
    if (this.before && this.changed < 1) { const c = this.changed; body = between(this.before, body, c * c * (3 - 2 * c)); }
    this.now = body;
    load(this.bones, this.mirrored ? mirrored(body) : body);
    const breath = (a.breath ?? 0) + ((b.breath ?? 0) - (a.breath ?? 0)) * k;
    this.dents.at.value[0]!.copy(BELLY.at);
    this.dents.by.value[0]!.set(0, 0, BELLY.rise * breath, BELLY.width);
    if (this.bands.length) this.tie(body);
  }

  /** The towel runs from one hand around the sole to the other hand. */
  private tie(s: Solved): void {
    const sole = [0.045, 0.125].map((x) => pointOn(s, 'footL', [x, -0.006, 0.05])), hands = [pointOn(s, 'handR', [-0.264, 0.818, 0.058]), pointOn(s, 'handL', [0.264, 0.818, 0.058])];
    const up = pointOn(s, 'footL', [0.085, 1, 0.05]).sub(pointOn(s, 'footL', [0.085, 0, 0.05]));
    ([[hands[0]!, sole[0]!], [sole[0]!, sole[1]!], [sole[1]!, hands[1]!]] as const).forEach(([p, q], i) => {
      const band = this.bands[i]!;
      band.position.copy(p).add(q).multiplyScalar(0.5);
      band.up.copy(i === 1 ? up : new Vector3(1, 0, 0));
      // The group may be mirrored, so the place is turned here and not by its world matrix.
      band.quaternion.setFromRotationMatrix(band.matrix.lookAt(q, p, band.up));
      band.scale.z = p.distanceTo(q) + 0.012;
    });
  }

  /** The middle of the body on the floor and how long and wide it lies there, for its shadow. */
  shadow(): { x: number; z: number; w: number; d: number } {
    const b = new Box3().setFromPoints(this.now!.at), c = b.getCenter(new Vector3()), s = b.getSize(new Vector3());
    return { x: this.mirrored ? -c.x : c.x, z: c.z, w: s.x + 0.5, d: s.z + 0.45 };
  }

  dispose(): void {
    this.furnish(null);
    this.looks.hard.dispose();
    this.looks.soft.dispose();
  }
}
