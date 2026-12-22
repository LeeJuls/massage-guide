import type { V3 } from './framing';

export interface PeelPart { key: string; layer: number; min: V3; max: V3 }

/**
 * Parts that hide something we want to show: nearer the skin, and in front of it as seen from `shown`'s own direction.
 * A buttock muscle does not hide a hip flexor that is looked at from the front. Shown parts are never peeled.
 */
export function coveringParts(all: readonly PeelPart[], shown: ReadonlyMap<string, V3>, pad = 0.005): Set<string> {
  const targets = all.filter((p) => shown.has(p.key));
  const covers = (p: PeelPart, t: PeelPart, dir: V3) => {
    const depth = [0, 1, 2].reduce((a, i) => (Math.abs(dir[i]!) > Math.abs(dir[a]!) ? i : a), 0);
    const sign = Math.sign(dir[depth]!) || 1;
    const beside = [0, 1, 2].filter((i) => i !== depth).every((i) => p.min[i]! - pad <= t.max[i]! && p.max[i]! + pad >= t.min[i]!);
    const reach = sign > 0 ? p.max[depth]! : -p.min[depth]!;
    const middle = (sign * (t.min[depth]! + t.max[depth]!)) / 2;
    return beside && reach > middle;
  };
  return new Set(all.filter((p) => !shown.has(p.key) && targets.some((t) => p.layer < t.layer && covers(p, t, shown.get(t.key)!))).map((p) => p.key));
}
