"""Stage 2: turn the extracted meshes into the calm grey mannequin.

  blender -b <raw.blend> --python sculpt.py -- <sculpt.glb> [<sculpt.blend>]

* The body-surface pieces become one closed, faceless outer surface. Its depth
  follows the tops of the muscles, so it carries their relief.
* That single surface is cut into pieces: each muscle gets the part of it that lies
  over that muscle (object `top__muscle__...`), the rest is `context__mannequin`.
  Neighbouring pieces share their border points, so there is no gap to see into;
  the line between two muscles is a soft groove that is carved on purpose.
* The muscle volumes themselves stay underneath, for the see-through view.

Coordinates here are Blender's: the body faces -Y, +X is the body's left, Z up.
"""
import json
import math
import re
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

args = sys.argv[sys.argv.index('--') + 1:]
out_glb = args[0]
out_blend = args[1] if len(args) > 1 else None

VOXEL = 0.0035
GROOVE = 0.0032     # depth of the line between two muscles (m)
GROOVE_WIDTH = 0.010  # how far to each side of it the surface is rounded off (m)
BULGE = 0.0016      # how much the middle of a muscle stands proud (m)
UNDER = 0.0016      # muscle volumes stay at least this far below the surface (m)
BRIDGE = 5          # rings of the surface mesh (about 3.5 mm each) a crevice is bridged over
FACE_PIECES = re.compile(
    r'^(Nasal|Oral|Orbital|Infra-orbital) region|^(Philtrum|Labial commissure|Angle of mouth|'
    r'Tubercle of upper lip|Nasolabial sulcus|Mentolabial sulcus)')
# Muscles under the closed parts that still get a piece of the surface:
# id -> how deep below the skin to look for them (m).
FLUSH = {
    'frontalis': 0.022, 'occipitalis': 0.022, 'temporalis': 0.028, 'masseter': 0.024,
    'thenar': 0.022, 'hypothenar': 0.022, 'hand-interossei': 0.024,
    'plantar-fascia': 0.030, 'foot-dorsal': 0.018, 'foot-intrinsics': 0.030,
}

scene = bpy.context.scene
landmarks = json.loads(scene['landmarks'])


# --- array helpers -------------------------------------------------------------

def arrays(obj):
    me = obj.data
    v = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get('co', v)
    me.calc_loop_triangles()
    t = np.empty(len(me.loop_triangles) * 3, dtype=np.int32)
    me.loop_triangles.foreach_get('vertices', t)
    return v.reshape(-1, 3).astype(np.float64), t.reshape(-1, 3)


def write_mesh(obj, verts, tris):
    old = obj.data
    me = bpy.data.meshes.new(old.name)
    me.from_pydata(verts.tolist(), [], tris.tolist())
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), dtype=bool))
    me.update()
    obj.data = me
    bpy.data.meshes.remove(old)


def vertex_normals(v, t):
    fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    n = np.zeros_like(v)
    for k in range(3):
        np.add.at(n, t[:, k], fn)
    length = np.linalg.norm(n, axis=1, keepdims=True)
    return n / np.maximum(length, 1e-12)


def edges_of(t):
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    e.sort(axis=1)
    return np.unique(e, axis=0)


def neighbour_mean(values, e, count):
    s = np.zeros_like(values)
    np.add.at(s, e[:, 0], values[e[:, 1]])
    np.add.at(s, e[:, 1], values[e[:, 0]])
    return s / (count if values.ndim == 1 else count[:, None])


def degree(e, n):
    return np.maximum(np.bincount(e.ravel(), minlength=n), 1).astype(np.float64)


def smooth(v, e, iterations, lam=0.5, mu=-0.53, weight=None):
    """Taubin smoothing (no shrink). `weight` limits it to part of the mesh."""
    count = degree(e, len(v))
    w = 1.0 if weight is None else weight[:, None]
    for _ in range(iterations):
        for factor in (lam, mu):
            if factor:
                v = v + factor * w * (neighbour_mean(v, e, count) - v)
    return v


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def bvh_of(v, t):
    return BVHTree.FromPolygons(v.tolist(), t.tolist())


