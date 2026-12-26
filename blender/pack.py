"""Denoises the baked light groups and packs them: <hall>_a.webp = house,neon,mood; <hall>_b.webp = screen left,centre,right.
Values are stored as sqrt(v/scale); scales go to src/lightmaps.json"""
import os, sys, json
os.environ['OPENCV_IO_ENABLE_OPENEXR'] = '1'
import cv2, numpy as np
from PIL import Image
S = sys.argv[1]; R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); J = os.path.join(R, 'src', 'lightmaps.json')
out = json.load(open(J)) if os.path.exists(J) else {}
for h in sys.argv[2:]:
    out[h] = {}
    for k, gs in dict(a=('house', 'neon', 'mood'), b=('scr0', 'scr1', 'scr2')).items():
        ch, sc = [], []
        for g in gs:
            v = np.nan_to_num(cv2.imread(f'{S}/{h}_{g}.exr', cv2.IMREAD_UNCHANGED)[..., :3].mean(-1)).astype(np.float32)
            s = float(np.percentile(v[v > 0], 99.7)); q = np.sqrt(np.clip(v / s, 0, 1)).astype(np.float32)
            q = cv2.medianBlur(q, 3); q = cv2.bilateralFilter(q, 7, .07, 2.2); q = cv2.bilateralFilter(q, 7, .04, 2.2)
            ch.append(q); sc.append(s)
        out[h][k] = [round(x, 4) for x in sc]
        im = np.clip(np.stack(ch, -1) * 255 + np.random.default_rng(1).uniform(-.5, .5, ch[0].shape + (3,)) + .5, 0, 255).astype(np.uint8)
        Image.fromarray(im).save(os.path.join(R, 'public', 'models', f'{h}_{k}.webp'), quality=92, method=6)
json.dump(out, open(J, 'w')); print(out)
