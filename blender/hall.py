"""Builds one hall (python: blender -b -P hall.py -- smg|prism|grand <mode> <outdir>)
modes: build = model, unwrap, export GLB, save .blend;  bake:<group> = one light group -> PNG;  look = preview render
Site coordinates (x right, y up, z away from the screen) are used throughout; P() converts to Blender."""
import bpy, bmesh, json, math, os, random, sys
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index('--') + 1:]
HALL, MODE, TMP = argv[0], argv[1], argv[2]
L = json.load(open(os.path.join(HERE, 'layout.json')))[HALL]
MODELS = os.path.join(HERE, '..', 'public', 'models')
BLEND = os.path.join(HERE, HALL + '.blend')
P = lambda x, y, z: Vector((x, -z, y))
random.seed(7)
W2, D, H = L['width'] / 2, L['depth'], L['height']
SC = L['screen']

# albedo is linear; the site uses the same values (stored in the GLB)
MATS = dict(wall=(.05, .055, .075), prism=(.17, .2, .25), floor=(.05, .05, .065), ceil=(.075, .08, .1), black=(.006, .006, .008),
            wood=(.36, .17, .075), woodDark=(.17, .075, .035), curtain=(.42, .018, .022), stage=(.46, .28, .13), brass=(.6, .4, .16),
            plaster=(.3, .24, .19), fin=(.30, .165, .085), night=(.03, .032, .05), portal=(.045, .04, .045), carpet=(.13, .035, .03))
EMIT = dict(neon=(1, 1, 1), down=(1, .9, .75), step=(1, .85, .65), sconce=(1, .7, .38), cove=(1, .74, .42), exit=(.1, 1, .45), star=(1, 1, 1))
UVS = dict(wood=2.4, woodDark=2.4, stage=2.4, floor=2.0, carpet=2.0)   # metres per texture repeat


class Mesh:
    def __init__(s): s.v, s.f, s.m, s.smooth, s.names = [], [], [], [], []
    def idx(s, name):
        if name not in s.names: s.names.append(name)
        return s.names.index(name)
    def poly(s, pts, m, smooth=False):
        b = len(s.v); s.v += [P(*p) for p in pts]; s.f.append(list(range(b, b + len(pts)))); s.m.append(s.idx(m)); s.smooth.append(smooth)
    def box(s, c, size, m, ry=0, skip=()):
        """axis box; skip: subset of '-x +x -y +y -z +z' faces that nobody can see"""
        x, y, z = (k / 2 for k in size); cr, sr = math.cos(ry), math.sin(ry)
        def q(a, b_, c_): return (c[0] + a * cr + c_ * sr, c[1] + b_, c[2] - a * sr + c_ * cr)
        F = {'+z': [(-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)], '-z': [(x, -y, -z), (-x, -y, -z), (-x, y, -z), (x, y, -z)],
             '+x': [(x, -y, z), (x, -y, -z), (x, y, -z), (x, y, z)], '-x': [(-x, -y, -z), (-x, -y, z), (-x, y, z), (-x, y, -z)],
             '+y': [(-x, y, z), (x, y, z), (x, y, -z), (-x, y, -z)], '-y': [(-x, -y, -z), (x, -y, -z), (x, -y, z), (-x, -y, z)]}
        for k, f in F.items():
            if k not in skip: s.poly([q(*p) for p in f], m)
    def grid(s, fn, nu, nv, m, smooth=True, flip=False):
        """surface fn(u,v) with shared vertices"""
        b = len(s.v)
        for j in range(nv + 1):
            for i in range(nu + 1): s.v.append(P(*fn(i / nu, j / nv)))
        for j in range(nv):
            for i in range(nu):
                a = b + j * (nu + 1) + i; q = [a, a + 1, a + nu + 2, a + nu + 1]
                s.f.append(q[::-1] if flip else q); s.m.append(s.idx(m)); s.smooth.append(smooth)
    def make(s, name, table, emissive=False):
        me = bpy.data.meshes.new(name); me.from_pydata(s.v, [], s.f); me.update()
        for i, p in enumerate(me.polygons): p.material_index = s.m[i]; p.use_smooth = s.smooth[i]
        for n in s.names:
            m = bpy.data.materials.new(n); m.use_nodes = True; nt = m.node_tree
            b = next(k for k in nt.nodes if k.type == 'BSDF_PRINCIPLED')
            b.inputs['Base Color'].default_value = (*table[n], 1); b.inputs['Roughness'].default_value = .8
            if emissive: b.inputs['Emission Color'].default_value = (*table[n], 1); b.inputs['Emission Strength'].default_value = 1
            me.materials.append(m)
        uv = me.uv_layers.new(name='UVMap')
        for p in me.polygons:
            n = p.normal; k = UVS.get(s.names[p.material_index], 2)
            for li in p.loop_indices:
                x, y, z = me.vertices[me.loops[li].vertex_index].co
                uv.data[li].uv = (x / k, y / k) if abs(n.z) > .7 else ((y / k, z / k) if abs(n.x) > abs(n.y) else (x / k, z / k))
        o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o