# --- landmarks -----------------------------------------------------------------

def boxes(pattern):
    rx = re.compile(pattern, re.I)
    return [np.array(b) for name, b in landmarks.items() if rx.search(name)]


def box_distance(p, bxs):
    d = np.full(len(p), np.inf)
    for lo, hi in bxs:
        gap = np.maximum(np.maximum(lo - p, p - hi), 0)
        d = np.minimum(d, np.linalg.norm(gap, axis=1))
    return d


HAND = boxes(r'(capitate|hamate|lunate|scaphoid|pisiform|trapezium|trapezoid bone|triquetrum|metacarpal|'
             r'phalanx of \w+ finger of hand)')
FOOT = boxes(r'(calcaneus|talus|cuboid|cuneiform|navicular|metatarsal|phalanx of \w+ finger of foot|sesamoid bones of foot)')
PATELLA = boxes(r'^patella')
PUBIS = boxes(r'(pubic symphysis|interpubic)')
MANDIBLE = boxes(r'^mandible')
assert HAND and FOOT and len(PATELLA) == 2 and PUBIS and MANDIBLE, 'landmarks missing'
CHIN_Z = float(min(b[0][2] for b in MANDIBLE))
PUBIS_C = sum((b[0] + b[1]) / 2 for b in PUBIS) / len(PUBIS)


def cover(p):
    """Three weights per point: `skin` (head, hands, feet: the shell stays at skin
    level), `joint` (knees: a smooth cap just under the skin, muscles go under it)
    and `plain` (pelvis: the shell is carried evenly across from the surroundings,
    muscles go under it). Elsewhere, elbows included, the muscles show."""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    # Head: the face starts at the jaw line, the back of the head at the skull base.
    z0 = CHIN_Z - 0.004 + smoothstep(-0.035, 0.035, y) * 0.070
    w = smoothstep(z0 - 0.012, z0 + 0.016, z)
    w = np.maximum(w, 1 - smoothstep(0.012, 0.040, box_distance(p, HAND)))
    w = np.maximum(w, 1 - smoothstep(0.018, 0.050, box_distance(p, FOOT)))
    skin_w, w = w, np.zeros(len(p))
    for b in PATELLA:
        c = (b[0] + b[1]) / 2 + np.array([0, -0.004, -0.010])
        w = np.maximum(w, 1 - smoothstep(0.042, 0.075, np.linalg.norm((p - c) * np.array([1.0, 0.8, 0.8]), axis=1)))
    joint_w = w
    # Plain mannequin pelvis (front and underneath only; buttocks stay muscle).
    d = np.linalg.norm((p - (PUBIS_C + np.array([0, -0.02, -0.025]))) * np.array([0.85, 1.0, 1.0]), axis=1)
    plain_w = (1 - smoothstep(0.050, 0.090, d)) * (1 - smoothstep(PUBIS_C[1] + 0.02, PUBIS_C[1] + 0.07, y))
    return skin_w, joint_w, plain_w


# --- objects ---------------------------------------------------------------------

objects = {o.name: o for o in scene.objects if o.type == 'MESH'}
skin = {n[len('skin__'):]: o for n, o in objects.items() if n.startswith('skin__')}
muscles = {n: o for n, o in objects.items() if n.startswith('muscle__')}


def muscle_id(name):
    return name.split('__')[1]


# --- 1. the closed outer surface S ------------------------------------------------

def skin_points(pattern):
    rx = re.compile(pattern)
    pts = [arrays(o)[0] for n, o in skin.items() if rx.search(n)]
    assert pts, pattern
    return np.concatenate(pts)


