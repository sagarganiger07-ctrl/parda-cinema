"""Three original trailers. blender -b -P film.py -- <film> <outdir> <start> <end> [step]
Every loop is LEN frames; cameras drift, the last second dips to black so it repeats cleanly."""
import bpy, math, os, random, sys
from mathutils import Vector, noise
F, OUT, A, Z = sys.argv[sys.argv.index('--') + 1:][:4]; A, Z = int(A), int(Z)
STEP = int(sys.argv[-1]) if len(sys.argv[sys.argv.index('--') + 1:]) > 4 else 1
LEN = 240
HERE = os.path.dirname(os.path.abspath(__file__)); random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = 'BLENDER_EEVEE'; sc.frame_end = LEN
sc.render.resolution_x, sc.render.resolution_y = 1024, 436; sc.render.fps = 24
ee = sc.eevee; ee.taa_render_samples = 24
for k, v in dict(use_raytracing=False, volumetric_tile_size='8', volumetric_samples=48, use_volumetric_shadows=True, use_shadows=True).items():
    if hasattr(ee, k): setattr(ee, k, v)
sc.view_settings.view_transform = 'AgX'
try: sc.view_settings.look = 'AgX - Medium High Contrast'
except Exception: pass
sc.render.image_settings.file_format = 'PNG'
C = sc.collection

def node(nt, t, **inp):
    n = nt.nodes.new(t)
    for k, v in inp.items(): n.inputs[k.replace('_', ' ')].default_value = v
    return n
def mat(name, col, rough=.8, emit=0, metal=0, bump=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit: b.inputs['Emission Color'].default_value = (*col, 1); b.inputs['Emission Strength'].default_value = emit
    if bump:
        n = node(nt, 'ShaderNodeTexNoise', Scale=bump[0], Detail=6); bp = node(nt, 'ShaderNodeBump', Strength=bump[1])
        nt.links.new(n.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal'])
    return m
def sky(stops, strength=1):
    """vertical gradient world: stops = [(height -1..1, colour)]"""
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == 'BACKGROUND'); g = node(nt, 'ShaderNodeTexCoord'); s = node(nt, 'ShaderNodeSeparateXYZ')
    r = node(nt, 'ShaderNodeValToRGB'); mr = node(nt, 'ShaderNodeMapRange', From_Min=-1, From_Max=1)
    nt.links.new(g.outputs['Generated'], s.inputs[0]); nt.links.new(s.outputs[2], mr.inputs[0]); nt.links.new(mr.outputs[0], r.inputs[0]); nt.links.new(r.outputs[0], bg.inputs[0])
    e = r.color_ramp.elements
    while len(e) < len(stops): e.new(.5)
    for k, (h, c) in zip(e, stops): k.position = (h + 1) / 2; k.color = (*c, 1)
    bg.inputs[1].default_value = strength; return nt, bg, r
def obj(name, me, m=None, loc=(0, 0, 0), smooth=True):
    o = bpy.data.objects.new(name, me); C.objects.link(o); o.location = loc
    if m: me.materials.append(m)
    if smooth and hasattr(me, 'polygons'):
        for p in me.polygons: p.use_smooth = True
    return o
def field(name, fn, x0, x1, y0, y1, nx, ny, m):
    v = [(x, y, fn(x, y)) for j in range(ny + 1) for i in range(nx + 1) for x, y in [(x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny)]]
    f = [(a, a + 1, a + nx + 2, a + nx + 1) for j in range(ny) for i in range(nx) for a in [j * (nx + 1) + i]]
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); return obj(name, me, m)
def prim(op, m, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), smooth=False, **k):
    getattr(bpy.ops.mesh, op)(location=loc, rotation=rot, **k); o = bpy.context.object; o.scale = scale; o.data.materials.append(m)
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o
def light(t, loc, e, col, size=1, rot=None, target=None):
    l = bpy.data.lights.new('l', t); l.energy = e; l.color = col
    if t == 'SUN': l.angle = size
    elif t == 'AREA': l.size = size
    else: l.shadow_soft_size = size
    o = bpy.data.objects.new('l', l); o.location = loc; C.objects.link(o)
    if target: o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    elif rot: o.rotation_euler = rot
    return o