def strip(e, a, b, w, m, up):
    """thin glowing bar from a to b, standing proud of the surface along `up`"""
    a, b, up = Vector(a), Vector(b), Vector(up).normalized(); d = (b - a).normalized(); s = d.cross(up).normalized() * w / 2; t = up * w * .8
    q = [a - s, a + s, b + s, b - s]
    e.poly([tuple(p + t) for p in q], m)
    e.poly([tuple(p) for p in (q[1], q[1] + t, q[2] + t, q[2])][::-1], m); e.poly([tuple(p) for p in (q[0], q[3], q[3] + t, q[0] + t)][::-1], m)


def floor_y(z):
    y = 0
    for r in L['rows']:
        if not r.get('upper') and z > r['z'] - r['depth'] * .5: y = r['y']
    return y


def prism(a, e):
    a.box((0, -.1, D / 2), (2 * W2, .2, D), 'floor', skip=('-x', '+x', '-y', '-z', '+z'))
    prev = 0
    for r in L['rows']:
        z0 = r['z'] - .62; last = r is L['rows'][-1]; z1 = D if last else z0 + 1.3
        if r['y'] > 0:
            a.poly([(-W2, prev, z0), (W2, prev, z0), (W2, r['y'], z0), (-W2, r['y'], z0)][::-1], 'floor')
            a.poly([(-W2, r['y'], z0), (-W2, r['y'], z1), (W2, r['y'], z1), (W2, r['y'], z0)], 'floor')
            for sx in (-1, 1):   # aisle nosing lights and half steps
                cx = sx * (9 * .66 + .65)
                a.box((cx, (prev + r['y']) / 2 - .02, z0 - .16), (1.15, (r['y'] - prev) + .0, .32), 'floor', skip=('+z', '-y'))
                e.box((cx, r['y'] + .012, z0 + .03), (1.05, .02, .035), 'step', skip=('-y',))
        prev = r['y']
    # flat backing walls, ceiling, screen wall
    for sx in (-1, 1):
        q = [(sx * W2, 0, 0), (sx * W2, 0, D), (sx * W2, H, D), (sx * W2, H, 0)]; a.poly(q if sx > 0 else q[::-1], 'wall')
    a.poly([(-W2, 0, D), (-W2, H, D), (W2, H, D), (W2, 0, D)], 'wall')
    a.poly([(-W2, 0, 0), (W2, 0, 0), (W2, H, 0), (-W2, H, 0)], 'black')
    a.poly([(-W2, H, 0), (W2, H, 0), (W2, H, D), (-W2, H, D)], 'ceil')
    a.box((0, .35, .9), (2 * W2, .7, 1.8), 'black', skip=('-x', '+x', '-y', '-z'))
    e.box((0, .03, 1.86), (2 * W2 - 3, .03, .03), 'neon', skip=('-y',))
    # coffered ceiling
    nx, nz = 10, 12
    for i in range(1, nx): a.box((-W2 + i * 2 * W2 / nx, H - .11, D / 2), (.09, .22, D), 'ceil', skip=('+y', '-z', '+z'))
    for j in range(1, nz): a.box((0, H - .09, j * D / nz), (2 * W2, .18, .09), 'ceil', skip=('+y', '-x', '+x'))
    for i in range(nx):
        for j in range(nz):
            if (i + j) % 2 and 0 < j: e.box((-W2 + (i + .5) * 2 * W2 / nx, H - .03, (j + .5) * D / nz), (.17, .05, .17), 'down', skip=('+y',))
    # faceted walls: a triangular grid of leaning pyramids, every other one crowned by a glowing Y
    S = 2.3; T = S * math.sqrt(3) / 2
    for sx in (-1, 1):
        for j in range(5):
            y0 = H - .25 - (j + 1) * T
            for i in range(-1, 27):
                z = .9 + i * S / 2; down = (i + j) % 2 == 0
                tri = [(z, y0 + T), (z + S, y0 + T), (z + S / 2, y0)] if down else [(z, y0), (z + S / 2, y0 + T), (z + S, y0)]
                zs, ys = [p[0] for p in tri], [p[1] for p in tri]
                if min(zs) < 1.2 or max(zs) > D - .3: continue
                if min(ys) < floor_y(sum(zs) / 3 + .6) + 1.25: continue
                d = random.uniform(.55, .95) if down else random.uniform(.25, .6)
                ap = (sum(zs) / 3 + random.uniform(-.16, .16), sum(ys) / 3 + random.uniform(-.12, .12))
                A = (sx * (W2 - d), ap[1], ap[0]); B = [(sx * (W2 - .02), p[1], p[0]) for p in tri]
                for k in range(3):
                    f = [B[k], B[(k + 1) % 3], A]
                    n = (Vector(f[1]) - Vector(f[0])).cross(Vector(f[2]) - Vector(f[0]))
                    a.poly(f if n.x * sx < 0 else f[::-1], 'prism')
                if down:
                    for b in B:
                        q = Vector(A).lerp(Vector(b), .74); strip(e, A, tuple(q), .05, 'neon', (-sx, 0, 0))
    # projection booth
    a.box((0, H - 2.3, D - .35), (6, 1.9, .7), 'black', skip=('+z',))
    for x in (-.7, .7): e.box((x, H - 2.2, D - .72), (.42, .3, .04), 'down', skip=('+z',))


