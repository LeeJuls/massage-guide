import { Bone, Matrix4, Quaternion, Vector3, type Object3D, type SkinnedMesh } from 'three';
import type { V3 } from '../framing';
import type { Pose } from './poses';
import { FINGERS, JOINTS, type JointName } from './skeleton';

const RAD = Math.PI / 180;
const AXES = new Map(JOINTS.map((j) => [j.name, new Vector3(...j.bend).normalize()]));
const REST = new Map(JOINTS.map((j) => [j.name, new Vector3(...j.at)]));
const Y = new Vector3(0, 1, 0);
/** How far each finger leans away from the middle one when the hand is relaxed. The mesh is built slightly fanned already. */
const FAN = { index: 5, middle: 0, ring: -4, little: -9 } as const;

const blend = (a: number, b: number, k: number) => a + (b - a) * k;

/** The rigged arm of `hand.glb`: sets its joints and says where its touching point then lies. */
export class Arm {
  readonly mesh: SkinnedMesh;
  private readonly bones = new Map<JointName, Object3D>();

  constructor(readonly root: Object3D) {
    let mesh: SkinnedMesh | null = null;
    root.traverse((o) => {
      if ((o as SkinnedMesh).isSkinnedMesh) mesh = o as SkinnedMesh;
      const name = /^joint__(\w+)$/.exec(o.name)?.[1];
      if (name) this.bones.set(name as JointName, o as Bone);
    });
    if (!mesh || this.bones.size !== JOINTS.length) throw new Error('hand.glb does not match its skeleton');
    this.mesh = mesh;
    // The arm moves far from where it was built, and is only in the scene while it is shown.
    this.mesh.frustumCulled = false;
  }

  /** Sets the joints between two poses. */
  pose(a: Pose, b: Pose, k: number): void {
    const turn = (name: JointName, bend: number, aside = 0) => {
      const q = new Quaternion().setFromAxisAngle(AXES.get(name)!, bend * RAD);
      if (aside) q.premultiply(new Quaternion().setFromAxisAngle(Y, aside * RAD));
      this.bones.get(name)!.quaternion.copy(q);
    };
    const fan = blend(a.fan, b.fan, k) - 0.5;
    for (const f of FINGERS) for (const n of [1, 2, 3] as const) turn(`${f}${n}`, blend(a.fingers[f][n - 1]!, b.fingers[f][n - 1]!, k), n === 1 ? FAN[f] * fan : 0);
    const thumb = (i: 0 | 1 | 2 | 3) => blend(a.thumb[i], b.thumb[i], k);
    // The base of the thumb moves in two directions: down in front of the palm, and across it.
    this.bones.get('thumb1')!.quaternion.setFromAxisAngle(new Vector3(1, 0, -0.25).normalize(), thumb(0) * RAD).premultiply(new Quaternion().setFromAxisAngle(Y, -thumb(1) * RAD));
    turn('thumb2', thumb(2));
    turn('thumb3', thumb(3));
    turn('forearm', blend(a.wrist, b.wrist, k));
    turn('upper', blend(a.elbow, b.elbow, k));
  }

  /** Where the touching point and its direction lie in the space of the arm, for the joints as they are now. */
  touch({ bone, at, down }: Pose['touch']): { at: Vector3; down: Vector3 } {
    const m = new Matrix4();
    for (let o: Object3D | null = this.bones.get(bone)!; o && o !== this.root; o = o.parent) { o.updateMatrix(); m.premultiply(o.matrix); }
    return { at: new Vector3(...at).sub(REST.get(bone)!).applyMatrix4(m), down: new Vector3(...(down as V3)).normalize().transformDirection(m) };
  }
}