def camera(p0, p1, t0, t1, lens=35):
    c = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); C.objects.link(c); sc.camera = c; c.data.lens = lens; c.data.clip_end = 5000
    def upd(f):
        k = f / LEN; k = k * k * (3 - 2 * k) * .6 + k * .4
        p = Vector(p0).lerp(Vector(p1), k); t = Vector(t0).lerp(Vector(t1), k)
        c.location = p; c.rotation_euler = (t - p).to_track_quat('-Z', 'Y').to_euler()
    ANIM.append(upd); return c
def fog(dens, col, loc, scale, aniso=.4):
    m = bpy.data.materials.new('fog'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    o = node(nt, 'ShaderNodeOutputMaterial'); v = node(nt, 'ShaderNodeVolumePrincipled', Density=dens, Anisotropy=aniso); v.inputs['Color'].default_value = (*col, 1)
    nt.links.new(v.outputs[0], o.inputs['Volume']); prim('primitive_cube_add', m, loc, scale, size=2)
ANIM = []

def orbit():
    """MONSOON ORBIT: a fishing boat under a ringed planet"""
    nt, bg, r = sky([(-1, (.002, .01, .02)), (0.0, (.10, .30, .34)), (.12, (.03, .10, .16)), (.5, (.004, .01, .03)), (1, (.001, .002, .01))], 1)
    vor = node(nt, 'ShaderNodeTexVoronoi', Scale=170); lt = node(nt, 'ShaderNodeMapRange', From_Min=.0, From_Max=.07, To_Min=1.6, To_Max=0); add = node(nt, 'ShaderNodeMix'); add.data_type = 'RGBA'; add.blend_type = 'ADD'
    add.inputs[0].default_value = 1; tc = node(nt, 'ShaderNodeTexCoord'); nt.links.new(tc.outputs['Generated'], vor.inputs['Vector']); nt.links.new(vor.outputs['Distance'], lt.inputs[0])
    nt.links.new(r.outputs[0], add.inputs[6]); nt.links.new(lt.outputs[0], add.inputs[7]); nt.links.new(add.outputs[2], bg.inputs[0])
    sea = mat('sea', (.004, .02, .03), .13)
    o = field('sea', lambda x, y: 0, -160, 160, -14, 420, 220, 300, sea); base = [v.co.copy() for v in o.data.vertices]
    def waves(f):
        t = f / 24
        co = []
        for b in base:
            a = 1 / (1 + max(0, b.y) * .008)
            co += (b.x, b.y, a * (.22 * math.sin(b.x * .35 + b.y * .22 + t * 1.1) + .16 * math.sin(b.y * .62 - b.x * .12 - t * 1.5) + .11 * math.sin(b.x * .9 - b.y * .5 + t * 2.1) + .07 * math.sin(b.y * 1.7 + b.x * .8 + t * 2.6)))
        o.data.vertices.foreach_set('co', co); o.data.update()
    ANIM.append(waves)
    pm = mat('planet', (.8, .42, .24), .9, bump=(3, .3)); nt2 = pm.node_tree; b = next(n for n in nt2.nodes if n.type == 'BSDF_PRINCIPLED')
    tc = node(nt2, 'ShaderNodeTexCoord'); mp = node(nt2, 'ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.25, .25, 3.2); nz = node(nt2, 'ShaderNodeTexNoise', Scale=2.4, Detail=8, Distortion=.6); cr = node(nt2, 'ShaderNodeValToRGB')
    for a_, b_ in ((tc.outputs['Object'], mp.inputs[0]), (mp.outputs[0], nz.inputs['Vector']), (nz.outputs[0], cr.inputs[0]), (cr.outputs[0], b.inputs['Base Color'])): nt2.links.new(a_, b_)
    cr.color_ramp.elements[0].position = .3; cr.color_ramp.elements[0].color = (.30, .09, .07, 1); cr.color_ramp.elements[1].position = .7; cr.color_ramp.elements[1].color = (1, .72, .42, 1)
    pl = prim('primitive_uv_sphere_add', pm, (62, 520, 118), (105,) * 3, (.35, .3, 0), True, segments=96, ring_count=64)
    ring = mat('ring', (.95, .7, .5), .9); rb = next(n for n in ring.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); rb.inputs['Emission Color'].default_value = (1, .66, .42, 1); rb.inputs['Emission Strength'].default_value = .25
    for k in range(7):
        r0 = 138 + k * 11; w = random.uniform(3, 9); n = 180
        me = bpy.data.meshes.new('ring'); me.from_pydata([(rr * math.cos(i / n * 2 * math.pi), rr * math.sin(i / n * 2 * math.pi), 0) for rr in (r0, r0 + w) for i in range(n)], [], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)])
        q = obj('ring', me, ring, (62, 520, 118), False); q.rotation_euler = (.30, .42, 0)
    light('SUN', (0, 0, 0), 4.5, (1, .72, .5), .02, target=(1, .55, -.35))
    wood = mat('boat', (.05, .025, .015), .7); lamp = mat('lamp', (1, .45, .1), .5, 9); cloth = mat('cloth', (.05, .07, .08), .9)
    n, h = 24, 8; vs = []
    for i in range(n + 1):
        u = i / n * 2 - 1; w = .62 * (1 - abs(u) ** 2.6); lift = .55 * abs(u) ** 3
        for j in range(h + 1): a = j / h * math.pi; vs.append((u * 3.1, math.cos(a) * w, .5 + lift - math.sin(a) * .62 * (1 - .5 * abs(u) ** 2)))
    me = bpy.data.meshes.new('hull'); me.from_pydata(vs, [], [(a, a + 1, a + h + 2, a + h + 1) for i in range(n) for j in range(h) for a in [i * (h + 1) + j]])
    e = bpy.data.objects.new('rig', None); C.objects.link(e); hull = obj('hull', me, wood); parts = [hull]
    parts.append(prim('primitive_cylinder_add', wood, (2.0, 0, 1.6), (.035, .035, 1.2), (0, .12, 0))); parts.append(prim('primitive_uv_sphere_add', lamp, (2.2, 0, 2.6), (.13,) * 3, smooth=True))
    parts.append(prim('primitive_cone_add', cloth, (-1.0, 0, 1.0), (.34, .34, .62), smooth=True, radius2=.35)); parts.append(prim('primitive_uv_sphere_add', cloth, (-1.0, 0, 1.75), (.17,) * 3, smooth=True)); parts.append(prim('primitive_cone_add', wood, (-1.0, 0, 1.9), (.42, .42, .10)))
    parts.append(prim('primitive_cylinder_add', wood, (-1.6, .5, 1.0), (.025, .025, 1.5), (.75, .5, 0)))
    pt = light('POINT', (2.2, 0, 2.45), 420, (1, .55, .2), .12); parts.append(pt)
    for q in parts: q.parent = e
    e.location = (-3.2, 15, 0); e.rotation_euler.z = .35
    def bob(f): t = f / 24; e.location.z = .02 + .12 * math.sin(t * 1.3); e.rotation_euler.x = .05 * math.sin(t * 1.1 + 1); e.rotation_euler.y = .04 * math.sin(t * 1.5); e.location.x = -3.2 + t * .18
    ANIM.append(bob); camera((0, -3, 2.3), (1.6, 1.5, 1.7), (1, 40, 6.2), (2.5, 40, 7.6), 27)
    return 'Monsoon Orbit', (1, .9, .8), (0, 0)