def grand(a, e):
    cz = L['curveZ']
    arc = lambda R, x: cz + math.sqrt(R * R - x * x)
    N = 36
    def sheet(R0, R1, y0, y1, m, hw=W2, flip=False):
        """curved band between radii R0..R1 spanning the hall width"""
        a.grid(lambda u, v: ((u * 2 - 1) * hw, y0 + (y1 - y0) * v, arc(R0 + (R1 - R0) * v, (u * 2 - 1) * hw)), N, 1, m, flip=not flip)
    stalls = [r for r in L['rows'] if not r.get('upper')]; bal = [r for r in L['rows'] if r.get('upper')]
    a.poly([(-W2, 0, 0), (-W2, 0, 12), (W2, 0, 12), (W2, 0, 0)], 'carpet')
    prev = 0
    for i, r in enumerate(stalls):
        R0 = r['z'] - cz - .56; R1 = (stalls[i + 1]['z'] - cz - .56) if i + 1 < len(stalls) else D - cz + 8
        if r['y'] > prev: sheet(R0, R0, prev, r['y'], 'carpet')
        if i + 1 < len(stalls): sheet(R0, R1, r['y'], r['y'], 'carpet')
        else: a.grid(lambda u, v: ((u * 2 - 1) * W2, r['y'], arc(R0, (u * 2 - 1) * W2) * (1 - v) + D * v), N, 1, 'carpet', flip=True)
        half = r['blocks'][1] * r['pitch'] / 2 + r['aisle'] / 2
        if i:
            for sx in (-1, 1):
                t = half / (R0 + .56); x, z = R0 * math.sin(t) * sx, cz + R0 * math.cos(t)
                e.box((x, r['y'] + .012, z + .05), (1.05, .02, .035), 'step', ry=t * sx, skip=('-y',))
        prev = r['y']
    ytop = prev
    # side walls: tall teak panels, each turned slightly so they rake the light
    n = 9; pw = (D - 3.6) / n
    for sx in (-1, 1):
        for k in range(n):
            z0 = 3.6 + k * pw; z1 = z0 + pw; d0, d1 = .75, .18
            m = 'wood' if k % 2 else 'woodDark'
            q = [(sx * (W2 - d0), 0, z0), (sx * (W2 - d1), 0, z1), (sx * (W2 - d1), H, z1), (sx * (W2 - d0), H, z0)]
            a.poly(q if sx > 0 else q[::-1], m)
            q = [(sx * W2, 0, z0), (sx * (W2 - d0), 0, z0), (sx * (W2 - d0), H, z0), (sx * W2, H, z0)]
            a.poly(q if sx > 0 else q[::-1], 'woodDark')
            at = lambda f, y, out=0: (sx * (W2 - (d0 + (d1 - d0) * f) - out), y, z0 + (z1 - z0) * f)
            for f in (.33, .66): strip(a, at(f, .2), at(f, H - .2), .03, 'brass', (-sx, 0, 0))
            for y in (4.6, 9.4): strip(a, at(.02, y), at(.98, y), .07, 'brass', (-sx, 0, 0))
            if k in (1, 3, 5) :
                c = at(.5, 4.9 if k < 5 else 9.7, .14)
                a.box(c, (.16, .7, .34), 'brass'); e.box((c[0] - sx * .02, c[1], c[2]), (.15, .5, .24), 'sconce')
        e.box((sx * (W2 - .72), 2.9, 5.1), (.06, .3, .75), 'exit')
    a.poly([(-W2, 0, D), (-W2, H, D), (W2, H, D), (W2, 0, D)], 'woodDark')
    # proscenium: black box behind the picture, teak stage lip
    a.poly([(-W2, 0, 0), (W2, 0, 0), (W2, H, 0), (-W2, H, 0)], 'black')
    for sx in (-1, 1):
        q = [(sx * W2, 0, 0), (sx * W2, 0, 3.7), (sx * W2, H, 3.7), (sx * W2, H, 0)]; a.poly(q if sx > 0 else q[::-1], 'black')
    a.box((0, .5, 1.95), (2 * W2, 1, 3.9), 'stage', skip=('-x', '+x', '-y', '-z'))
    a.box((0, 1.02, 3.92), (2 * W2, .07, .1), 'brass', skip=('-x', '+x')); e.box((0, .9, 3.98), (2 * W2 - 1.4, .035, .03), 'cove', skip=('-z',))
    # drapes: real folds, gathered toward the floor
    def drape(x0, x1, y0, y1, z, folds, amp, hem=0):
        def fn(u, v):
            x = x0 + (x1 - x0) * u; ph = u * folds * 2 * math.pi
            return (x + .05 * math.sin(ph * 2), y0 + (y1 - y0) * v - hem * abs(math.sin(u * math.pi * 7)) * (1 - v), z + amp * math.sin(ph) + amp * .35 * math.sin(ph * 2.3 + 1.1) * (1.2 - v))
        a.grid(fn, folds * 8, 6, 'curtain')
    sw = SC['w'] / 2
    drape(-W2 + .1, -sw - .15, 1.0, H, 2.3, 13, .17); drape(sw + .15, W2 - .1, 1.0, H, 2.3, 13, .17)
    drape(-W2, W2, SC['y'] + SC['h'] / 2 + .55, H, 2.85, 46, .15, hem=.55)
    # ceiling: stepped waves with warm coves
    nb = 6; bw = (D - 3) / nb
    for k in range(nb):
        z0 = 3 + k * bw; z1 = z0 + bw; y0 = H - .1 - .55 * (k % 2) ; y1 = y0 - .45
        a.grid(lambda u, v: ((u * 2 - 1) * W2, y0 + (y1 - y0) * (v ** 2), z0 + (z1 - z0) * v), 1, 6, 'plaster')
        a.poly([(-W2, y1, z1), (W2, y1, z1), (W2, H, z1), (-W2, H, z1)][::-1], 'plaster')
        e.box((0, y1 + .1, z1 + .06), (2 * W2 - 2, .05, .05), 'cove', skip=('-z',))
        for x in range(-4, 5):
            if (x + k) % 2: e.box((x * 3, y0 - .13, z0 + bw * .5), (.15, .05, .15), 'down', skip=('+y',))
    a.poly([(-W2, H, 0), (W2, H, 0), (W2, H, 3.1), (-W2, H, 3.1)], 'black')
    # balcony
    b0 = bal[0]; Rf = b0['z'] - cz - .95; top = b0['y']; hw = W2 - .15
    prev = top
    for i, r in enumerate(bal):
        R0 = Rf if i == 0 else r['z'] - cz - .56; R1 = (bal[i + 1]['z'] - cz - .56) if i + 1 < len(bal) else 0
        if i: sheet(R0, R0, prev, r['y'], 'carpet')
        if R1: sheet(R0, R1, r['y'], r['y'], 'carpet')
        else: a.grid(lambda u, v: ((u * 2 - 1) * W2, r['y'], min(D, arc(R0, (u * 2 - 1) * W2)) * (1 - v) + D * v), N, 1, 'carpet', flip=True)
        half = r['blocks'][1] * r['pitch'] / 2 + r['aisle'] / 2
        if i:
            for sx in (-1, 1):
                t = half / (R0 + .56); e.box((R0 * math.sin(t) * sx, r['y'] + .012, cz + R0 * math.cos(t) + .05), (1.05, .02, .035), 'step', ry=t * sx, skip=('-y',))
        prev = r['y']
    sheet(Rf - .1, Rf - .1, top - .95, top + .55, 'wood', hw); sheet(Rf + .02, Rf + .02, top, top + .55, 'wood', hw, flip=True)
    sheet(Rf - .16, Rf + .08, top + .55, top + .56, 'brass', hw); sheet(Rf - .16, Rf - .16, top + .47, top + .55, 'brass', hw)
    sheet(Rf - .15, Rf - .15, top - .95, top - .86, 'brass', hw)
    a.grid(lambda u, v: ((u * 2 - 1) * W2, top - .95 + .25 * v, arc(Rf - .1, (u * 2 - 1) * W2) * (1 - v) + D * v), N, 2, 'plaster')
    for k in range(-7, 8):       # raised panels on the balcony front
        t = k * .052; R = Rf - .115
        a.box((R * math.sin(t), top - .2, cz + R * math.cos(t)), (1.35, .75, .05), 'woodDark', ry=t, skip=('+z',))
    for k in range(-6, 7):
        t = k * .06; R = Rf + 1.6; e.box((R * math.sin(t), top - .93, cz + R * math.cos(t)), (.16, .05, .16), 'down', skip=('+y',))
    a.box((0, H - 1.9, D - .3), (5, 1.2, .6), 'black', skip=('+z',))
    for x in (-.7, .7): e.box((x, H - 1.85, D - .62), (.42, .3, .04), 'down', skip=('+z',))