def egg_hull():
    """A faceless head: the convex hull of the skull, cheeks and chin."""
    pts = skin_points(r'^(Frontal|Parietal|Occipital|Temporal|Zygomatic|Buccal|Parotideomasseteric|Mental|Mastoid) region')
    pts = pts[pts[:, 2] > CHIN_Z - 0.012]
    mid = pts[np.abs(pts[:, 0]) < 0.012]
    top_front = mid[mid[:, 2] > 1.62][:, 1].min()
    chin_front = mid[mid[:, 2] < CHIN_Z + 0.03][:, 1].min()
    zs = np.linspace(CHIN_Z + 0.012, 1.63, 9)
    t = (zs - zs[0]) / (zs[-1] - zs[0])
    # a gentle bulge where the face was, so the head is an egg, not a slab
    ys = chin_front + (top_front - chin_front) * t - 0.014 * np.sin(math.pi * t) ** 0.7
    bulge = [(x, y + (x * x) * 9.0, z) for x in (-0.034, -0.018, 0.0, 0.018, 0.034) for y, z in zip(ys, zs)]
    bm = bmesh.new()
    for p in pts.tolist() + bulge:
        bm.verts.new(p)
    bm.verts.ensure_lookup_table()
    res = bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=[g for g in res['geom_interior'] if isinstance(g, bmesh.types.BMVert)], context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('egg')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('egg', me)
    scene.collection.objects.link(ob)
    return ob


def build_surface():
    bm = bmesh.new()
    for name, o in skin.items():
        if not FACE_PIECES.search(name):
            bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0008)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    print('SCULPT open edges after fill', sum(e.is_boundary for e in bm.edges))
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    egg = egg_hull()
    bm.from_mesh(egg.data)
    bpy.data.objects.remove(egg)
    me = bpy.data.meshes.new('surface')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('context__mannequin', me)
    scene.collection.objects.link(ob)
    me.remesh_voxel_size = VOXEL
    me.remesh_voxel_adaptivity = 0
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.voxel_remesh()
    return ob


def keep_largest_part(v, t):
    parent = np.arange(len(v))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b in edges_of(t):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb
    root = np.array([find(i) for i in range(len(v))])
    ids, counts = np.unique(root, return_counts=True)
    keep = root == ids[counts.argmax()]
    print('SCULPT surface parts', len(ids), 'dropped verts', int((~keep).sum()))
    remap = -np.ones(len(v), dtype=np.int64)
    remap[keep] = np.arange(keep.sum())
    return v[keep], remap[t[keep[t[:, 0]]]]


def nipple_points():
    out = []
    for side in ('l', 'r'):
        v, t = arrays(skin[f'Mammary region.{side}'])
        e = edges_of(t)
        base = smooth(v, e, 12, lam=0.6, mu=0)
        bump = np.einsum('ij,ij->i', v - base, vertex_normals(v, t))
        # ignore the open rim of the piece, where the comparison is meaningless
        directed = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
        directed.sort(axis=1)
        uniq, n = np.unique(directed, axis=0, return_counts=True)
        rim = v[np.unique(uniq[n == 1])]
        far = np.array([np.linalg.norm(rim - p, axis=1).min() > 0.02 for p in v])
        bump[~far] = -1
        out.append(v[bump.argmax()])
        print('SCULPT nipple', side, np.round(out[-1], 3))
    return out


NAVEL = skin_points(r'^Umbilicus').mean(axis=0)
surface_obj = build_surface()
sv, st = keep_largest_part(*arrays(surface_obj))
se = edges_of(st)
sv = smooth(sv, se, 8)
head = smoothstep(CHIN_Z - 0.03, CHIN_Z + 0.02, sv[:, 2])
sv = smooth(sv, se, 40, weight=head)
sv = smooth(sv, se, 320, lam=0.6, mu=-0.57, weight=smoothstep(CHIN_Z - 0.005, CHIN_Z + 0.035, sv[:, 2]))
for c in nipple_points():
    mask = 1 - smoothstep(0.018, 0.034, np.linalg.norm(sv - c, axis=1))
    sv = smooth(sv, se, 250, lam=0.6, mu=0, weight=mask)
mask = 1 - smoothstep(0.012, 0.030, np.linalg.norm(sv - NAVEL, axis=1))
sv = smooth(sv, se, 150, lam=0.6, mu=0, weight=mask)
groin = 1 - smoothstep(0.075, 0.120, np.linalg.norm(sv - (PUBIS_C + np.array([0, -0.040, -0.025])), axis=1))
sv = smooth(sv, se, 260, lam=0.6, mu=-0.58, weight=groin)
for x in (-0.163, 0.163):
    armpit = 1 - smoothstep(0.040, 0.070, np.linalg.norm((sv - np.array([x, 0.010, 1.235])) * np.array([1.4, 0.8, 1.0]), axis=1))
    sv = smooth(sv, se, 90, lam=0.6, mu=-0.2, weight=armpit)
