import { Box3, BufferAttribute, Vector3, Vector4, type Color, type Mesh } from 'three';
import type { Side } from '../domain/plan';

/** Slot 0 is "no area"; the rest is filled in the order in which areas turn up. */
const SLOTS = 32;
const CELL = 0.05;

interface Half { box: Box3; samples: Vector3[] }

/**
 * The big units of the body, such as the lower back or the hand. Every point of the skin belongs to one of them.
 * The number of its area travels with each vertex, so a whole area takes a colour at once and its edge is soft.
 */
export class Areas {
  /** One colour for each area and each side of the body: colour times amount, and the amount. */
  readonly tint = { value: Array.from({ length: SLOTS * 2 }, () => new Vector4()) };
  private readonly slots: string[] = [''];
  private readonly halves = new Map<string, Half>();

  /** Gives every vertex its area. Only the outer skin says how far an area reaches. */
  label(mesh: Mesh, of: (at: Vector3) => string | null, outer: boolean): void {
    const p = mesh.geometry.getAttribute('position'), at = new Vector3(), slot = new Uint8Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const id = of(at.fromBufferAttribute(p as BufferAttribute, i).applyMatrix4(mesh.matrixWorld));
      if (!id) continue;
      let n = this.slots.indexOf(id);
      if (n < 0) n = this.slots.push(id) - 1;
      slot[i] = n;
      if (!outer) continue;
      const half = this.half(id, at.x < 0 ? 'R' : 'L');
      half.box.expandByPoint(at);
      if (i % 7 === 0) half.samples.push(at.clone());
    }
    mesh.geometry.setAttribute('area', new BufferAttribute(soften(slot, mesh.geometry.getIndex()), 3));
  }

  private half(id: string, side: 'L' | 'R'): Half {
    const key = `${id}:${side}`;
    const known = this.halves.get(key) ?? { box: new Box3(), samples: [] };
    this.halves.set(key, known);
    return known;
  }

  reach(id: string, side: Side): Half[] { return (side === 'C' ? (['L', 'R'] as const) : [side]).map((s) => this.half(id, s)); }

  clear(): void { for (const v of this.tint.value) v.set(0, 0, 0, 0); }

  colour(id: string, side: Side, c: Color, amount: number): void {
    const n = this.slots.indexOf(id);
    if (n < 1) return;
    for (const s of side === 'C' ? [0, 1] : [side === 'R' ? 1 : 0]) this.tint.value[n + s * SLOTS]!.set(c.r * amount, c.g * amount, c.b * amount, amount);
  }
}

/**
 * Each vertex carries its own area, a neighbouring one, and how much its own counts (of 255). Along a border the shares are
 * averaged over a few rings of neighbours, so that two areas melt into each other instead of fraying along the triangles.
 */
function soften(slot: Uint8Array, index: BufferAttribute | null): Uint8Array {
  const n = slot.length, next = new Uint8Array(n);
  let share = new Float32Array(n).fill(1);
  if (index && slot.some((s) => s !== slot[0])) for (let round = 0; round < 6; round++) {
    const sum = share.slice(), count = new Uint8Array(n).fill(1);
    const give = (i: number, j: number) => {
      const own = slot[i]!, theirs = slot[j]!;
      if (theirs === own) { if (!next[i]) next[i] = next[j]!; } else next[i] = theirs;
      sum[i]! += theirs === own ? share[j]! : next[j] === own ? 1 - share[j]! : 0;
      count[i]!++;
    };
    for (let t = 0; t < index.count; t += 3) {
      const a = index.getX(t), b = index.getX(t + 1), c = index.getX(t + 2);
      give(a, b); give(b, c); give(c, a); give(b, a); give(c, b); give(a, c);
    }
    share = sum.map((v, i) => v / count[i]!);
  }
  const out = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) { out[i * 3] = slot[i]!; out[i * 3 + 1] = next[i]!; out[i * 3 + 2] = Math.round(share[i]! * 255); }
  return out;
}

/** For the vertex shader, once `vWorld` holds the place on the resting body. */
export const AREA_HEAD = `attribute vec3 area; uniform vec4 areaTint[${SLOTS * 2}]; varying vec4 vArea;`;
export const AREA_VERTEX = `int half0 = vWorld.x < 0.0 ? ${SLOTS} : 0; vArea = mix( areaTint[ int( area.y + 0.5 ) + half0 ], areaTint[ int( area.x + 0.5 ) + half0 ], area.z / 255.0 );`;

/** Finds the closest of many points without looking at all of them. */
export class Nearby<T> {
  private readonly cells = new Map<number, { at: Vector3; what: T }[]>();
  private static key(x: number, y: number, z: number): number { return (x + 200) * 1e6 + (y + 200) * 1e3 + z + 200; }

  add(at: Vector3, what: T): void {
    const k = Nearby.key(Math.floor(at.x / CELL), Math.floor(at.y / CELL), Math.floor(at.z / CELL));
    const list = this.cells.get(k);
    if (list) list.push({ at, what }); else this.cells.set(k, [{ at, what }]);
  }

  /** Looks close by first. Fingertips lie further from the last named part. */
  find(p: Vector3, reach = 3): T | null {
    const x = Math.floor(p.x / CELL), y = Math.floor(p.y / CELL), z = Math.floor(p.z / CELL);
    for (let r = 1; r <= reach; r++) {
      let best = (r * CELL) ** 2, found: T | null = null;
      for (let i = x - r; i <= x + r; i++) for (let j = y - r; j <= y + r; j++) for (let k = z - r; k <= z + r; k++)
        for (const c of this.cells.get(Nearby.key(i, j, k)) ?? []) { const d = c.at.distanceToSquared(p); if (d < best) { best = d; found = c.what; } }
      if (found) return found;
    }
    return null;
  }
}