def smg(a, e):
    """giant screen in a stepped portal, bronze fins cut into a wave, light ribbons running behind them, a ceiling of stars"""
    cz = L['curveZ']; N = 36; R = L['rows']
    arc = lambda r_, x: cz + math.sqrt(r_ * r_ - x * x)
    vault = lambda x: H - 1.2 * (x / W2) ** 2
    def sheet(R0, R1, y0, y1, m):
        a.grid(lambda u, v: ((u * 2 - 1) * W2, y0 + (y1 - y0) * v, arc(R0 + (R1 - R0) * v, (u * 2 - 1) * W2)), N, 1, m, flip=True)
    a.poly([(-W2, 0, 0), (-W2, 0, 12), (W2, 0, 12), (W2, 0, 0)], 'carpet'); prev = 0
    for i, r in enumerate(R):
        back = .8 if r['type'] == 'recliner' else .6
        R0 = r['z'] - cz - back; nxt = R[i + 1] if i + 1 < len(R) else None
        if r['y'] > prev: sheet(R0, R0, prev, r['y'], 'carpet')
        if nxt: sheet(R0, nxt['z'] - cz - (.8 if nxt['type'] == 'recliner' else .6), r['y'], r['y'], 'carpet')
        else: a.grid(lambda u, v: ((u * 2 - 1) * W2, r['y'], arc(R0, (u * 2 - 1) * W2) * (1 - v) + D * v), N, 1, 'carpet', flip=True)
        half = r['blocks'][1] * r['pitch'] / 2 + r['aisle'] / 2
        if i:
            for sx in (-1, 1):
                t = half / (R0 + back); x, z = R0 * math.sin(t) * sx, cz + R0 * math.cos(t)
                a.box((x, (prev + r['y']) / 2 - .02, z - .17), (1.2, r['y'] - prev, .34), 'carpet', ry=t * sx, skip=('+z', '-y'))
                e.box((x, r['y'] + .012, z + .04), (1.1, .02, .035), 'step', ry=t * sx, skip=('-y',))
        prev = r['y']
    # shell
    for sx in (-1, 1):
        q = [(sx * W2, 0, 0), (sx * W2, 0, D), (sx * W2, H - 1.1, D), (sx * W2, H - 1.1, 0)]; a.poly(q if sx > 0 else q[::-1], 'night')
    a.poly([(-W2, 0, D), (-W2, H, D), (W2, H, D), (W2, 0, D)], 'night')
    a.poly([(-W2, 0, 0), (W2, 0, 0), (W2, H, 0), (-W2, H, 0)], 'black')
    a.grid(lambda u, v: ((u * 2 - 1) * W2, vault((u * 2 - 1) * W2), D * v), 18, 8, 'night', flip=False)
    # portal: three frames stepping out from the picture, each edged with light
    hw = [SC['w'] / 2 + .2, SC['w'] / 2 + .85, SC['w'] / 2 + 1.5, W2]; tp = [SC['y'] + SC['h'] / 2 + .2, SC['y'] + SC['h'] / 2 + .85, SC['y'] + SC['h'] / 2 + 1.5, H]; zs = [0, 1.5, 2.3, 3.1]
    for k in range(3):
        z0, z1, w, t, w2, t2 = zs[k], zs[k + 1], hw[k], tp[k], hw[k + 1], tp[k + 1]
        for sx in (-1, 1):
            q = [(sx * w, 0, z0), (sx * w, 0, z1), (sx * w, t, z1), (sx * w, t, z0)]; a.poly(q if sx > 0 else q[::-1], 'portal')
            q = [(sx * w, 0, z1), (sx * w2, 0, z1), (sx * w2, t2, z1), (sx * w, t, z1)]; a.poly(q if sx > 0 else q[::-1], 'portal')
            strip(e, (sx * (w + .07), .75, z1), (sx * (w + .07), t + .07, z1), .055, 'neon', (0, 0, 1))
        a.poly([(-w, t, z0), (w, t, z0), (w, t, z1), (-w, t, z1)], 'portal')
        a.poly([(-w, t, z1), (w, t, z1), (w2, t2, z1), (-w2, t2, z1)], 'portal')
        strip(e, (-w - .1, t + .07, z1), (w + .1, t + .07, z1), .055, 'neon', (0, 0, 1))
    a.box((0, .35, 2.2), (2 * W2, .7, 4.4), 'portal', skip=('-x', '+x', '-y', '-z')); e.box((0, .1, 4.42), (2 * W2 - 2.4, .04, .03), 'neon', skip=('-z',))
    # fins: each one is cut to a travelling wave, so the wall ripples as you move past it
    depth = lambda z, y: .62 + .36 * math.sin(z * .42 + y * .38) + .12 * math.sin(z * .9 - y * .55)
    SEG = 11; z = 3.9; T = .13
    while z < D - .4:
        y0 = max(0, floor_y(z - 1.5) - .1); y1 = vault(W2 - .5) + .04
        ys = [y0 + (y1 - y0) * j / SEG for j in range(SEG + 1)]
        for sx in (-1, 1):
            for sz, f in ((-1, sx > 0), (1, sx < 0)):
                a.grid(lambda u, v: (sx * (W2 - depth(z, y0 + (y1 - y0) * v) * u), y0 + (y1 - y0) * v, z + sz * T / 2), 1, SEG, 'fin', smooth=False, flip=not f)
            a.grid(lambda u, v: (sx * (W2 - depth(z, y0 + (y1 - y0) * v)), y0 + (y1 - y0) * v, z + (u - .5) * T), 1, SEG, 'fin', smooth=True, flip=sx < 0)
        z += .86
    # ribbons of light on the wall behind the fins
    for b, amp, ph, wd in ((3.6, 1.0, .2, .15), (6.6, 1.3, 1.5, .2), (9.9, 1.0, 2.7, .15)):
        pts = [(3.3 + k * .43, b + amp * math.sin((3.3 + k * .43) * .27 + ph) + .045 * (3.3 + k * .43)) for k in range(int((D - 3.6) / .43))]
        for sx in (-1, 1):
            for (za, ya), (zb, yb) in zip(pts, pts[1:]):
                if min(ya, yb) < floor_y(zb) + 1.3 or max(ya, yb) > H - 1.7: continue
                x = sx * (W2 - .05); q = [(x, ya - wd / 2, za), (x, yb - wd / 2, zb), (x, yb + wd / 2, zb), (x, ya + wd / 2, za)]
                e.poly(q if sx > 0 else q[::-1], 'neon')
    # ceiling: fibre stars, denser along a milky way, and a few quiet downlights
    for k in range(620):
        z = random.uniform(3.6, D - .6)
        x = random.uniform(-W2 + .9, W2 - .9) if k % 5 < 2 else max(-W2 + 1, min(W2 - 1, 6.5 * math.sin(z * .17 - 1.6) + random.gauss(0, 1.9)))
        r = random.choice((.012, .016, .016, .022, .034)); y = vault(x) - .03
        e.poly([(x - r, y, z), (x, y, z - r), (x + r, y, z), (x, y, z + r)], 'star')
    for i in range(-3, 4):
        for z in (7.5, 12.5, 17.5, 22.5, 27.5):
            if (i + int(z)) % 2: e.box((i * 3.4, vault(i * 3.4) - .03, z), (.15, .05, .15), 'down', skip=('+y',))
    for sx in (-1, 1): e.box((sx * (W2 - 1.02), 2.9, 6.6), (.06, .3, .75), 'exit')
    a.box((0, H - 2.6, D - .35), (6, 1.5, .7), 'black', skip=('+z',))
    for x in (-.7, .7): e.box((x, H - 2.6, D - .72), (.42, .3, .04), 'down', skip=('+z',))


