"""Stage 2: turn the extracted meshes into the calm grey mannequin.

  blender -b <raw.blend> --python sculpt.py -- <sculpt.glb> [<sculpt.blend>]

* `context__mannequin` is a faceless closed shell made from the body-surface
  pieces. Over the trunk and limbs it sinks just below the muscles, so they read
  as relief; over head, hands, feet, joints and pelvis it stays at skin level.
* Muscles are de-fibred, very slightly inflated and kept inside the skin.
* Muscles that live under the closed parts (head, hands, feet) also get a thin
  patch lying on the shell, so they can still be seen and picked.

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
FACE_PIECES = re.compile(
    r'^(Nasal|Oral|Orbital|Infra-orbital) region|^(Philtrum|Labial commissure|Angle of mouth|'
    r'Tubercle of upper lip|Nasolabial sulcus|Mentolabial sulcus)')
# Muscles hidden under closed parts that still need a visible, pickable footprint:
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
ULNA = boxes(r'^ulna\.')
PUBIS = boxes(r'(pubic symphysis|interpubic)')
MANDIBLE = boxes(r'^mandible')
assert HAND and FOOT and len(PATELLA) == 2 and len(ULNA) == 2 and PUBIS and MANDIBLE, 'landmarks missing'
CHIN_Z = float(min(b[0][2] for b in MANDIBLE))
PUBIS_C = sum((b[0] + b[1]) / 2 for b in PUBIS) / len(PUBIS)


def cover(p):
    """Three weights per point: `skin` (head, hands, feet: the shell stays at skin
    level), `joint` (knees, elbows: a smooth cap just under the skin, muscles go under
    it) and `plain` (pelvis: the shell is carried evenly across from the
    surroundings, muscles go under it).
    Elsewhere the muscles show."""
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
    for lo, hi in ULNA:
        c = np.array([(lo[0] + hi[0]) / 2, hi[1] - 0.012, hi[2] - 0.020])
        w = np.maximum(w, 1 - smoothstep(0.030, 0.056, np.linalg.norm(p - c, axis=1)))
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

def keep_inside(v, depth_min):
    """Move any vertex that reaches the skin back under it."""
    for i, p in enumerate(v):
        loc, nor, _, dist = surface.find_nearest(p, 0.018)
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


# --- 3. how deep the shell sits ------------------------------------------------------

hit = depth_below_skin(bvh_of(*join([shape[n] for n in shape if muscle_id(n) != 'platysma'])), 0.030)
fill, have = spread(hit, 14)
# a ray that fell through a gap and found something deep would dent the shell there
hit[hit > blur(fill, 60) + 0.006] = np.nan
fill, have = spread(hit, 20)
# a gap between two muscles is filled shallowly instead of dropping to whatever lies deep below
need = np.where(have > 0, np.minimum(fill, blur(fill, 40) + 0.0035), 0.0) + 0.0016
need = np.clip(need + 0.0006, 0, 0.022)
# a smooth envelope that stays under every muscle
delta = need
for iterations in (24, 10, 4):
    delta = np.maximum(blur(delta, iterations), need)
delta = np.maximum(blur(delta, 3), need - 0.0003)
# joints and pelvis: carried evenly across from the rim of each patch
level = delta.copy()
inside = (pw > 0.35) & (sw < 0.5)
for _ in range(600):
    level[inside] = neighbour_mean(level, se, count)[inside]
level = blur(level, 6)
level = level * (1 - jw) + np.minimum(level, 0.0009) * jw
delta = level * (1 - sw)

# over the covered parts the muscles go back under the shell
for name, (v, t) in shape.items():
    skin_w, joint_w, plain_w = cover(v)
    under = np.array([delta[skin_tree.find(p)[1]] for p in v])
    tucked = np.maximum(plain_w, smoothstep(0.05, 0.75, joint_w)) * (under + 0.0020)
    shape[name] = (keep_inside(v, np.maximum(0.0006 + 0.0010 * skin_w, tucked)), t)


# --- 4. footprints ----------------------------------------------------------------------

muscle_obj_layer = {n: json.loads(o['extras'])['layer'] for n, o in muscles.items()}
face_centre = sv[st].mean(axis=1)
face_normal = np.cross(sv[st[:, 1]] - sv[st[:, 0]], sv[st[:, 2]] - sv[st[:, 0]])
face_normal /= np.maximum(np.linalg.norm(face_normal, axis=1, keepdims=True), 1e-12)
face_cover = sw[st].mean(axis=1)

pair = {}
for f, tri in enumerate(st.tolist()):
    for a, b in ((tri[0], tri[1]), (tri[1], tri[2]), (tri[2], tri[0])):
        pair.setdefault((min(a, b), max(a, b)), []).append(f)
around = [[] for _ in range(len(st))]
for faces in pair.values():
    if len(faces) == 2:
        around[faces[0]].append(faces[1])
        around[faces[1]].append(faces[0])


def footprints(names, reach_of, allowed):
    """Label each allowed surface face with the muscle found under it (-1: none)."""
    best = np.full(len(st), np.inf)
    label = np.full(len(st), -1)
    for index, name in enumerate(names):
        v, t = shape[name]
        tree = bvh_of(v, t)
        reach = reach_of(name)
        lo, hi = v.min(axis=0) - reach, v.max(axis=0) + reach
        near = np.all((face_centre > lo) & (face_centre < hi), axis=1) & allowed
        for f in np.flatnonzero(near):
            n = Vector(face_normal[f])
            loc, _, _, dist = tree.ray_cast(Vector(face_centre[f]) + n * 0.004, -n, reach + 0.004)
            if loc is not None:
                key = muscle_obj_layer[name] + dist  # surface layers win, then the nearer one
                if key < best[f]:
                    best[f] = key
                    label[f] = index
    # tidy the outlines: every face takes the majority label of the faces around it
    for _ in range(4):
        new = label.copy()
        for f, adj in enumerate(around):
            votes = [label[g] for g in adj]
            for candidate in set(votes):
                if candidate != label[f] and votes.count(candidate) >= 2 and allowed[f]:
                    new[f] = candidate
        label = new
    return label


def patch(faces, positions):
    """The given faces as their own mesh, with a smoothed outline."""
    used, local = np.unique(faces, return_inverse=True)
    t = local.reshape(-1, 3)
    v = positions[used].copy()
    directed = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    directed.sort(axis=1)
    uniq, n = np.unique(directed, axis=0, return_counts=True)
    border = uniq[n == 1]
    if len(border):
        on_border = np.zeros(len(v), dtype=bool)
        on_border[border.ravel()] = True
        c = degree(border, len(v))
        for _ in range(8):
            mean = neighbour_mean(v, border, c)
            v[on_border] += 0.5 * (mean[on_border] - v[on_border])
    return v, t


flush_names = sorted(n for n in shape if muscle_id(n) in FLUSH)
label = footprints(flush_names, lambda n: FLUSH[muscle_id(n)], face_cover > 0.5)
for index, name in enumerate(flush_names):
    faces = st[label == index]
    if len(faces):
        shape[name] = join([shape[name], patch(faces, sv + sn * 0.0006)])
    else:
        print('SCULPT no footprint for', name)

# The platysma is a paper-thin sheet over the other neck muscles: it becomes a
# patch just above the shell, so it shows only where nothing else covers the neck.
platysma = sorted(n for n in shape if muscle_id(n) == 'platysma')
label = footprints(platysma, lambda n: 0.030, (face_cover < 0.5) & (face_centre[:, 2] < CHIN_Z))
for index, name in enumerate(platysma):
    faces = st[label == index]
    assert len(faces), name
    shape[name] = patch(faces, sv - sn * (delta - 0.0005)[:, None])


# --- 6. write -----------------------------------------------------------------------------

for name, o in muscles.items():
    write_mesh(o, *shape[name])
write_mesh(surface_obj, sv - sn * delta[:, None], st)

for o in [o for o in scene.objects if o.type == 'MESH']:
    if o.name.startswith(('bone__', 'context__bones', 'context__soft')):
        v, t = arrays(o)
        write_mesh(o, v, t)
    if 'extras' in o:
        del o['extras']

# feet on the floor
mv, _ = arrays(surface_obj)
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
    me.from_pydata((sv - np.array([0, 0, floor])).tolist(), [], st.tolist())
    scene.collection.objects.link(bpy.data.objects.new('debug__surface', me))
    bpy.ops.wm.save_as_mainfile(filepath=out_blend, compress=True)