# Filling the hole there leaves a dent at pubic height above a flatter patch, which
# reads as a knob. Lay the front midline on one even slope, still behind the thighs.
front = smoothstep(0.05, 0.45, -vertex_normals(sv, st)[:, 1])
z_hi, z_lo = PUBIS_C[2] + 0.030, PUBIS_C[2] - 0.095


def midline_front(z):
    band = (np.abs(sv[:, 0]) < 0.006) & (np.abs(sv[:, 2] - z) < 0.006) & (sv[:, 1] < 0.03)
    return sv[band, 1].min()


up = (sv[:, 2] - z_lo) / (z_hi - z_lo)
line = midline_front(z_lo) + (midline_front(z_hi) - midline_front(z_lo)) * np.clip(up, 0, 1)
fill_w = (1 - smoothstep(0.008, 0.048, np.abs(sv[:, 0]))) * smoothstep(0.0, 0.1, up) * (1 - smoothstep(0.7, 1.0, up))
sv[:, 1] -= fill_w * front * (sv[:, 1] < line + 0.035) * np.maximum(sv[:, 1] - line, 0)
for centre, inner, outer in (((0, -0.045, -0.035), 0.060, 0.090), ((0, -0.010, -0.085), 0.020, 0.040)):
    spot = 1 - smoothstep(inner, outer, np.linalg.norm(sv - (np.array([0, centre[1], PUBIS_C[2] + centre[2]])), axis=1))
    sv = smooth(sv, se, 50, lam=0.6, mu=-0.62, weight=spot)

# Between the buttocks: one soft, plain groove, as on a shop mannequin.
behind = smoothstep(0.1, 0.5, vertex_normals(sv, st)[:, 1])
cleft = behind * (1 - smoothstep(0.018, 0.045, np.abs(sv[:, 0]))) * \
    smoothstep(PUBIS_C[2] - 0.075, PUBIS_C[2] - 0.040, sv[:, 2]) * (1 - smoothstep(PUBIS_C[2] + 0.085, PUBIS_C[2] + 0.125, sv[:, 2]))
sv = smooth(sv, se, 220, lam=0.6, mu=-0.56, weight=cleft)
low = 1 - smoothstep(0.022, 0.045, np.linalg.norm(sv - np.array([0, sv[(np.abs(sv[:, 0]) < 0.004) & (np.abs(sv[:, 2] - PUBIS_C[2] + 0.040) < 0.004), 1].max(), PUBIS_C[2] - 0.040]), axis=1))
sv = smooth(sv, se, 200, lam=0.6, mu=-0.5, weight=low)
# Between the legs the surface is perfectly plain.
def crotch_weight(p):
    d = np.linalg.norm((p - np.array([0, PUBIS_C[1] + 0.035, PUBIS_C[2] - 0.065])) / np.array([0.045, 0.10, 0.065]), axis=1)
    return 1 - smoothstep(0.7, 1.25, d)


sv = smooth(sv, se, 260, lam=0.6, mu=-0.45, weight=crotch_weight(sv))
crotch = crotch_weight(sv)
sn = vertex_normals(sv, st)
surface = bvh_of(sv, st)
sw, jw, pw = cover(sv)
skin_tree = KDTree(len(sv))
for i, p in enumerate(sv):
    skin_tree.insert(p, i)
skin_tree.balance()
for o in skin.values():
    bpy.data.objects.remove(o)


# --- 2. muscles --------------------------------------------------------------------

def keep_inside(v, depth_min, reach=0.018, within=None):
    """Move any vertex that reaches the skin (or `within`) back under it."""
    for i, p in enumerate(v):
        loc, nor, _, dist = (within or surface).find_nearest(p, reach)
        if loc is None:
            continue
        depth = (loc - Vector(p)).dot(nor)
        if depth < depth_min[i]:
            v[i] = np.array(Vector(p) - nor * (depth_min[i] - depth))
    return v