GROUPS = {   # emissive material strengths and helper area lights (pos, size, target, watts)
  'smg': {
    'house': dict(emit=dict(down=190, step=7), area=[]),
    'neon':  dict(emit=dict(neon=26), area=[]),
    'mood':  dict(emit={}, area=[((0, 7, 9), (14, 4), (0, 14, 9), 700), ((0, 8.5, 20), (14, 8), (0, 15, 20), 700),
                                 ((-9.5, 3.2, 14), (16, .6), (-13.4, 8, 14), 420), ((9.5, 3.2, 14), (16, .6), (13.4, 8, 14), 420)])},
  'prism': {
    'house': dict(emit=dict(down=120, step=7), area=[]),
    'neon':  dict(emit=dict(neon=26), area=[]),
    'mood':  dict(emit={}, area=[((0, 6.6, 7), (13, 4), (0, 12, 7), 900), ((-6, 6.8, 19), (5, 8), (-6, 12, 19), 420), ((6, 6.8, 19), (5, 8), (6, 12, 19), 420),
                                 ((-7, 7.5, 13), (12, 2), (-13, 4, 13), 260), ((7, 7.5, 13), (12, 2), (13, 4, 13), 260)])},
  'grand': {
    'house': dict(emit=dict(down=150, step=7, cove=26), area=[]),
    'neon':  dict(emit=dict(sconce=120, exit=6), area=[]),
    'mood':  dict(emit={}, area=[((-10.5, 1.2, 4.6), (6, .5), (-10.5, 8, 2.2), 420), ((10.5, 1.2, 4.6), (6, .5), (10.5, 8, 2.2), 420), ((0, 11.0, 6.2), (20, .5), (0, 11.4, 2.8), 520)])},
}


