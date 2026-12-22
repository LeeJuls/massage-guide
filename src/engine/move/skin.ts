import { BufferAttribute, Quaternion, Vector4, type Mesh } from 'three';
import { BONES, shares, straight } from './rig.ts';
import type { Solved } from './posture.ts';

const N = BONES.length;
/** Shared by every material that draws the body: one dual quaternion for each bone. */
export const makeBones = () => ({ boneAt: { value: Array.from({ length: N * 2 }, (_, i) => new Vector4(0, 0, 0, i % 2 ? 0 : 1)) }, moving: { value: 0 } });
export type Bones = ReturnType<typeof makeBones>;

/** Dual quaternions keep limbs round where a joint folds, unlike the usual mix of matrices. */
export const SKIN_HEAD = `
  attribute vec4 boneIndex, boneWeight; attribute float boneStraight; uniform vec4 boneAt[${N * 2}]; uniform float moving;
  vec4 boneTurn = vec4( 0.0, 0.0, 0.0, 1.0 ), boneMove = vec4( 0.0 );
  void gatherBones() {
    if ( moving < 0.5 ) return;
    vec4 first = boneAt[ int( boneIndex.x + 0.5 ) * 2 ], r = vec4( 0.0 ), d = vec4( 0.0 );
    for ( int i = 0; i < 4; i ++ ) {
      int b = int( boneIndex[ i ] + 0.5 ) * 2;
      float w = boneWeight[ i ] * ( dot( boneAt[ b ], first ) < 0.0 ? -1.0 : 1.0 );
      r += w * boneAt[ b ]; d += w * boneAt[ b + 1 ];
    }
    float l = length( r );
    // Furniture has no share in any bone and stays where it is.
    if ( l < 0.01 ) return;
    l = 1.0 / l;
    boneTurn = r * l; boneMove = d * l;
  }
  vec3 turnedByBones( vec3 v ) { return v + 2.0 * cross( boneTurn.xyz, cross( boneTurn.xyz, v ) + boneTurn.w * v ); }
  vec3 movedBy( vec4 r, vec4 d, vec3 v ) { return v + 2.0 * cross( r.xyz, cross( r.xyz, v ) + r.w * v ) + 2.0 * ( r.w * d.xyz - d.w * r.xyz + cross( r.xyz, d.xyz ) ); }
  vec3 movedByBones( vec3 v ) {
    vec3 swung = movedBy( boneTurn, boneMove, v );
    if ( moving < 0.5 || boneStraight < 0.01 || boneWeight.x < 0.001 ) return swung;
    vec3 mixed = vec3( 0.0 );
    for ( int i = 0; i < 4; i ++ ) { int b = int( boneIndex[ i ] + 0.5 ) * 2; mixed += boneWeight[ i ] * movedBy( boneAt[ b ], boneAt[ b + 1 ], v ); }
    return mix( swung, mixed, boneStraight );
  }`;

/** Gives a mesh of the resting body its shares in the bones. Its geometry is packed, so places are read through its matrix. */
export function rig(mesh: Mesh): void {
  const { geometry } = mesh;
  // Its bounds are those of the resting body.
  mesh.frustumCulled = false;
  if (geometry.hasAttribute('boneIndex')) return;
  const p = geometry.getAttribute('position'), n = p.count, e = mesh.matrixWorld.elements;
  const index = new Uint8Array(n * 4), weight = new Uint8Array(n * 4), flat = new Uint8Array(n), w = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), o = i * 4;
    const k = [0, 0, 0, 0];
    const X = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!, Y = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!, Z = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
    shares(X, Y, Z, k, w, 0);
    flat[i] = Math.round(straight(X, Y) * 255);
    for (let j = 0; j < 4; j++) { index[o + j] = k[j]!; weight[o + j] = Math.round(w[j]! * 255); }
  }
  geometry.setAttribute('boneIndex', new BufferAttribute(index, 4));
  geometry.setAttribute('boneWeight', new BufferAttribute(weight, 4, true));
  geometry.setAttribute('boneStraight', new BufferAttribute(flat, 1, true));
}

export function load(bones: Bones, s: Solved): void {
  const q = new Quaternion();
  BONES.forEach((b, i) => {
    q.copy(s.turn[i]!);
    // The move that is left once the bone has turned around the origin.
    const [x, y, z] = b.at, at = s.at[i]!;
    const v = at.clone().set(x, y, z).applyQuaternion(q).negate().add(at);
    bones.boneAt.value[i * 2]!.set(q.x, q.y, q.z, q.w);
    bones.boneAt.value[i * 2 + 1]!.set(0.5 * (v.x * q.w + v.y * q.z - v.z * q.y), 0.5 * (v.y * q.w + v.z * q.x - v.x * q.z), 0.5 * (v.z * q.w + v.x * q.y - v.y * q.x), -0.5 * (v.x * q.x + v.y * q.y + v.z * q.z));
  });
}
