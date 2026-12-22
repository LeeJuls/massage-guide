import { CanvasTexture, CylinderGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SphereGeometry, SRGBColorSpace, type Material } from 'three';

export type Tool = 'ball' | 'roller' | 'towel';
/** Metres. A tennis ball, a foam roller and a small rolled towel. */
export const RADIUS: Record<Tool, number> = { ball: 0.032, roller: 0.062, towel: 0.036 };
const LENGTH = { roller: 0.3, towel: 0.24 } as const;

function picture(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  return t;
}

/** Its long axis, and the axis around which it rolls, is X. A mark on the surface shows that it turns. */
export function makeTool(kind: Tool): Mesh<SphereGeometry | CylinderGeometry, MeshStandardMaterial | MeshStandardMaterial[]> {
  const matte = (map: CanvasTexture | null = null) => new MeshStandardMaterial({ roughness: 0.92, metalness: 0, map });
  if (kind === 'ball') {
    const seam = picture(512, 256, (g) => {
      g.fillStyle = '#fff'; g.fillRect(0, 0, 512, 256);
      g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 7; g.beginPath();
      for (let x = -8; x <= 520; x += 4) g.lineTo(x, 128 + 62 * Math.sin((x / 512) * Math.PI * 4));
      g.stroke();
    });
    return new Mesh(new SphereGeometry(RADIUS.ball, 48, 32), matte(seam));
  }
  const r = RADIUS[kind];
  const body = new CylinderGeometry(r, r, LENGTH[kind], 64, kind === 'roller' ? 40 : 1);
  if (kind === 'roller') {
    // Shallow blocks, as on most foam rollers.
    const p = body.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), radius = Math.hypot(x, z);
      if (radius < r * 0.9) continue;
      const groove = Math.min(1, Math.abs(Math.sin(Math.atan2(z, x) * 5)) * 3.2) * Math.min(1, Math.abs(Math.sin((y / LENGTH.roller) * Math.PI * 5)) * 3.2);
      const k = (r - 0.0035 * (1 - groove)) / radius;
      p.setXYZ(i, x * k, y, z * k);
    }
    body.computeVertexNormals();
  }
  body.rotateZ(Math.PI / 2);
  const end = matte(picture(128, 128, (g) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128);
    g.beginPath();
    if (kind === 'roller') { g.fillStyle = 'rgba(0,0,0,.42)'; g.arc(64, 64, 34, 0, Math.PI * 2); g.fill(); return; }
    g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 4;
    for (let a = 0; a < Math.PI * 8; a += 0.1) g.lineTo(64 + Math.cos(a) * (6 + a * 2.2), 64 + Math.sin(a) * (6 + a * 2.2));
    g.stroke();
  }));
  return new Mesh(body, [matte(), end, end]);
}

/** A soft piece of the wall or the floor behind a ball or roller: the tool is held by it, not by magic. */
export function makeWall(): Mesh<PlaneGeometry, MeshBasicMaterial> {
  const map = picture(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 6, 64, 64, 63);
    r.addColorStop(0, 'rgba(255,255,255,.34)'); r.addColorStop(0.7, 'rgba(255,255,255,.2)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
  const wall = new Mesh(new PlaneGeometry(0.44, 0.44), new MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: 2 }));
  wall.renderOrder = 3;
  return wall;
}

export const materialsOf = (m: Mesh): Material[] => (Array.isArray(m.material) ? m.material : [m.material]);