def materials(): return {m.name: m for m in bpy.data.materials}

def add_seats():
    """linked seat copies so the baked light knows about seat shadows"""
    src = {}
    for t in {s['type'] for s in L['seats']}:
        with bpy.data.libraries.load(os.path.join(HERE, ('seat_low' if t == 'seat' else t) + '.blend')) as (f, g): g.objects = [n for n in f.objects if n in ('seat_low', 'recliner')]
        src[t] = g.objects[0].data
        for m in src[t].materials:
            b = next(k for k in m.node_tree.nodes if k.type == 'BSDF_PRINCIPLED')
            if m.name.startswith('fabric'): b.inputs['Base Color'].default_value = (.05, .12, .2, 1)
    for s in L['seats']:
        o = bpy.data.objects.new('S', src[s['type']]); o.location = P(s['x'], s['y'], s['z']); o.rotation_euler.z = s['ry']; bpy.context.scene.collection.objects.link(o)

def cycles(samples):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.device = 'GPU'
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    sc.cycles.max_bounces = 6; sc.cycles.diffuse_bounces = 5; sc.cycles.sample_clamp_indirect = 8
    return sc

def lights(group):
    g = GROUPS[HALL].get(group); M = materials()
    for n in EMIT:
        if n in M:
            b = next(k for k in M[n].node_tree.nodes if k.type == 'BSDF_PRINCIPLED')
            b.inputs['Emission Color'].default_value = (1, 1, 1, 1) if MODE != 'look' else (*EMIT[n], 1)
            b.inputs['Emission Strength'].default_value = g['emit'].get(n, 0) if g else 0
    if g:
        for pos, size, tgt, w in g['area']:
            l = bpy.data.lights.new('A', 'AREA'); l.shape = 'RECTANGLE'; l.size, l.size_y = size; l.energy = w
            o = bpy.data.objects.new('A', l); o.location = P(*pos); o.rotation_euler = (P(*tgt) - P(*pos)).to_track_quat('-Z', 'Y').to_euler()
            o.visible_camera = False; bpy.context.scene.collection.objects.link(o)
    if group.startswith('scr'):
        k = int(group[3]); w = SC['w'] / 3
        l = bpy.data.lights.new('A', 'AREA'); l.shape = 'RECTANGLE'; l.size, l.size_y = w, SC['h']; l.energy = 1200
        o = bpy.data.objects.new('A', l); p = (-w + k * w, SC['y'], SC['z'] + .05); o.location = P(*p)
        o.rotation_euler = (P(p[0], p[1], 9) - P(*p)).to_track_quat('-Z', 'Z').to_euler(); bpy.context.scene.collection.objects.link(o)