def lamp():
    """THE LAST LAMPLIGHTER: a small figure lighting an endless arcade"""
    sky([(-1, (.004, .006, .014)), (0, (.02, .035, .07)), (1, (.01, .015, .04))], .7)
    stone = mat('stone', (.20, .19, .21), .85, bump=(5, .35)); wet = mat('wet', (.05, .05, .06), .22, bump=(9, .12)); dark = mat('dark', (.012, .012, .016), .9)
    prim('primitive_plane_add', wet, (0, 60, 0), (30, 90, 1), size=2)
    me = bpy.data.meshes.new('arch'); vs, fs = [], []; n = 20   # one bay of a pointed arcade, extruded
    prof = [(-1.5, 0)] + [(-1.5 + 0, 3.2)] + [(-1.5 + 3 * (i / n), 3.2 + 1.9 * math.sin(math.pi * i / n) ** .72) for i in range(1, n)] + [(1.5, 3.2), (1.5, 0)]
    m_ = len(prof)
    outer = [(-2.2, 0), (-2.2, 3.2)] + [(-2.2 + 4.4 * (i / n), 7.5) for i in range(1, n)] + [(2.2, 3.2), (2.2, 0)]
    for x in (0, .9): vs += [(x, p[0], p[1]) for p in prof] + [(x, p[0], p[1]) for p in outer]
    N = 2 * m_
    for i in range(m_ - 1): fs += [(i, i + 1, m_ + i + 1, m_ + i), (N + i, N + m_ + i, N + m_ + i + 1, N + i + 1), (i, N + i, N + i + 1, i + 1)]
    me.from_pydata(vs, [], fs); me.materials.append(stone)
    glow = mat('glow', (1, .36, .06), .5, 14); lamps = []
    for sx in (-1, 1):
        for k in range(16):
            o = bpy.data.objects.new('a', me); C.objects.link(o); o.location = (sx * 4.2 - (.9 if sx < 0 else 0), k * 4.4 + 2, 0)
        prim('primitive_cube_add', dark, (sx * 9, 36, 4), (.3, 40, 5), size=2)
    prim('primitive_cube_add', stone, (0, 36, 8), (10, 40, .5), size=2)
    for k in range(15):
        y = k * 4.4 + 4.2; sx = -1 if k % 2 else 1
        prim('primitive_cylinder_add', dark, (sx * 3.6, y, 6.4), (.02, .02, 1.3)); g = prim('primitive_uv_sphere_add', glow.copy(), (sx * 3.6, y, 5.0), (.17, .17, .24), smooth=True)
        prim('primitive_cone_add', dark, (sx * 3.6, y, 5.36), (.3, .3, .14)); g.visible_shadow = False; lamps.append((y, g, light('POINT', (sx * 3.3, y, 4.7), 0, (1, .5, .18), .18)))
    coat = mat('coat', (.03, .028, .035), .9); w = bpy.data.objects.new('walker', None); C.objects.link(w)
    fig = [prim('primitive_cone_add', coat, (0, 0, .82), (.36, .27, .82), smooth=True, radius2=.45), prim('primitive_uv_sphere_add', coat, (0, 0, 1.72), (.14, .15, .17), smooth=True), prim('primitive_cylinder_add', coat, (0, 0, 1.84), (.27, .27, .015)),
           prim('primitive_cylinder_add', coat, (0, 0, 1.97), (.14, .14, .13)), prim('primitive_cylinder_add', coat, (.42, .1, 2.2), (.018, .018, 1.5), (-.12, .14, 0)), prim('primitive_uv_sphere_add', glow, (.62, .28, 3.68), (.06,) * 3), light('POINT', (.62, .28, 3.45), 200, (1, .5, .18), .06),
           prim('primitive_cylinder_add', coat, (.24, .06, 1.35), (.055, .055, .27), (0, -1.0, 0))]
    for q in fig: q.parent = w
    def walk(f):
        t = f / 24; y = 11 + t * 2.0; w.location = (.3, y, .035 * abs(math.sin(t * 5))); w.rotation_euler.y = .03 * math.sin(t * 5)
        for ly, g, l in lamps:
            k = max(0, min(1, (y - ly + 1.2) / 1.6)); fl = 1 + .06 * math.sin(t * 17 + ly * 3) + .04 * math.sin(t * 29 + ly)
            l.data.energy = 620 * k * fl; b = next(n for n in g.data.materials[0].node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Emission Strength'].default_value = 14 * k * fl
    ANIM.append(walk); fog(.013, (.8, .84, 1), (0, 38, 4), (9, 44, 4.2)); light('AREA', (0, 74, 5), 3000, (.35, .5, 1), 7, target=(0, 0, 2))
    camera((-1.1, -.5, 1.0), (.5, 9.5, 1.5), (.2, 30, 3.0), (.0, 40, 3.1), 26)
    return 'The Last Lamplighter', (1, .86, .66), (0, 0)

def salt():
    """SALT AND THUNDER: the night mail crosses a white desert ahead of a storm"""
    nt, bg, r = sky([(-1, (.3, .12, .08)), (.0, (1.0, .42, .16)), (.10, (.75, .20, .16)), (.32, (.12, .07, .16)), (1, (.02, .02, .07))], 1.0)
    def h(x, y):
        d = min(1, abs(y - 34) / 16); return d * (2.6 * noise.noise(Vector((x * .035, y * .06, 1))) + 5.0 * max(0, (y - 60) / 60) * (.6 + noise.noise(Vector((x * .02, y * .02, 5)))) + .35 * math.sin(x * .5 + y * 1.1 + 3 * noise.noise(Vector((x * .05, y * .05, 9)))) * min(1, d * 1.5))
    sand = mat('sand', (.78, .52, .42), .95, bump=(2.5, .18)); field('dunes', h, -150, 190, -12, 230, 300, 240, sand)
    light('SUN', (0, 0, 0), 5, (1, .5, .24), .03, target=(-.75, -.75, -.17)); light('SUN', (0, 0, 0), .5, (.4, .5, 1), .3, target=(.4, .6, -.6))
    sun = mat('sun', (1, .5, .2), .5, 14); prim('primitive_uv_sphere_add', sun, (150, 560, 30), (24,) * 3, smooth=True)
    iron = mat('iron', (.02, .02, .025), .45, metal=.6); red = mat('red', (.35, .03, .025), .5); win = mat('win', (1, .5, .13), .5, 3.2)
    prim('primitive_cube_add', iron, (20, 34, .22), (170, .9, .1), size=2); tr = bpy.data.objects.new('train', None); C.objects.link(tr); parts = []
    def add(*a, **k): q = prim(*a, **k); parts.append(q); return q
    X = math.pi / 2
    add('primitive_cylinder_add', iron, (0, 0, 2.1), (.85, .85, 3.1), (0, X, 0), smooth=False); add('primitive_cube_add', iron, (-3.6, 0, 2.5), (1.1, 1.15, 1.5), size=2); add('primitive_cylinder_add', iron, (2.3, 0, 3.4), (.26, .26, .6)); add('primitive_uv_sphere_add', iron, (.6, 0, 2.95), (.45, .45, .5)); add('primitive_cube_add', red, (-.3, 0, 1.15), (4.2, 1.0, .16), size=2)
    add('primitive_uv_sphere_add', win, (3.2, 0, 2.5), (.22,) * 3); add('primitive_cube_add', win, (-3.6, -1.17, 3.0), (.5, .02, .4), size=2)
    for i in range(5): add('primitive_cylinder_add', iron, (-3.4 + i * 1.35, -1.0, .85), (.62, .62, .09), (X, 0, 0), vertices=24)
    for c in range(9):
        x = -9.6 - c * 9.3; add('primitive_cube_add', red, (x, 0, 2.35), (4.35, 1.2, 1.25), size=2); add('primitive_cube_add', iron, (x, 0, 3.72), (4.4, 1.1, .14), size=2); add('primitive_cube_add', iron, (x, 0, .85), (4.0, .9, .22), size=2)
        for k in range(7): add('primitive_cube_add', win, (x - 3.4 + k * 1.13, -1.215, 2.65), (.34, .02, .4), size=2)
    for q in parts: q.parent = tr
    puff = bpy.data.materials.new('puff'); puff.use_nodes = True; b = next(n for n in puff.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (.62, .5, .5, 1); b.inputs['Roughness'].default_value = 1
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, location=(0, 0, -50)); ico = bpy.context.object; ico.data.materials.append(puff)
    for v in ico.data.vertices: v.co *= 1 + .28 * noise.fractal(v.co * 1.8, 1, 2, 4)
    for p in ico.data.polygons: p.use_smooth = True
    puffs = []
    for i in range(70): o = bpy.data.objects.new('p', ico.data); C.objects.link(o); o.rotation_euler = [random.random() * 6 for _ in range(3)]; puffs.append((i, o, random.random()))
    vel = 11; X0 = -34
    def run(f):
        t = f / 24; tr.location = (X0 + vel * t, 34, .3); tr.location.z = .3 + .015 * math.sin(t * 22)
        for i, o, rr in puffs:
            age = ((t * 8 + i) % 70) / 8; born = t - age; s = .35 + age * .62 * (1 - .35 * min(1, age / 9)); s *= max(0, 1 - (age / 8.75) ** 4)
            o.location = (X0 + 2.3 + vel * born, 34 + .25 * age * (rr - .2) * 2, 4.4 + 1.5 * age ** .72 + rr * .4); o.scale = (s * 1.15, s, s * .85); o.rotation_euler.y = rr * 6 + age * .4
    ANIM.append(run)
    bolt = mat('bolt', (.75, .8, 1), .5, 60); flash = light('SUN', (0, 0, 0), 0, (.6, .7, 1), .1, target=(.2, -.9, -.4)); bolts = []
    for k, (bx, fr) in enumerate(((-120, 66), (-60, 122), (-150, 160))):
        cu = bpy.data.curves.new('b', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = .55; x, z = bx, 190
        def branch(x, z, dz, m, w):
            sp = cu.splines.new('POLY'); pts = [(x, 420, z)]
            for i in range(m):
                z -= dz * random.uniform(.6, 1.4); x += random.uniform(-9, 9); pts.append((x, 420, z))
                if w and random.random() < .22: branch(x, z, dz * .6, 6, False)
            sp.points.add(len(pts) - 1)
            for q, p in zip(sp.points, pts): q.co = (*p, 1); q.radius = 1 if w else .4
        branch(x, z, 9, 20, True); o = bpy.data.objects.new('b', cu); C.objects.link(o); cu.materials.append(bolt); bolts.append((fr, o))
    def storm(f):
        e = 0
        for fr, o in bolts: on = f - fr in (0, 1, 4, 5, 6); o.hide_render = not on; e = max(e, 3.0 if on else 0)
        flash.data.energy = e; bg.inputs[1].default_value = 1 + e * .25
    ANIM.append(storm); camera((-8, -2, 2.6), (20, 1, 3.4), (-10, 34, 6.5), (34, 34, 7.5), 29)
    return 'Salt and Thunder', (1, .93, .86), (0, 0)

title, col, _ = dict(orbit=orbit, lamp=lamp, salt=salt)[F]()
# title card: set in the site's own typeface, fades up over the last third
fp = os.path.join(HERE, 'title.ttf'); cu = bpy.data.curves.new('T', 'FONT'); cu.body = title
if os.path.exists(fp): cu.font = bpy.data.fonts.load(fp)
cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.size = 1
tm = bpy.data.materials.new('T'); tm.use_nodes = True; nt = tm.node_tree; nt.nodes.clear(); em = node(nt, 'ShaderNodeEmission', Strength=2.2); em.inputs[0].default_value = (*col, 1); tp = node(nt, 'ShaderNodeBsdfTransparent'); mx = node(nt, 'ShaderNodeMixShader'); ou = node(nt, 'ShaderNodeOutputMaterial')
nt.links.new(tp.outputs[0], mx.inputs[1]); nt.links.new(em.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], ou.inputs[0])
if hasattr(tm, 'surface_render_method'): tm.surface_render_method = 'BLENDED'
cu.materials.append(tm); T = bpy.data.objects.new('T', cu); C.objects.link(T); T.parent = sc.camera; T.location = (0, -.0, -1.0); T.visible_shadow = False
bpy.context.view_layer.update(); wd = 36 / sc.camera.data.lens * .72; s = wd / T.dimensions.x if T.dimensions.x else .1; T.scale = (s, s, s); sc.camera.data.clip_start = .05
for f in range(A, Z, STEP):
    for a in ANIM: a(f)
    k = max(0, min(1, (f - 150) / 24)); mx.inputs[0].default_value = k; T.hide_render = k == 0
    sc.frame_set(0); [a(f) for a in ANIM]
    sc.render.filepath = os.path.join(OUT, f'{F}_{f:04d}.png'); bpy.ops.render.render(write_still=True)
print('DONE', F, A, Z)
