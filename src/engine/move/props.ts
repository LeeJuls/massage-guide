import { BoxGeometry, BufferAttribute, CylinderGeometry, Group, Mesh, SphereGeometry, type BufferGeometry, type Material } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Prop } from '../../domain/schema';

export const SEAT = 0.44;
export interface Looks { hard: Material; soft: Material }

/** Props share the scene with the body but follow none of its bones. Without this a missing attribute would read as a share. */
function still<G extends BufferGeometry>(g: G): G {
  const n = g.getAttribute('position').count;
  g.setAttribute('boneIndex', new BufferAttribute(new Uint8Array(n * 4), 4));
  g.setAttribute('boneWeight', new BufferAttribute(new Uint8Array(n * 4), 4, true));
  g.setAttribute('boneStraight', new BufferAttribute(new Uint8Array(n), 1, true));
  return g;
}

function box(w: number, h: number, d: number, look: Material, x = 0, y = 0, z = 0, round = 0.008): Mesh {
  const m = new Mesh(still(new RoundedBoxGeometry(w, h, d, 3, Math.min(round, w / 2.01, h / 2.01, d / 2.01))), look);
  m.position.set(x, y + h / 2, z);
  return m;
}

/** Plain matte shapes: they say where to sit or lean, and stay in the background. */
export function makeProp({ kind, at = [0, 0, 0], size = [0.4, 0.1, 0.4], turn = 0 }: Prop, looks: Looks): Group {
  const g = new Group();
  const [w, h, d] = size;
  if (kind === 'chair') {
    const [wide, deep, leg] = [0.42, 0.4, 0.03];
    g.add(box(wide, 0.035, deep, looks.hard, 0, SEAT - 0.035, 0, 0.014));
    for (const x of [-1, 1]) {
      g.add(box(leg, SEAT - 0.03, leg, looks.hard, x * (wide / 2 - 0.03), 0, deep / 2 - 0.03));
      g.add(box(leg, h, leg, looks.hard, x * (wide / 2 - 0.03), 0, -deep / 2 + 0.005));
    }
    g.add(box(wide - 0.03, 0.2, 0.025, looks.hard, 0, h - 0.2, -deep / 2 + 0.005, 0.012));
  } else if (kind === 'block') g.add(box(w, h, d, looks.hard));
  else if (kind === 'soft') {
    // Between a box and an egg, like something filled.
    const ball = new SphereGeometry(1, 40, 28), p = ball.getAttribute('position');
    const full = (v: number) => Math.sign(v) * Math.abs(v) ** 0.45;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, (full(p.getX(i)) * w) / 2, (Math.sign(p.getY(i)) * Math.abs(p.getY(i)) ** 0.8 * h) / 2, (full(p.getZ(i)) * d) / 2);
    ball.computeVertexNormals();
    const m = new Mesh(still(ball), looks.soft);
    m.position.y = h / 2;
    g.add(m);
  } else if (kind === 'roll') {
    const m = new Mesh(still(new CylinderGeometry(h / 2, h / 2, w, 40).rotateZ(Math.PI / 2)), looks.soft);
    m.position.y = h / 2;
    g.add(m);
  }
  g.position.set(...at);
  g.rotation.y = (turn * Math.PI) / 180;
  return g;
}

/** A piece of towel between two points: its length is set for every frame. */
export const makeBand = (looks: Looks): Mesh => new Mesh(still(new BoxGeometry(0.05, 0.006, 1)), looks.soft);