if MODE == 'build':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    A, E = Mesh(), Mesh(); dict(smg=smg, prism=prism, grand=grand)[HALL](A, E)
    a = A.make('arch', MATS); e = E.make('glow', EMIT, True)
    uv2 = a.data.uv_layers.new(name='Light'); a.data.uv_layers.active = uv2
    bpy.context.view_layer.objects.active = a; a.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(40), island_margin=.0012, area_weight=0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    a.data.uv_layers['UVMap'].active_render = True
    e.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(MODELS, HALL + '.glb'), use_selection=True, export_yup=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)
    ar = 0
    import numpy as np
    uv = a.data.uv_layers['Light'].data
    for p in a.data.polygons:
        q = [uv[i].uv for i in p.loop_indices]; ar += abs(sum(q[i][0] * q[(i + 1) % len(q)][1] - q[(i + 1) % len(q)][0] * q[i][1] for i in range(len(q)))) / 2
    print('BUILT', HALL, len(a.data.polygons), 'faces, uv used %.2f' % ar, 'area %.0f m2' % sum(p.area for p in a.data.polygons))

elif MODE.startswith('bake:'):
    bpy.ops.wm.open_mainfile(filepath=BLEND); add_seats()
    for group in MODE[5:].split(','):
        for o in [o for o in bpy.data.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o)
        sc = cycles(80); lights(group)
        sc.render.bake.use_pass_direct = sc.render.bake.use_pass_indirect = True; sc.render.bake.use_pass_color = False; sc.render.bake.margin = 6
        RES = 2048 if HALL == 'smg' else 1536; im = bpy.data.images.new('b_' + group, RES, RES, float_buffer=True, is_data=True)
        a = bpy.data.objects['arch']
        for m in a.data.materials:
            nt = m.node_tree; n = nt.nodes.get('BK') or nt.nodes.new('ShaderNodeTexImage'); n.name = 'BK'; n.image = im; nt.nodes.active = n
            uvn = nt.nodes.get('UVN') or nt.nodes.new('ShaderNodeUVMap'); uvn.name = 'UVN'; uvn.uv_map = 'Light'; nt.links.new(uvn.outputs[0], n.inputs[0])
        a.data.uv_layers.active = a.data.uv_layers['Light']
        bpy.ops.object.select_all(action='DESELECT'); a.select_set(True); bpy.context.view_layer.objects.active = a
        bpy.ops.object.bake(type='DIFFUSE', use_clear=True, margin=6)
        im.filepath_raw = os.path.join(TMP, f'{HALL}_{group}.exr'); im.file_format = 'OPEN_EXR'; im.save(); print('BAKED', HALL, group)

