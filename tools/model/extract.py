"""Stage 1: pull the needed meshes out of the Z-Anatomy .blend.

Run by tools/model/build.ts. Writes a small .blend with one object per GLB node
(world space, modifiers applied, consistent outward winding) plus the raw
body-surface pieces (`skin__*`) used to sculpt the mannequin.

  blender -b --disable-autoexec <Startup.blend> --python extract.py -- <repo> <out.blend>
"""
import json
import os
import re
import sys

import bmesh
import bpy
from mathutils import Vector

repo, out_path = sys.argv[sys.argv.index('--') + 1:][:2]


def load(name):
    with open(os.path.join(repo, 'data', name), encoding='utf-8') as f:
        return json.load(f)


muscles = load('muscles.json')
bones = load('bones.json')

SIDE_SUFFIX = re.compile(r'\.(l|r)$')


def base(name):
    return SIDE_SUFFIX.sub('', name)


def kebab(name):
    return re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')


def in_collection(prefix):
    return [o for o in bpy.data.objects
            if o.type == 'MESH' and o.data.polygons
            and any(c.name.startswith(prefix) for c in o.users_collection)]


muscular = in_collection('4:')
skeletal = in_collection('1:')
joints = in_collection('3:')
regions = in_collection('9:')

# --- what goes where ---------------------------------------------------------

mesh_to_muscle = {mesh: m for m in muscles for mesh in m['meshes']}
mesh_to_bone = {b['mesh']: b for b in bones}

# Muscles without an id that stay in the (hidden) context__soft node. Facial,
# eye, tongue, pharynx, larynx and pelvic-floor muscles are left out on purpose.
SOFT_MUSCLES = {
    '(Adductor minimus)', '(Opponens digiti minimi muscle of foot)', 'Dorsal interossei muscles of foot',
    'Plantar interossei muscles', 'Lumbrical muscles of foot', 'Flexor digiti minimi of foot',
    'Levatores breves costarum', 'Levatores longi costarum', 'Transversus thoracis muscle',
    'Rectus anterior capitis muscle', 'Rectus lateralis capitis muscle', 'Geniohyoid muscle',
    'Mylohyoid muscle', 'Stylohyoid muscle', 'Sternohyoid muscle', 'Sternothyroid muscle',
    'Thyrohyoid muscle', 'Omohyoid muscle', 'Calcaneal tendon', 'Linea alba', 'Inguinal ligament',
    'Palmar aponeurosis', 'Tendon of extensor digitorum longus',
}
# Ligaments from the joint collection that the anatomy view needs.
SOFT_JOINTS = re.compile(r'^(Patellar ligament|Nuchal ligament)')
JOINT_BONES = re.compile(r'^(Intervertebral disc|Nucleus pulposus|Pubic symphysis)')
# Skull interiors, ear ossicles, teeth and group labels never show.
SKIP_BONES = re.compile(
    r'(\.g$|cells of ethmoid|^Sinus of|^Malleus|^Incus|^Stapes|tooth|canine|incisor|premolar|molar)', re.I)

# Body-surface pieces that never enter the mannequin: genital and anal regions,
# hair, nails, and every small ear or face detail (the head is faceless).
SKIP_SKIN = re.compile(
    r'(urogenital|anal region|pubic|hair|eyelash|eyebrow|nail|perionyx|auric|helix|antihelix|'
    r'tragus|antitragus|concha|scapha|triangular fossa|fossa antihelica|eminentia|notch|incisure|'
    r'apex of auricle|lobule|crura|\.g$)', re.I)

nodes = {}  # node name -> (extras, [source objects])
skin = []


def add(node, extras, obj):
    nodes.setdefault(node, (extras, []))[1].append(obj)


