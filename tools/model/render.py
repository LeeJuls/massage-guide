"""Matte grey preview renders of a .blend, for judging the model while building it.

  blender -b <file.blend> --python render.py -- <out.png> [--show REGEX] [--hide REGEX]
          [--views front,back,side,three,sole,head,upperback] [--size 900] [--tint REGEX]

Input axes are Blender's: the body faces -Y and Z is up.
"""
import math
import os
import re
import sys

import bpy
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
out = argv[0]
opts = dict(zip(argv[1::2], argv[2::2]))
show = re.compile(opts.get('--show', '.'))
hide = re.compile(opts['--hide']) if '--hide' in opts else None
tint = re.compile(opts['--tint']) if '--tint' in opts else None
views = opts.get('--views', 'front,back,side,three').split(',')
size = int(opts.get('--size', 900))

scene = bpy.context.scene
for o in scene.objects:
    if o.type != 'MESH':
        continue
    visible = bool(show.search(o.name)) and not (hide and hide.search(o.name))
    o.hide_render = not visible
    o.hide_viewport = not visible
    o.color = (0.23, 0.42, 0.75, 1) if tint and tint.search(o.name) else (0.62, 0.62, 0.63, 1)

scene.render.engine = 'BLENDER_WORKBENCH'
shading = scene.display.shading
shading.light = 'STUDIO'
shading.color_type = 'OBJECT'
shading.show_cavity = False
shading.show_shadows = False
shading.show_specular_highlight = False
scene.display.render_aa = '8'
world = bpy.data.worlds.new('w') if scene.world is None else scene.world
scene.world = world
world.color = (0.045, 0.047, 0.05)
scene.render.film_transparent = False
scene.view_settings.view_transform = 'Standard'

cam_data = bpy.data.cameras.new('cam')
cam_data.type = 'ORTHO'
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

# name -> (direction the camera looks from, target, ortho height, width/height, up)
VIEWS = {
    'front': ((0, -1, 0), (0, 0, 0.86), 1.82, 0.52),
    'back': ((0, 1, 0), (0, 0, 0.86), 1.82, 0.52),
    'side': ((1, 0, 0), (0, 0, 0.86), 1.82, 0.40),
    'three': ((0.6, -0.8, 0.08), (0, 0, 0.86), 1.82, 0.50),
    'threeback': ((-0.6, 0.8, 0.08), (0, 0, 0.86), 1.82, 0.50),
    'head': ((0.45, -0.89, 0.02), (0, -0.02, 1.57), 0.40, 0.80),
    'headfront': ((0, -1, 0), (0, -0.02, 1.57), 0.40, 0.80),
    'headback': ((0, 1, 0), (0, 0, 1.55), 0.40, 0.80),
    'upperback': ((0, 1, 0), (0, 0, 1.26), 0.62, 0.90),
    'torso': ((0, -1, 0), (0, 0, 1.22), 0.66, 0.90),
    'hips': ((0, -1, 0), (0, 0, 0.88), 0.50, 0.90),
    'hipsback': ((0, 1, 0), (0, 0, 0.86), 0.50, 0.90),
    'legs': ((0, -1, 0), (0, 0, 0.42), 0.90, 0.56),
    'legsback': ((0, 1, 0), (0, 0, 0.42), 0.90, 0.56),
    'hand': ((0.25, -1, 0), (0.33, 0, 0.83), 0.28, 0.80),
    'handback': ((-0.25, 1, 0), (0.33, 0, 0.83), 0.28, 0.80),
    'foot': ((0.5, -0.8, 0.45), (0.1, 0, 0.06), 0.34, 1.1),
    'sole': ((0, 0, -1), (0, 0.0, 0.03), 0.40, 0.90),
}

tmp = out + '.view.png'
tiles = []
for name in views:
    direction, target, height, aspect = VIEWS[name]
    d = Vector(direction).normalized()
    cam.location = Vector(target) + d * 4
    if name == 'sole':
        cam.rotation_euler = (math.pi, 0, 0)
    else:
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    scene.render.resolution_y = size
    scene.render.resolution_x = int(size * aspect)
    cam_data.ortho_scale = height * max(1.0, aspect)
    scene.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp, check_existing=False)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    tiles.append(px.reshape(h, w, 4).copy())
    bpy.data.images.remove(img)

sheet = np.concatenate(tiles, axis=1)
h, w = sheet.shape[:2]
res = bpy.data.images.new('sheet', w, h, alpha=True)
res.pixels.foreach_set(sheet.ravel())
res.filepath_raw = out
res.file_format = 'PNG'
os.makedirs(os.path.dirname(out), exist_ok=True)
res.save()
os.remove(tmp)
print('RENDERED', out, w, h)