elif MODE == 'look':
    bpy.ops.wm.open_mainfile(filepath=BLEND); add_seats(); sc = cycles(48); sc.cycles.use_denoising = True
    for g in GROUPS[HALL]: 
        keep = {n: next(k for k in m.node_tree.nodes if k.type == 'BSDF_PRINCIPLED').inputs['Emission Strength'].default_value for n, m in materials().items() if n in EMIT} if g != 'house' else {}
        lights(g)
        for n, v in keep.items():
            i = next(k for k in materials()[n].node_tree.nodes if k.type == 'BSDF_PRINCIPLED').inputs['Emission Strength']; i.default_value = max(i.default_value, v)
    for k in range(3): lights_g = lights if False else None
    l = bpy.data.lights.new('A', 'AREA'); l.shape = 'RECTANGLE'; l.size, l.size_y = SC['w'], SC['h']; l.energy = 3000; l.color = (1, .6, .35)
    o = bpy.data.objects.new('A', l); o.location = P(0, SC['y'], SC['z']); o.rotation_euler = (P(0, SC['y'], 9) - o.location).to_track_quat('-Z', 'Z').to_euler(); sc.collection.objects.link(o)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 20
    sc.render.resolution_x, sc.render.resolution_y = 960, 540
    for i, (p, t) in enumerate([((0, 8.8, D - 1.2), (0, 4.5, 0)), ((0, 3.2, 2.6), (0, 4.6, D)), ((W2 - 2.5, 7.5, 6), (-W2, 2.5, 18))]):
        cam.location = P(*p); cam.rotation_euler = (P(*t) - P(*p)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(TMP, f'look_{HALL}{i}.png'); bpy.ops.render.render(write_still=True)