def world_center_x(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    return (min(p.x for p in pts) + max(p.x for p in pts)) / 2


def side_of(obj):
    """Body side from geometry: the body faces -Y here, so its left is +X.

    Source names are not trusted alone (one left muscle has no suffix). Small
    muscles hugging the midline, too close to call, keep the suffix they have.
    """
    x = world_center_x(obj)
    suffix = SIDE_SUFFIX.search(obj.name)
    named = suffix.group(1).upper() if suffix else None
    if abs(x) < 0.004:
        return named or 'C'
    side = 'L' if x > 0 else 'R'
    if named and named != side:
        raise SystemExit(f'side mismatch: {obj.name} sits at x={x:.3f}')
    return side


def context(node_id):
    return {'kind': 'context', 'id': node_id, 'side': 'C', 'regionId': None, 'layer': 0}


found_meshes = set()
for o in muscular:
    b = base(o.name)
    m = mesh_to_muscle.get(b)
    if m:
        found_meshes.add(b)
        s = side_of(o)
        add(f"muscle__{m['id']}__{s}",
            {'kind': 'muscle', 'id': m['id'], 'side': s, 'regionId': m['regionId'], 'layer': m['layer']}, o)
    elif b in SOFT_MUSCLES:
        add('context__soft', context('soft'), o)

missing = sorted(set(mesh_to_muscle) - found_meshes)
if missing:
    raise SystemExit(f'muscle meshes missing from the source: {missing}')

found_bones = set()
for o in skeletal:
    b = base(o.name)
    bone = mesh_to_bone.get(b)
    if bone:
        found_bones.add(b)
        s = side_of(o)
        add(f'bone__{kebab(b)}__{s}',
            {'kind': 'bone', 'id': kebab(b), 'side': s, 'regionId': bone['regionId'], 'layer': 0}, o)
    elif not SKIP_BONES.search(b):
        add('context__bones', context('bones'), o)

missing = sorted(set(mesh_to_bone) - found_bones)
if missing:
    raise SystemExit(f'bone meshes missing from the source: {missing}')

for o in joints:
    b = base(o.name)
    if JOINT_BONES.search(b):
        add('context__bones', context('bones'), o)
    elif SOFT_JOINTS.search(b):
        add('context__soft', context('soft'), o)

for o in regions:
    if not SKIP_SKIN.search(base(o.name)):
        skin.append(o)

# --- evaluate ----------------------------------------------------------------

# The body-surface pieces are thickened sheets in the source; keep the sheet only.
for o in skin:
    for mod in o.modifiers:
        if mod.type == 'SOLIDIFY':
            mod.show_viewport = False

wanted = [o for _, objs in nodes.values() for o in objs] + skin
scene = bpy.context.scene
for o in wanted:
    if not scene.collection.all_objects.get(o.name):
        scene.collection.objects.link(o)
    o.hide_viewport = False
    o.hide_set(False)
dg = bpy.context.evaluated_depsgraph_get()


def world_mesh(obj):
    """Evaluated geometry in world space as (verts, faces), winding fixed for mirrored objects."""
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    mat = ev.matrix_world
    flip = mat.determinant() < 0
    verts = [mat @ v.co for v in me.vertices]
    faces = [list(p.vertices)[::-1] if flip else list(p.vertices) for p in me.polygons]
    ev.to_mesh_clear()
    return verts, faces


def joined(objs):
    verts, faces = [], []
    for obj in sorted(objs, key=lambda o: o.name):
        v, f = world_mesh(obj)
        offset = len(verts)
        verts += v
        faces += [[i + offset for i in face] for face in f]
    return verts, faces


# Where each bone sits, so later stages can find joints, hands, feet and head.
landmarks = {}
for o in skeletal + [j for j in joints if JOINT_BONES.search(base(j.name))]:
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    landmarks[o.name] = [[min(p[i] for p in pts) for i in range(3)], [max(p[i] for p in pts) for i in range(3)]]

built = []
for name, (extras, objs) in sorted(nodes.items()):
    built.append((name, extras, joined(objs)))
for o in sorted(skin, key=lambda o: o.name):
    built.append((f'skin__{o.name}', None, joined([o])))

# --- write a clean file -------------------------------------------------------

bpy.ops.wm.read_factory_settings(use_empty=True)
for name, extras, (verts, faces) in built:
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.validate()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    if extras:
        ob['extras'] = json.dumps(extras)
    bpy.context.scene.collection.objects.link(ob)

bpy.context.scene['landmarks'] = json.dumps(landmarks)
os.makedirs(os.path.dirname(out_path), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=out_path, compress=True)
print('EXTRACT nodes', len(nodes), 'skin pieces', len(skin),
      'tris', sum(len(p.vertices) - 2 for o in bpy.data.objects for p in o.data.polygons))