count = degree(se, len(sv))


def blur(values, iterations):
    for _ in range(iterations):
        values = neighbour_mean(values, se, count)
    return values


def depth_below_skin(tree, reach):
    """For each surface vertex, how far inward the first muscle is (NaN if none)."""
    hit = np.full(len(sv), np.nan)
    for i in range(len(sv)):
        n = Vector(sn[i])
        loc, _, _, dist = tree.ray_cast(Vector(sv[i]) + n * 0.006, -n, reach + 0.006)
        if loc is not None:
            hit[i] = dist - 0.006
    return hit


def spread(hit, rings):
    """Carry known depths a few rings into the places that saw no muscle."""
    known = ~np.isnan(hit)
    fill = np.where(known, hit, 0.0)
    have = known.astype(np.float64)
    for _ in range(rings):
        total = neighbour_mean(fill * have, se, count)
        share = neighbour_mean(have, se, count)
        new = (have == 0) & (share > 0)
        fill[new] = total[new] / share[new]
        have[new] = 1
    return fill, have


def join(parts):
    vs, ts, offset = [], [], 0
    for v, t in parts:
        vs.append(v)
        ts.append(t + offset)
        offset += len(v)
    return np.concatenate(vs), np.concatenate(ts)


shape = {}
for name, o in sorted(muscles.items()):
    v, t = arrays(o)
    e = edges_of(t)
    v = smooth(v, e, 18)
    shape[name] = (v + vertex_normals(v, t) * 0.0009, t)

# The source has a fat layer under the skin, thick over the buttocks and belly.
# Lift every muscle by a smoothed copy of that thickness: the silhouette stays
# full and the muscles keep their own shapes and their order.
hit = depth_below_skin(bvh_of(*join(list(shape.values()))), 0.050)
fill, have = spread(hit, 40)
fat = np.minimum(fill, blur(fill, 40) + 0.006)
fat = blur(np.clip(fat, 0, 0.040) * (1 - sw), 90)
print('SCULPT fat layer mm: median %.1f, 95th %.1f' % (np.median(fat) * 1000, np.percentile(fat, 95) * 1000))
for name, (v, t) in shape.items():
    for i, p in enumerate(v):
        loc, _, _, dist = surface.find_nearest(p)
        j = skin_tree.find(loc)[1]
        lift = fat[j] - 0.0012
        if lift > 0 and dist < fat[j] + 0.07:
            v[i] = p + sn[j] * min(lift, 0.030)
    shape[name] = (keep_inside(v, np.full(len(v), 0.0006)), t)


# --- 3. how deep the outer surface lies --------------------------------------------

names = [n for n in sorted(shape) if muscle_id(n) != 'platysma']
hit = depth_below_skin(bvh_of(*join([shape[n] for n in names])), 0.030)
fill, have = spread(hit, 14)
# a ray that fell through a gap and found something deep would dent the surface there
hit[hit > blur(fill, 60) + 0.006] = np.nan


def extreme(values, iterations, pick):
    for _ in range(iterations):
        out = values.copy()
        pick.at(out, se[:, 0], values[se[:, 1]])
        pick.at(out, se[:, 1], values[se[:, 0]])
        values = out
    return values


# The height of the muscle tops, without the crevices between them: every point
# takes the shallowest depth nearby (which closes anything narrow), then gives back
# what it took from broad hollows.
top = extreme(np.where(np.isnan(hit), np.inf, hit), BRIDGE, np.minimum)
top, have = spread(np.where(np.isinf(top), np.nan, top), 30)
top = blur(extreme(top, BRIDGE, np.maximum), 4)
delta = np.where(have > 0, np.clip(top, 0, 0.022), 0.0016)
delta = blur(delta, 3)
# knees and pelvis: carried evenly across from the rim of each patch
level = delta.copy()
inside = (pw > 0.35) & (sw < 0.5)
for _ in range(600):
    level[inside] = neighbour_mean(level, se, count)[inside]
