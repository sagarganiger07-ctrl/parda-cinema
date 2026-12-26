"""Models the cinema seat and the recliner, exports GLBs. Seat faces +Y (Blender) = toward the screen."""
import bpy, math, os, sys
from mathutils import Vector
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "models")
LAYERS = {}

def mat(name, col, rough=.7):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough
    return m

def pad(name, size, loc, material, tilt=0, bevel=.03, seg=2, cuts=(3, 1, 4), shape=None):
    """Upholstered block: a subdivided box, optionally re-shaped, with rounded edges."""
    import bmesh
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for ax, n in enumerate(cuts):
        if n < 2: continue
        es = [e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co)[ax]) > .9 and
              abs((e.verts[0].co - e.verts[1].co).length - abs((e.verts[0].co - e.verts[1].co)[ax])) < 1e-4]
        bmesh.ops.subdivide_edges(bm, edges=es, cuts=n - 1, use_grid_fill=True)
    for v in bm.verts:
        u = v.co.copy()
        p = Vector((u.x * size[0], u.y * size[1], u.z * size[2]))
        if shape: p = Vector(shape(u, p))
        v.co = p
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    o.location = loc; o.rotation_euler.x = tilt
    b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(50)
    me.materials.append(material)
    for p in me.polygons: p.use_smooth = True
    return o

def cyl(name, r, h, loc, material, n=14, r2=None):
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r if r2 is None else r2, depth=h, location=loc)
    o = bpy.context.object; o.name = name; o.data.materials.append(material); return o

def seat(wide=False, lod=False):
    fab, trim, pl = mat('fabric', (.8, .8, .8), .85), mat('trim', (.28, .28, .3), .6), mat('plastic', (.03, .03, .035), .45)
    k = 1.42 if wide else 1.0
    seg = 1 if lod else 2; c = (2, 1, 3) if lod else (4, 1, 6)
    W = .47 * k
    # backrest: waisted, wraps forward at the edges, headrest roll at the top
    def back(u, p):
        s = abs(u.x) * 2; h = u.z + .5
        w = 1 - .10 * max(0, h - .72) * 3.2
        y = p.y + .05 * s * s * (1 if u.y > 0 else .7)
        y += (.035 * math.exp(-((h - .28) / .16) ** 2) + .05 * math.exp(-((h - .9) / .10) ** 2)) * (u.y > 0)
        return (p.x * w, y, p.z + (-.045 * s * s if h > .95 else 0))
    pad('back', (W, .11, .74 if not wide else .80), (0, -.23, .80 if not wide else .82), fab, tilt=math.radians(13 if not wide else 24), bevel=.035, seg=seg, cuts=c, shape=back)
    pad('shell', (W * .97, .03, .70), (0, -.312 if not wide else -.33, .77), pl, tilt=math.radians(13 if not wide else 24), bevel=.012, seg=1, cuts=(1, 1, 1))
    def cushion(u, p):
        s = abs(u.x) * 2
        return (p.x, p.y, p.z + (.028 * (1 - s * s) + (.02 if u.y > .3 else 0) - (.03 if u.y > .49 else 0)) * (u.z > 0))
    pad('cushion', (W, .50, .13), (0, .055, .43), fab, tilt=math.radians(4), bevel=.035, seg=seg, cuts=(c[0], 4 if not lod else 2, 1), shape=cushion)
    if wide:
        pad('foot', (W * .96, .42, .09), (0, .50, .36), fab, tilt=math.radians(-14), bevel=.03, seg=seg, cuts=(c[0], 2, 1))
    pad('underpan', (W * .9, .42, .10), (0, .03, .33), pl, bevel=.015, seg=1, cuts=(1, 1, 1))
    ax = W / 2 + (.05 if not wide else .075); aw = .075 if not wide else .13
    for sx in (-1, 1):
        pad('armtop', (aw, .44, .055), (sx * ax, .03, .645), trim, bevel=.02, seg=seg, cuts=(1, 1, 1))
        pad('armside', (aw * .55, .36, .60), (sx * ax, -.02, .33), pl, bevel=.012, seg=1, cuts=(1, 1, 1))
        if not lod: cyl('cup', .036 if not wide else .046, .012, (sx * ax, .19, .677), pl, 12)
    pad('base', (W * .5, .26, .28), (0, -.03, .14), pl, bevel=.01, seg=1, cuts=(1, 1, 1))

def finish(name):
    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
    bpy.ops.object.convert(target='MESH'); bpy.ops.object.join()
    o = bpy.context.object; o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # ambient occlusion straight into vertex colours: free contact shading in the browser
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 64
    if sc.world is None: sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = .35
    a = o.data.color_attributes.new('Color', 'BYTE_COLOR', 'CORNER'); o.data.color_attributes.active_color = a
    bpy.ops.mesh.primitive_plane_add(size=3); pl = bpy.context.object
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    bpy.data.objects.remove(pl)
    print('TRIS', name, sum(len(p.vertices) - 2 for p in o.data.polygons))
    return o

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name, kw in dict(seat={}, seat_low=dict(lod=True), recliner=dict(wide=True)).items():
        bpy.ops.wm.read_factory_settings(use_empty=True)
        seat(**kw); o = finish(name)
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name + '.glb'), use_selection=True, export_yup=True,
                                  export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_texcoords=False)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(os.path.abspath(__file__)), name + '.blend'), compress=True)
        # quick look
        sc = bpy.context.scene
        for loc, e in (((2, 2.5, 3), 150), ((-2, 1, 1.5), 50)):
            l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = 1.5
            lo = bpy.data.objects.new('l', l); lo.location = loc; sc.collection.objects.link(lo)
            lo.rotation_euler = (Vector((0, 0, .5)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
        cam.location = (1.5, 1.9, 1.5); cam.data.lens = 50
        cam.rotation_euler = (Vector((0, 0, .55)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.resolution_x = sc.render.resolution_y = 420; sc.cycles.samples = 24
        sc.render.filepath = os.path.join(sys.argv[-1], name + '.png'); bpy.ops.render.render(write_still=True)