level = blur(level, 6)
level = level * (1 - jw) + np.minimum(level, 0.0009) * jw
# even out the small ripples; the grooves are carved afterwards and stay crisp
delta = blur(level, 8) * (1 - sw)


# --- 4. which muscle each part of the surface belongs to ----------------------------

faces_total = len(st)
edge_faces = {}
for f, tri in enumerate(st.tolist()):
    for a, b in ((tri[0], tri[1]), (tri[1], tri[2]), (tri[2], tri[0])):
        edge_faces.setdefault((min(a, b), max(a, b)), []).append(f)
adj = np.repeat(np.arange(faces_total)[:, None], 3, axis=1)
used_slots = np.zeros(faces_total, dtype=np.int64)
ef = []
for key, faces in edge_faces.items():
    if len(faces) == 2:
        a, b = faces
        adj[a, used_slots[a] % 3] = b
        adj[b, used_slots[b] % 3] = a
        used_slots[a] += 1
        used_slots[b] += 1
    ef.append((key[0], key[1], faces[0], faces[-1]))
ef = np.array(ef)

muscle_layer = {n: json.loads(o['extras'])['layer'] for n, o in muscles.items()}
all_names = sorted(shape)
face_centre = sv[st].mean(axis=1)
face_normal = np.cross(sv[st[:, 1]] - sv[st[:, 0]], sv[st[:, 2]] - sv[st[:, 0]])
face_normal /= np.maximum(np.linalg.norm(face_normal, axis=1, keepdims=True), 1e-12)
face_depth = delta[st].mean(axis=1)
closed = sw[st].mean(axis=1) > 0.5                       # head, hands, feet
plain = (pw[st].mean(axis=1) > 0.35) | (jw[st].mean(axis=1) > 0.5)   # pelvis, knees

best = np.full(faces_total, np.inf)
label = np.full(faces_total, -1)


def claim(index, reach, allowed):
    """Give the muscle every allowed face under which it is the topmost one."""
    v, t = shape[all_names[index]]
    tree = bvh_of(v, t)
    lo, hi = v.min(axis=0) - 0.04, v.max(axis=0) + 0.04
    near = allowed & np.all((face_centre > lo) & (face_centre < hi), axis=1)
    for f in np.flatnonzero(near):
        n = Vector(face_normal[f])
        loc, _, _, dist = tree.ray_cast(Vector(face_centre[f]) + n * 0.006, -n, float(reach[f]) + 0.006)
        if loc is not None:
            # within a few millimetres the more superficial layer wins
            key = dist - 0.006 + 0.005 * muscle_layer[all_names[index]]
            if key < best[f]:
                best[f] = key
                label[f] = index


for index, name in enumerate(all_names):
    if muscle_id(name) == 'platysma':
        continue
    claim(index, face_depth + 0.010, ~closed & ~plain)
    if muscle_id(name) in FLUSH:
        claim(index, np.full(faces_total, FLUSH[muscle_id(name)]), closed)
# The platysma is a paper-thin sheet: it gets only what nothing else claims.
unclaimed = (label < 0) & ~closed & ~plain & (face_centre[:, 2] < CHIN_Z)
for index, name in enumerate(all_names):
    if muscle_id(name) == 'platysma':
        claim(index, np.full(faces_total, 0.030), unclaimed)

# round off the outlines: a face goes to whatever prevails around it
raw = label.copy()
winner, score = label.copy(), np.zeros(faces_total)
for value in np.unique(label):
    x = (label == value).astype(np.float64)
    for _ in range(6):
        x = (2 * x + x[adj].sum(axis=1)) / 5
    better = x > score
    winner[better], score[better] = value, x[better]
label = winner


def drop_crumbs(label, smallest):
    """Small separate bits (slivers of muscle or of filler) join their surroundings."""
    part = np.arange(faces_total)
    pairs = np.stack([np.repeat(np.arange(faces_total), 3), adj.ravel()], axis=1)
    pairs = pairs[label[pairs[:, 0]] == label[pairs[:, 1]]]
    while True:
        low = part.copy()
        np.minimum.at(low, pairs[:, 0], part[pairs[:, 1]])
        low = low[low]
        if np.array_equal(low, part):
            break
        part = low
    size = np.bincount(part, minlength=faces_total)
    largest = {}
    for root in np.unique(part):
        value = label[root]
        if size[root] > size[largest.get(value, root)] or value not in largest:
            largest[value] = root
    crumb = (size[part] < smallest) & ~np.isin(part, list(largest.values()))
    out = np.where(crumb, -2, label)
    for _ in range(60):
        open_faces = np.flatnonzero(out == -2)
        if not len(open_faces):
            break
        around = out[adj[open_faces]]
        pick = around.max(axis=1)
        out[open_faces[pick > -2]] = pick[pick > -2]
    out[out == -2] = -1
    return out


label = drop_crumbs(label, 60)
# a muscle that shows only as narrow strips keeps them, lightly tidied
tidy = raw.copy()
for _ in range(2):
    around = tidy[adj]
    agreed = np.where(around[:, 0] == around[:, 1], around[:, 0], np.where(around[:, 1] == around[:, 2], around[:, 1], np.where(around[:, 0] == around[:, 2], around[:, 0], tidy)))
    tidy = agreed
for value in np.unique(raw[raw >= 0]):
    if (label == value).sum() < 0.35 * (raw == value).sum():
        label[tidy == value] = value
        print('SCULPT kept narrow', all_names[value])
label = drop_crumbs(label, 25)

# No teeth: a face with two of its neighbours across the border joins them. Three
# corners on one straightened border would otherwise flatten into a sliver.
for turn in range(40):
    around = label[adj]
    pair = np.where(around[:, 0] == around[:, 1], around[:, 0], np.where(around[:, 1] == around[:, 2], around[:, 1], np.where(around[:, 0] == around[:, 2], around[:, 0], label)))
    change = (pair != label) & (np.arange(faces_total) % 2 == turn % 2)
    if not change.any() and not (pair != label).any():
        break
    label[change] = pair[change]

# Straighten the borders by sliding their points along the surface.
on_surface = lambda pts: np.array([surface.find_nearest(p)[0] for p in pts])
border = ef[:, 2:4]
border = ef[label[border[:, 0]] != label[border[:, 1]]][:, :2]
rim = np.unique(border)
rim_count = degree(border, len(sv))
S0 = sv.copy()
for _ in range(30):
    mean = neighbour_mean(sv, border, rim_count)
    sv[rim] = on_surface(sv[rim] + 0.5 * (mean[rim] - sv[rim]))
near_rim = np.zeros(len(sv), dtype=bool)
near_rim[rim] = True
for _ in range(4):
    near_rim[se[near_rim[se].any(axis=1)]] = True
loose = np.flatnonzero(near_rim & ~np.isin(np.arange(len(sv)), rim))
for _ in range(20):
    mean = neighbour_mean(sv, se, count)
    sv[loose] = on_surface(sv[loose] + 0.6 * (mean[loose] - sv[loose]))

# Carve the grooves: the surface falls away towards every border.
# Points sink along smooth directions: a jittery normal times a deep point would
# scatter the borders into saw teeth.
sn = blur(vertex_normals(S0, st), 8)
sn /= np.maximum(np.linalg.norm(sn, axis=1, keepdims=True), 1e-12)
away = np.full(len(sv), 1.0)
away[rim] = 0.0
length = np.linalg.norm(sv[se[:, 0]] - sv[se[:, 1]], axis=1)
for _ in range(22):
    step = away.copy()
    np.minimum.at(step, se[:, 0], away[se[:, 1]] + length)
    np.minimum.at(step, se[:, 1], away[se[:, 0]] + length)
    away = step
on_muscle = np.zeros(len(sv))
on_muscle[st[label >= 0]] = 1
groove = GROOVE * (1 - smoothstep(0.0, GROOVE_WIDTH, away)) * (1 - 0.65 * sw)
bulge = BULGE * np.sin(0.5 * math.pi * np.clip(away / 0.030, 0, 1)) * blur(on_muscle, 4) * (1 - sw)
depth = delta + blur(groove * (1 - crotch), 2) - blur(bulge, 2)
on_border = np.zeros(len(sv), dtype=bool)
on_border[rim] = True


def even_out(v, iterations, weight=None):
    """Smooth the surface, but let border points move only along its normal: moving
    them sideways would pull the straightened borders back onto the zigzag of the mesh."""
    move = smooth(v, se, iterations, lam=0.6, mu=-0.62, weight=weight) - v
    n = vertex_normals(v, st)
    along = n * np.einsum('ij,ij->i', move, n)[:, None]
    return v + np.where(on_border[:, None], along, move)


outer = even_out(sv - sn * depth[:, None], 3)
# Sliding and sinking points can leave a tiny fold: smooth wherever one face turns
# sharply away from those around it.
for _ in range(3):
    fn = np.cross(outer[st[:, 1]] - outer[st[:, 0]], outer[st[:, 2]] - outer[st[:, 0]])
    fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    bad = (np.einsum('ij,ij->i', fn, vertex_normals(outer, st)[st].mean(axis=1)) < 0.80) & ~closed
    folded = np.zeros(len(sv), dtype=bool)
    folded[st[bad]] = True
    for _ in range(3):
        folded[se[folded[se].any(axis=1)]] = True
    print('SCULPT folded faces', int(bad.sum()))
    outer = even_out(outer, 25, folded.astype(np.float64))
outer_n = vertex_normals(outer, st)
print('SCULPT surface faces', faces_total, 'border points', len(rim))


# --- 5. the volumes go under the surface ----------------------------------------------

finished = bvh_of(outer, st)
for name, (v, t) in shape.items():
    under = np.array([depth[skin_tree.find(p)[1]] for p in v]) + UNDER
    v = keep_inside(v, under, 0.035)
    # in tight folds the depth alone does not say enough: check the carved surface itself
    shape[name] = (keep_inside(v, np.full(len(v), UNDER), 0.012, finished), t)


# --- 6. write -----------------------------------------------------------------------------

def piece(obj, faces):
    """Fill `obj` with these faces of the outer surface, shading as one with its neighbours."""
    used, local = np.unique(faces, return_inverse=True)
    write_mesh(obj, outer[used], local.reshape(-1, 3))
    obj.data.normals_split_custom_set_from_vertices(outer_n[used].tolist())


shown = 0
for index, name in enumerate(all_names):
    write_mesh(muscles[name], *shape[name])
    faces = st[label == index]
    if len(faces):
        obj = bpy.data.objects.new('top__' + name, bpy.data.meshes.new('top__' + name))
        scene.collection.objects.link(obj)
        piece(obj, faces)
        shown += 1
piece(surface_obj, st[label == -1])
print('SCULPT muscles with a piece of the surface', shown, 'of', len(all_names))

for o in [o for o in scene.objects if o.type == 'MESH']:
    if o.name.startswith(('bone__', 'context__bones', 'context__soft')):
        v, t = arrays(o)
        write_mesh(o, v, t)
    if 'extras' in o:
        del o['extras']

# feet on the floor
mv = outer
floor = float(mv[:, 2].min())
for o in scene.objects:
    if o.type == 'MESH':
        o.data.transform(__import__('mathutils').Matrix.Translation((0, 0, -floor)))
print('SCULPT floor offset', round(-floor, 4), 'height', round(float(mv[:, 2].max() - floor), 3))

bpy.ops.export_scene.gltf(
    filepath=out_glb, export_format='GLB', export_yup=True, export_normals=True,
    export_texcoords=False, export_materials='NONE', export_extras=False,
    export_animations=False, export_cameras=False, export_lights=False,
)
print('SCULPT wrote', out_glb)
if out_blend:
    me = bpy.data.meshes.new('debug__surface')
    me.from_pydata((S0 - np.array([0, 0, floor])).tolist(), [], st.tolist())
    scene.collection.objects.link(bpy.data.objects.new('debug__surface', me))
    bpy.ops.wm.save_as_mainfile(filepath=out_blend, compress=True)
