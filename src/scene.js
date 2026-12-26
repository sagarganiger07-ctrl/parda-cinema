import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { TexturePass } from 'three/examples/jsm/postprocessing/TexturePass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { HALLS, CLASSES, rows as layoutRows, seats as layoutSeats } from './layout.js';
import lightScale from './lightmaps.json';

const base = import.meta.env.BASE_URL;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

const VIEWS = {
  smg: {
    overview: [V(0, 8.9, 25.6), V(0, 4.3, 2)],
    stage: [V(0, 3.4, 4.6), V(0, 3.9, 20)],
    back: [V(-8.8, 8.4, 29.6), V(2.5, 5.0, 0)],
    top: [V(0, 13.0, 6.4), V(0, 1.2, 17.5)],
  },
  prism: {
    overview: [V(0, 7.6, 22.4), V(0, 3.6, 2)],
    stage: [V(0, 3.1, 2.6), V(0, 3.0, 20)],
    back: [V(-7.4, 6.6, 25.4), V(2, 4.3, 0)],
    top: [V(0, 11.0, 6.6), V(0, 0.8, 16.6)],
  },
  grand: {
    overview: [V(0, 6.2, 20.2), V(0, 3.7, 2)],
    stage: [V(0, 3.6, 3.2), V(0, 4.0, 20)],
    back: [V(-5.4, 9.6, 27.2), V(1.5, 4.6, 0)],
    top: [V(0, 10.9, 5.0), V(0, 1.4, 17)],
  },
};
const TOUR = {
  smg: [[V(0, 9.6, 29), V(0, 5, 2)], [V(-9.4, 6.4, 19), V(12, 7, 9)], [V(-7.5, 3, 7), V(6, 5.4, 26)], [V(7, 3.6, 5.6), V(-9, 7.6, 22)], [V(9.6, 7.4, 17), V(-10, 7, 4)], [V(0, 8.9, 25.6), V(0, 4.3, 2)]],
  prism: [[V(0, 8.7, 27.6), V(0, 4, 2)], [V(-8, 5.6, 17), V(10, 5, 6)], [V(-6, 2.6, 5), V(6, 4.6, 24)], [V(6, 3.2, 4.4), V(-8, 6, 20)], [V(8.4, 5.4, 15), V(-9, 5, 3)], [V(0, 7.6, 22.4), V(0, 3.6, 2)]],
  grand: [[V(0, 6.2, 20.2), V(0, 4, 2)], [V(-9, 4.6, 13), V(6, 5, 1)], [V(-7, 3.2, 5.6), V(5, 6, 26)], [V(7, 5.2, 6.4), V(-7, 6.4, 27)], [V(8.6, 9.2, 15), V(-3, 5, 1)], [V(0, 6.2, 20.2), V(0, 3.7, 2)]],
};

// Colours are multiplied into the two baked lightmaps, so one bake serves every mood.
const LIGHT_GLSL = /* glsl */`
  uniform vec3 uHouse, uNeon, uMood; uniform vec3 uScr[3]; uniform vec3 uScreen; // uScreen: half width, centre y, half height
  uniform float uScreenZ;
  float soft(float d, float r){ return smoothstep(r, -r, d); }
  // mirror image of the picture on glossy surfaces, blurred by roughness
  vec3 screenSheen(vec3 p, vec3 n, vec3 v, float rough){
    vec3 r = reflect(-v, n); if (r.z > -0.02) return vec3(0.);
    float t = (uScreenZ - p.z) / r.z; vec3 h = p + r * t; float b = rough * t * .55 + .15;
    float m = soft(abs(h.x) - uScreen.x, b) * soft(abs(h.y - uScreen.y) - uScreen.z, b);
    float u = clamp(h.x / uScreen.x, -1., 1.);
    vec3 c = u < 0. ? mix(uScr[1], uScr[0], -u) : mix(uScr[1], uScr[2], u);
    float f = .04 + .5 * pow(1. - max(dot(n, v), 0.), 4.);
    return c * m * f / (1. + rough * t * .18);
  }`;

function noiseTexture(kind) { // small tiling detail maps, drawn once
  const n = 512, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), im = g.createImageData(n, n), d = im.data;
  let s = 7; const R = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 1013 | 0) >>> 0) / 4294967296;
  const wave = Array.from({ length: 14 }, () => [1 + Math.floor(R() * 40), R() * 6.28, R()]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let v;
    if (kind === 'wood') {
      const wob = 7 * Math.sin(y / n * 6.283 * 2) + 3 * Math.sin(y / n * 6.283 * 5 + 1);
      let a = 0; for (const [f, p, w] of wave) a += w * Math.sin((x + wob) / n * 6.283 * f + p);
      v = 208 + a * 9 + (R() - .5) * 14;
    } else v = 170 + (R() - .5) * 120 + 14 * Math.sin(x * .39) * Math.sin(y * .39);
    const i = (y * n + x) * 4; d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, v)); d[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}

function nearFirst(g) {
  const p = g.attributes.position, ix = g.index.array, t = Array.from({ length: ix.length / 3 }, (_, i) => [ix[i * 3], ix[i * 3 + 1], ix[i * 3 + 2]]);
  t.sort((a, b) => p.getZ(b[0]) - p.getZ(a[0])); ix.set(t.flat());
}

export class Cinema {
  constructor(canvas, cb) {
    this.canvas = canvas; this.cb = cb;
    this.small = Math.min(innerWidth, innerHeight) < 600;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.toneMapping = THREE.NeutralToneMapping;
    this.maxRatio = this.small ? 1.5 : 1.75; this.ratio = Math.min(devicePixelRatio, this.maxRatio);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x020204);
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.08, 80);
    // edge smoothing (MSAA) only where the 3D scene is drawn; the glow is added afterwards on a plain target, which is far cheaper
    this.stage = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.composer.addPass(new TexturePass(this.stage.texture));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.55, 0.95); this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.uniforms = {
      uHouse: { value: new THREE.Color() }, uNeon: { value: new THREE.Color() }, uMood: { value: new THREE.Color() },
      uScr: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color()] },
      uScreen: { value: V(1, 1, 1) }, uScreenZ: { value: 0 }, uTime: { value: 0 },
    };
    this.target = { house: new THREE.Color(), neon: new THREE.Color(), mood: new THREE.Color(), scr: [0, 1, 2].map(() => new THREE.Color()) };
    this.look = { pos: V(0, 8, 27), yaw: 0, pitch: 0 };
    this.halls = {}; this.houseUp = 1; this.offset = { x: 0, y: 0 };
    this.raycaster = new THREE.Raycaster(); this.pointer = null; this.v = V(0, 0, 0);
    this.sampler = document.createElement('canvas'); this.sampler.width = 6; this.sampler.height = 3;
    this.sctx = this.sampler.getContext('2d', { willReadFrequently: true });
    this.#input();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.clock = performance.now(); this.slow = 0;
    r.setAnimationLoop(t => this.#frame(t));
  }

  // ---------- loading ----------
  async load(hallId, progress = () => {}) {
    if (this.halls[hallId]) return this.halls[hallId];
    const gltf = new GLTFLoader(), tex = new THREE.TextureLoader(); let done = 0;
    const step = p => p.then(v => { progress(++done / 5); return v; });
    this.seatGeo ??= {};
    const low = this.small, H = HALLS[hallId];
    const seatFile = type => type === 'recliner' ? 'recliner' : low ? 'seat_low' : 'seat';
    const types = [...new Set(layoutSeats(hallId).map(s => s.type))];
    const [shell, lmA, lmB] = await Promise.all([
      step(gltf.loadAsync(`${base}models/${hallId}.glb`)),
      step(tex.loadAsync(`${base}models/${hallId}_a.webp`)), step(tex.loadAsync(`${base}models/${hallId}_b.webp`)),
      step(Promise.all(types.map(async t => { this.seatGeo[t] ??= this.#seatGeometry(await gltf.loadAsync(`${base}models/${seatFile(t)}.glb`)); }))),
      step(document.fonts.ready),
    ]);
    this.seatGeo.far ??= low ? this.seatGeo.seat : this.#seatGeometry(await gltf.loadAsync(`${base}models/seat_low.glb`));
    for (const t of [lmA, lmB]) { t.flipY = false; t.channel = 1; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
    this.detail ??= { wood: noiseTexture('wood'), pile: noiseTexture('pile') };

    const group = new THREE.Group(); const occluders = []; const sc = lightScale[hallId];
    shell.scene.updateMatrixWorld(true);
    shell.scene.traverse(o => {
      if (!o.isMesh) return;
      const name = o.material.name.replace(/\.\d+$/, ''), glow = o.geometry.attributes.uv1 === undefined;
      o.material = glow ? this.#glowMaterial(name) : this.#shellMaterial(name, o.material.color, lmA, lmB, sc);
      if (name === 'fin') { nearFirst(o.geometry); o.renderOrder = -1; } // the camera mostly faces the screen, so near fins hide far ones before they are shaded
      if (!glow) occluders.push(o);
    });
    group.add(shell.scene);
    group.add(this.#screen(H));
    const hall = { id: hallId, group, occluders, ...this.#seats(hallId, group) };
    group.visible = false; this.scene.add(group); this.halls[hallId] = hall;
    return hall;
  }

  #seatGeometry(g) {
    const parts = []; g.scene.updateMatrixWorld(true);
    g.scene.traverse(o => {
      if (!o.isMesh) return;
      const q = o.geometry.clone().applyMatrix4(o.matrixWorld), n = q.attributes.position.count;
      const part = { fabric: 0, trim: 1, plastic: 2 }[o.material.name.replace(/\.\d+$/, '')] ?? 2;
      const src = q.attributes.color, ao = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { ao[i * 2] = src ? src.getX(i) : 1; ao[i * 2 + 1] = part; }
      const b = new THREE.BufferGeometry();
      b.setAttribute('position', q.attributes.position); b.setAttribute('normal', q.attributes.normal);
      b.setAttribute('aInfo', new THREE.BufferAttribute(ao, 2)); b.setIndex(q.index); parts.push(b);
    });
    return mergeGeometries(parts);
  }

  #shellMaterial(name, color, a, b, sc) {
    const rough = { fin: .42, portal: .3, stage: .22, floor: .5, prism: .4, wood: .38, woodDark: .38, brass: .25, black: .6 }[name] ?? 1;
    const detail = /wood|stage|fin/.test(name) ? this.detail.wood : /floor|carpet|curtain/.test(name) ? this.detail.pile : null;
    return new THREE.ShaderMaterial({
      side: name === 'curtain' ? THREE.DoubleSide : THREE.FrontSide,
      uniforms: { ...this.uniforms, uCol: { value: color }, tA: { value: a }, tB: { value: b }, sA: { value: new THREE.Vector3(...sc.a) }, sB: { value: new THREE.Vector3(...sc.b) },
        tD: { value: detail }, uRough: { value: rough }, uGloss: { value: rough < 1 ? (name === 'prism' ? .5 : 1) : 0 } },
      defines: detail ? { DETAIL: 1 } : {},
      vertexShader: `attribute vec2 uv1; varying vec2 vU, vL; varying vec3 vP, vN;
        void main(){ vU = uv; vL = uv1; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `${LIGHT_GLSL} uniform vec3 uCol, sA, sB; uniform sampler2D tA, tB, tD; uniform float uRough, uGloss; varying vec2 vU, vL; varying vec3 vP, vN;
        void main(){
          vec3 a = texture2D(tA, vL).rgb; a = a * a * sA; vec3 b = texture2D(tB, vL).rgb; b = b * b * sB;
          vec3 E = a.r * uHouse + a.g * uNeon + a.b * uMood + b.r * uScr[0] + b.g * uScr[1] + b.b * uScr[2];
          vec3 col = uCol;
          #ifdef DETAIL
            col *= texture2D(tD, vU).rgb * 1.5;
          #endif
          vec3 c = col * E;
          if (uGloss > 0.) { float occ = clamp((b.r + b.g + b.b) / .12, 0., 1.); c += screenSheen(vP, normalize(vN), normalize(cameraPosition - vP), uRough) * uGloss * occ; }
          gl_FragColor = vec4(c, 1.);
        }`,
    });
  }

  #glowMaterial(name) {
    const k = { neon: 2.6, down: 3, step: 1.1, sconce: 2.6, cove: 1.7, exit: 1.3, star: 1.5 }[name] ?? 1;
    const src = name === 'neon' ? 'uNeon' : 'uHouse';
    return new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uK: { value: k }, uTint: { value: new THREE.Color({ down: '#ffe2c0', step: '#ffd2a0', sconce: '#ffb870', cove: '#ffc078', star: '#dfe8ff', exit: '#25ff8a' }[name] ?? '#ffffff') } },
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `${LIGHT_GLSL} uniform float uK, uTime; uniform vec3 uTint; varying vec3 vP;
        void main(){ ${name === 'neon'
          ? `float w = .72 + .28 * sin(vP.z * .55 - uTime * .7 + vP.y * .5); vec3 n = uNeon / max(max(uNeon.r, max(uNeon.g, uNeon.b)), .001); float l = max(uNeon.r, max(uNeon.g, uNeon.b));
             gl_FragColor = vec4(mix(n, vec3(1.), .25) * uK * w * min(l, 1.2), 1.);`
          : name === 'star' ? `vec3 c = floor(vP * 6.); gl_FragColor = vec4(uTint * uK * (.6 + .4 * sin(uTime * 1.4 + dot(c, vec3(12.9, 3.1, 78.2)))), 1.);`
          : `float l = max(uHouse.r, max(uHouse.g, uHouse.b)); gl_FragColor = vec4(uTint * uK * ${/step|exit/.test(name) ? '1.' : 'clamp(l * 1.6, .05, 1.)'}, 1.);`} }`,
    });
  }

  #screen(H) {
    const { w, h, y, z, bend = 0 } = H.screen, geo = new THREE.PlaneGeometry(w, h, bend ? 40 : 1, 1), at = geo.attributes.position;
    for (let i = 0; i < at.count; i++) at.setZ(i, bend * (at.getX(i) / w * 2) ** 2); // the giant screen curves toward the room
    this.screenMat ??= new THREE.ShaderMaterial({
      uniforms: { t0: { value: null }, t1: { value: null }, k: { value: 1 }, raw: { value: new THREE.Vector2() } },
      vertexShader: `varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `uniform sampler2D t0, t1; uniform float k; uniform vec2 raw; varying vec2 vU;
        vec3 lin(vec3 c){ return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
        void main(){ vec3 a = texture2D(t0, vU).rgb, b = texture2D(t1, vU).rgb; a = mix(a, lin(a), raw.x); b = mix(b, lin(b), raw.y); // video arrives undecoded, posters do not
          float w = smoothstep(vU.x * .8, vU.x * .8 + .2, k); gl_FragColor = vec4(mix(a, b, w) * 1.05, 1.); }`,
    });
    const m = new THREE.Mesh(geo, this.screenMat); m.position.set(0, y, z + .06); return m;
  }

  #seats(hallId, group) {
    const list = layoutSeats(hallId), byType = {}, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), one = V(1, 1, 1);
    const index = new Map(), boxes = [], sets = [];
    const draw = (geo, n) => {
      const mesh = new THREE.InstancedMesh(geo.clone(), this.#seatMaterial(), n); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.count = 0;
      mesh.geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage)); group.add(mesh); return mesh;
    };
    list.forEach(s => (byType[s.type] ??= []).push(s));
    for (const [type, arr] of Object.entries(byType)) {
      const wide = type === 'recliner', k = wide ? 1.5 : 1, box = new THREE.InstancedMesh(new THREE.BoxGeometry(.6 * k, 1.05, .62 * k).translate(0, .6, 0), new THREE.MeshBasicMaterial(), arr.length);
      const entries = arr.map((s, i) => { m.compose(V(s.x, s.y, s.z), q.setFromAxisAngle(up, s.ry), one); box.setMatrixAt(i, m); const e = { s, at: V(s.x, s.y + .6, s.z), m: m.toArray(), cur: [0, 0, 0, 0], goal: [0, 0, 0, 0] }; index.set(s.id, e); return e; });
      sets.push({ entries, near: draw(this.seatGeo[type], arr.length), far: wide ? null : draw(this.seatGeo.far, arr.length) });
      box.computeBoundingSphere(); box.updateMatrixWorld(); box.userData.seats = arr; boxes.push(box);
    }
    return { rows: layoutRows(hallId), index, boxes, sets, moving: new Set() };
  }
  // draw only the seats in view; the full model up close, a lighter one beyond 7 m
  #seatsInView(camera = this.camera) {
    const P = camera.position; this.frustum ??= new THREE.Frustum(); this.vp ??= new THREE.Matrix4(); this.ball ??= new THREE.Sphere(V(0, 0, 0), .8);
    this.frustum.setFromProjectionMatrix(this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { entries, near, far } of this.hall.sets) {
      near.count = 0; if (far) far.count = 0;
      for (const e of entries) {
        this.ball.center.copy(e.at); if (!this.frustum.intersectsSphere(this.ball)) continue;
        const d = far && P.distanceToSquared(e.at) > 49 ? far : near, i = d.count++;
        d.instanceMatrix.array.set(e.m, i * 16); d.geometry.attributes.aTint.array.set(e.cur, i * 4);
      }
      for (const d of [near, far]) if (d) { d.visible = d.count > 0; d.instanceMatrix.needsUpdate = d.geometry.attributes.aTint.needsUpdate = true; }
    }
  }

  #seatMaterial() {
    return this.seatMat ??= new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `attribute vec2 aInfo; attribute vec4 aTint; varying vec2 vI; varying vec4 vT; varying vec3 vP, vN;
        void main(){ vI = aInfo; vT = aTint; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vP = w.xyz; vN = mat3(modelMatrix) * mat3(instanceMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `${LIGHT_GLSL} varying vec2 vI; varying vec4 vT; varying vec3 vP, vN;
        void main(){
          vec3 n = normalize(vN), v = normalize(cameraPosition - vP); if (dot(n, v) < 0.) n = -n; float ao = vI.x * vI.x;
          vec3 E = uHouse * (.20 + .55 * max(n.y, 0.)) + uNeon * .26 * (.5 + abs(n.x)) + uMood * (.16 + .24 * max(n.y, 0.));
          E *= mix(.35, 1., ao);
          for (int i = 0; i < 3; i++) {
            vec3 L = vec3((float(i) - 1.) * uScreen.x * .667, uScreen.y, uScreenZ) - vP; float d2 = dot(L, L); L /= sqrt(d2);
            E += uScr[i] * max(dot(n, L) * .85 + .15, 0.) * max(-L.z, 0.) * 17. / (d2 + 22.) * mix(.5, 1., ao);
          }
          vec3 alb = vI.y < .5 ? vT.rgb : vI.y < 1.5 ? vec3(.10, .10, .115) : vec3(.02, .02, .024);
          vec3 c = alb * E;
          c += screenSheen(vP, n, v, vI.y < .5 ? .85 : .35) * (vI.y < .5 ? .25 : 1.) * ao;
          float rim = pow(1. - max(dot(n, v), 0.), 2.);
          c += vT.rgb * vT.a * (vI.y < .5 ? .55 + .9 * rim : .12);
          gl_FragColor = vec4(c, 1.);
        }`,
    });
  }

  // ---------- state ----------
  async show(hallId, view = 'overview', cut = false) {
    await this.load(hallId);
    for (const h of Object.values(this.halls)) h.group.visible = h.id === hallId;
    this.hall = this.halls[hallId]; const s = HALLS[hallId].screen;
    this.uniforms.uScreen.value.set(s.w / 2, s.y, s.h / 2); this.uniforms.uScreenZ.value = s.z;
    this.#mood(); this.view(view, cut);
  }

  setFilm(film, video, posterTex) {
    this.film = film; const u = this.screenMat.uniforms;
    const t = new THREE.VideoTexture(video); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
    const ready = video.readyState >= 2 ? t : posterTex;
    u.t0.value = u.t1.value ?? ready; u.t1.value = ready; const isRaw = () => Number(!!u.t1.value.isVideoTexture);
    u.raw.value.set(Number(!!u.t0.value.isVideoTexture), isRaw()); u.k.value = reduced.matches ? 1 : 0; this.wipe = !reduced.matches;
    if (ready !== t) video.addEventListener('loadeddata', () => { if (this.film === film) { u.t1.value = t; u.raw.value.y = 1; } }, { once: true });
    this.source = () => video.readyState >= 2 ? video : posterTex.image; this.#mood();
  }

  setHouse(up) { this.houseUp = up; this.#mood(); }

  #mood() {
    if (!this.film || !this.hall) return;
    const g = this.hall.id === 'grand', big = this.hall.id === 'smg', up = this.houseUp * (this.name?.startsWith('seat:') ? this.behind ? 1.25 : .28 : 1), // lights go down once you sit, and up again when you look round the hall
       c = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
    this.target.house.copy(c('#ffd9ae', g ? 1.25 * up + .05 : big ? .8 * up + .03 : .42 * up + .02));
    this.target.neon.copy(g ? c('#ffb066', 1.1 * up + .2) : c(this.film.neon, big ? .7 * up + .3 : .62 * up + .22));
    this.target.mood.copy(g ? c('#ffb08a', .75 * up + .12).lerp(c(this.film.mood, .75 * up + .12), .25) : big ? c('#ffa86a', 1.5 * up + .2).lerp(c(this.film.mood, 1.5 * up + .3), .4) : c(this.film.mood, 1.5 * up + .4));
  }

  // seat id -> [hex, glow]
  paint(states, instant) {
    const col = new THREE.Color();
    for (const [id, [hex, glow]] of states) {
      const e = this.hall.index.get(id); if (!e) continue;
      col.set(hex); e.goal = [col.r, col.g, col.b, glow];
      if (instant || reduced.matches) e.cur = [...e.goal]; this.hall.moving.add(e);
    }
  }

  view(name, cut) {
    this.stopTour();
    const [p, t] = VIEWS[this.hall.id][name] ?? VIEWS[this.hall.id].overview; this.fly(p, t, name, cut);
  }
  #eye(id, up = 0) { // where your eyes are when you sit in a seat
    const { s } = this.hall.index.get(id), h = (s.type === 'recliner' ? 1.12 : 1.2) + up;
    return V(s.x - Math.sin(s.ry) * .08, s.y + h, s.z - Math.cos(s.ry) * .08);
  }
  // behind: rise a little and turn round to see the hall from this seat
  seatView(id, behind = false) {
    this.stopTour(); const hop = this.name?.startsWith('seat:') && !behind, H = HALLS[this.hall.id];
    const p = this.#eye(id, behind ? .5 : 0); this.behind = behind;
    this.fly(p, behind ? V((p.x > 0 ? -1 : 1) * H.width / 2, p.y + 2.6, p.z + 6.5) : V(0, H.screen.y - .4, 0), 'seat:' + id, false, hop ? .55 : 0);
  }
  stand() { this.anim = null; this.name = 'free'; this.zoom = 1; this.walked = true; this.#mood(); this.cb.onView('free'); }
  // small live picture from a seat, drawn into the page element `box`
  setPeek(id, box) { if (id && !this.hall?.index.has(id)) id = null; this.peekBox = box; if (id !== this.peekId) { this.peekId = id; this.peekFresh = false; } }
  #peek() {
    if (!this.peekId || this.name === 'seat:' + this.peekId || !this.hall.index.has(this.peekId)) return;
    const b = this.peekBox.getBoundingClientRect(), o = this.canvas.getBoundingClientRect(), r = this.renderer; if (b.width < 20 || b.bottom < 0) return;
    if (!this.peekCam) {
      this.peekCam = new THREE.PerspectiveCamera(50, 1, .08, 80); this.peekRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
      this.peekOut = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })); this.peekOut.addPass(new TexturePass(this.peekRT.texture)); this.peekOut.addPass(new OutputPass());
    }
    const k = Math.max(1, this.ratio), W = Math.round(b.width * k), H = Math.round(b.height * k);
    if (this.peekRT.width !== W || this.peekRT.height !== H) { this.peekRT.setSize(W, H); this.peekOut.setPixelRatio(1); this.peekOut.setSize(W, H); this.peekFresh = false; }
    this.peekTick = !this.peekTick;
    if (this.peekTick || !this.peekFresh) { // the picture itself refreshes every second frame
      const c = this.peekCam, p = this.#eye(this.peekId), t = HALLS[this.hall.id].screen; c.position.copy(p); c.aspect = b.width / b.height;
      const wide = 2 * Math.atan((t.w / 2 + 1.2) / Math.max(4, p.z - t.z)); c.fov = Math.min(88, Math.max(34, 2 * Math.atan(Math.tan(wide / 2) / c.aspect) * 180 / Math.PI)); c.updateProjectionMatrix();
      c.lookAt(0, t.y - .5, 0); c.updateMatrixWorld(); this.#seatsInView(c); r.setRenderTarget(this.peekRT); r.render(this.scene, c); r.setRenderTarget(null); this.peekFresh = true;
    }
    const x = b.left - o.left, y = o.bottom - b.bottom; r.setViewport(x, y, b.width, b.height); r.setScissor(x, y, b.width, b.height); r.setScissorTest(true);
    this.peekOut.render(); r.setScissorTest(false); r.setViewport(0, 0, this.w, this.h);
  }
  fly(pos, target, name, cut, dur = 0) {
    const d = target.clone().sub(pos), yaw = Math.atan2(-d.x, -d.z), pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)), L = this.look;
    let dy = yaw - L.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.name = name; this.zoom = 1; this.walked = false; this.spin = [0, 0]; this.push = 0; this.cb.onView(name); this.#mood();
    if (cut || reduced.matches) { L.pos.copy(pos); L.yaw = yaw; L.pitch = pitch; this.anim = null; return; }
    const dist = pos.distanceTo(L.pos);
    this.anim = { t: 0, dur: dur || 1.1 + Math.min(1, dist / 22), p0: L.pos.clone(), p1: pos.clone(), y0: L.yaw, dy, a0: L.pitch, a1: pitch, lift: dur ? .12 : Math.min(1.6, dist * .07) };
  }
  tour() {
    const k = TOUR[this.hall.id]; this.anim = null; this.name = 'tour'; this.cb.onView('tour'); this.zoom = 1; this.#mood();
    const cur = [this.look.pos.clone(), this.look.pos.clone().add(this.#dir().multiplyScalar(14))];
    const keys = [cur, ...k];
    this.tourPath = { t: 0, dur: keys.length * 3.6, p: new THREE.CatmullRomCurve3(keys.map(q => q[0]), false, 'centripetal'), l: new THREE.CatmullRomCurve3(keys.map(q => q[1]), false, 'centripetal') };
  }
  stopTour() { this.tourPath = null; }
  #dir() { const { yaw, pitch } = this.look; return V(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)); }

  // where a seat is on screen (CSS px), for the tags; null when hidden
  project(id) {
    const e = this.hall?.index.get(id); if (!e) return null;
    this.v.set(e.s.x, e.s.y + 1.42, e.s.z); const d = this.v.distanceTo(this.camera.position);
    this.v.project(this.camera); if (this.v.z > 1 || d < 1.2) return null;
    return { x: (this.v.x + 1) / 2 * this.w, y: (1 - this.v.y) / 2 * this.h, d };
  }

  // ---------- input ----------
  #input() {
    const c = this.canvas, pts = new Map(); let moved = 0, pinch = 0, last = 0, lastId = null; this.spin = [0, 0]; this.push = 0; this.held = new Set(); this.vel = V(0, 0, 0);
    const userMove = () => { this.stopTour(); if (this.name !== 'free' && !this.name?.startsWith('seat:')) { this.name = 'free'; this.cb.onView('free'); } this.anim = null; this.cb.onUserMove?.(); };
    c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pinch = 0; this.spin = [0, 0]; });
    c.addEventListener('pointermove', e => {
      this.pointer = e.pointerType === 'mouse' ? [e.clientX, e.clientY] : null; const p = pts.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { userMove(); this.push += (d - pinch) * .03; } pinch = d; moved = 99; return; }
      if (moved > 5) { userMove(); this.canvas.style.cursor = 'grabbing'; const k = .0032 * this.camera.fov / 55; this.#turn(dx * k, dy * k); const t = performance.now(), q = Math.max(8, t - (this.dragAt ?? 0)) / 1000; this.dragAt = t; this.spin = [this.spin[0] * .6 + dx * k / q * .4, this.spin[1] * .6 + dy * k / q * .4]; }
    });
    const up = e => {
      if (!pts.delete(e.pointerId)) return; this.canvas.style.cursor = '';
      if (moved > 5 || e.type === 'pointercancel') { if (performance.now() - (this.dragAt ?? 0) > 60) this.spin = [0, 0]; return; }
      const s = this.#hit(e.clientX, e.clientY) ?? (e.pointerType === 'mouse' ? null : this.#near(e.clientX, e.clientY)); if (!s) { last = 0; this.cb.onPick(null); return; }
      const now = performance.now(), dbl = now - last < 380 && lastId === s.id; last = dbl ? 0 : now; lastId = s.id; this.cb.onPick(s.id, dbl);
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { this.pointer = null; this.#hover(null); });
    c.addEventListener('wheel', e => { e.preventDefault(); userMove(); this.push = Math.max(-5, Math.min(5, this.push - Math.sign(e.deltaY) * Math.min(1.2, Math.abs(e.deltaY) / 90))); }, { passive: false });
    c.addEventListener('keydown', e => {
      const seated = this.name?.startsWith('seat:'), dir = { ArrowUp: 'f', ArrowDown: 'b', ArrowLeft: 'l', ArrowRight: 'r' }[e.key];
      if (dir) { e.preventDefault(); if (seated) { if (!e.repeat || !this.anim) this.cb.onStep?.(dir); } else if (dir === 'l' || dir === 'r') { userMove(); this.spin = [dir === 'l' ? 1.1 : -1.1, 0]; } else this.hold(dir, true); }
      if (e.key === '+' || e.key === '=') { userMove(); this.push += 1; } if (e.key === '-') { userMove(); this.push -= 1; }
    });
    const wasd = e => ({ KeyW: 'f', KeyS: 'b', KeyA: 'l', KeyD: 'r' })[e.code];
    addEventListener('keydown', e => { if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input') || document.querySelector('dialog[open]')) return; const d = wasd(e); if (d) this.hold(d, true); });
    addEventListener('keyup', e => { const d = wasd(e) ?? { ArrowUp: 'f', ArrowDown: 'b' }[e.key]; if (d) this.hold(d, false); });
    addEventListener('blur', () => this.held.clear());
  }
  #turn(yaw, pitch) { this.look.yaw += yaw; this.look.pitch = Math.max(-1.35, Math.min(1.2, this.look.pitch + pitch)); }
  // f, b, l, r: walk while held; in a chair, move to the next seat that way
  hold(dir, on) {
    if (!on) return this.held.delete(dir); if (!this.hall) return;
    if (this.name?.startsWith('seat:')) return this.cb.onStep?.(dir);
    this.stopTour(); this.anim = null; this.walked = true; this.spin = [0, 0]; if (this.name !== 'free') { this.name = 'free'; this.cb.onView('free'); } this.held.add(dir);
  }
  #walk(dt) {
    const h = this.held, { yaw, pos } = this.look, f = h.has('f') - h.has('b'), r = h.has('r') - h.has('l'), n = Math.hypot(f, r) || 1, v = 4.2;
    const gx = (-Math.sin(yaw) * f + Math.cos(yaw) * r) / n * v, gz = (-Math.cos(yaw) * f - Math.sin(yaw) * r) / n * v, q = 1 - Math.exp(-dt * 7);
    this.vel.x += (gx - this.vel.x) * q; this.vel.z += (gz - this.vel.z) * q;
    if (!this.walked) return; const H = HALLS[this.hall.id], up = this.hall.id === 'grand' && pos.y > 7.4;
    pos.x = THREE.MathUtils.clamp(pos.x + this.vel.x * dt, -H.width / 2 + 1.7, H.width / 2 - 1.7); pos.z = THREE.MathUtils.clamp(pos.z + this.vel.z * dt, up ? 22.6 : 5.4, H.depth - 1);
    pos.y += (this.#floor(pos.x, pos.z, up) + 1.68 - pos.y) * (1 - Math.exp(-dt * 5)); // feet follow the steps
  }
  #dolly(m) {
    if (this.name?.startsWith('seat:')) { this.zoom = Math.max(.55, Math.min(1.15, this.zoom - m * .06)); return; } // seated: zoom, stay in the chair
    const H = HALLS[this.hall.id], p = this.look.pos.addScaledVector(this.#dir(), m), g = this.hall.id === 'grand';
    this.walked = false; const fl = this.#floor(p.x, p.z); p.x = THREE.MathUtils.clamp(p.x, -H.width / 2 + 2, H.width / 2 - 2); p.z = THREE.MathUtils.clamp(p.z, 2.4, g && p.y < 8 ? 20.3 : H.depth - 1.2);
    p.y = THREE.MathUtils.clamp(p.y, Math.max(1.9, fl + 1.7), H.height - (g ? 2.2 : .5));
  }
  #floor(x, z, up = false) {
    const c = HALLS[this.hall.id].curveZ, d = c === undefined ? z : c + Math.hypot(x, z - c); let y = up ? 6.5 : 0;
    for (const r of this.hall.rows) if (!!r.upper === up && d > r.z - .6) y = Math.max(y, r.y); return y;
  }
  #near(x, y) { // fingers are wide: take the closest seat within 26 px
    let best = null, far = 26; for (const [id, e] of this.hall.index) { const p = this.project(id); if (!p) continue; const d = Math.hypot(p.x - x, p.y + 8 - y); if (d < far) { far = d; best = e.s; } } return best;
  }
  #hit(x, y) {
    if (!this.hall) return null; const b = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera({ x: (x - b.left) / b.width * 2 - 1, y: 1 - (y - b.top) / b.height * 2 }, this.camera); this.raycaster.near = this.name?.startsWith('seat:') ? .7 : 0;
    const h = this.raycaster.intersectObjects(this.hall.boxes, false)[0]; if (!h) return null;
    const o = this.raycaster.intersectObjects(this.hall.occluders, false)[0]; if (o && o.distance < h.distance - .4) return null;
    return h.object.userData.seats[h.instanceId];
  }
  #hover(s) { const id = s?.id ?? null; if (id !== this.hoverId) { this.hoverId = id; this.canvas.style.cursor = id ? 'pointer' : ''; } this.cb.onHover(id, this.pointer); }

  // ---------- frame ----------
  resize() {
    const p = this.canvas.parentElement; this.w = p.clientWidth; this.h = p.clientHeight; if (!this.w || !this.h) return;
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(this.w, this.h, false);
    this.composer.setPixelRatio(this.ratio); this.composer.setSize(this.w, this.h);
    const W = Math.floor(this.w * this.ratio), H = Math.floor(this.h * this.ratio); this.stage.setSize(W, H); this.bloom.setSize(W / 2, H / 2); this.#lens();
  }
  draw(dt) { const r = this.renderer; r.setRenderTarget(this.stage); r.render(this.scene, this.camera); r.setRenderTarget(null); this.composer.render(dt); }
  setOffset(x, y) { this.offsetGoal = { x, y }; }
  #lens() {
    const c = this.camera, freeW = this.w - Math.abs(this.offset.x) * 2, freeH = this.h - Math.abs(this.offset.y) * 2;
    const seat = this.name?.startsWith('seat:'), hf = (seat ? 72 : 84) * Math.PI / 180, a = Math.max(.3, freeW / Math.max(1, freeH));
    let vf = 2 * Math.atan(Math.tan(hf / 2) / a); vf = Math.min(vf, 78 * Math.PI / 180); vf = 2 * Math.atan(Math.tan(vf / 2) * (this.h / Math.max(1, freeH)));
    const f = Math.min(108, vf * 180 / Math.PI) * (this.zoom ?? 1); this.fov = this.fov === undefined ? f : this.fov + (f - this.fov) * .1;
    c.fov = this.fov; c.aspect = this.w / this.h; c.setViewOffset(this.w, this.h, this.offset.x, this.offset.y, this.w, this.h);
  }
  #sample() {
    const src = this.source?.(); if (!src) return; const g = this.sctx;
    try { g.drawImage(src, 0, 0, 6, 3); } catch { return; }
    const d = g.getImageData(0, 0, 6, 3).data, c = new THREE.Color();
    for (let k = 0; k < 3; k++) {
      let r = 0, gg = 0, b = 0; for (let y = 0; y < 3; y++) for (let x = k * 2; x < k * 2 + 2; x++) { const i = (y * 6 + x) * 4; c.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); r += c.r; gg += c.g; b += c.b; }
      this.target.scr[k].setRGB(r / 6, gg / 6, b / 6);
    }
  }
  #frame(now) {
    const raw = (now - this.clock) / 1000, dt = Math.min(.05, raw); this.clock = now; if (!this.hall || !this.w) return;
    // keep it smooth: step quality down if the machine drops below 25 fps (a browser capped at 30 is not a slow machine)
    if (raw < .5) { this.slow = raw > .040 ? this.slow + 1 : Math.max(0, this.slow - .5); if (this.slow > 50 && this.stage.samples > 2) { this.stage.samples = 2; this.stage.dispose(); this.slow = 0; } else if (this.slow > 50 && this.ratio > .75) { this.ratio = Math.max(.75, this.ratio * .8); this.slow = 0; if (this.ratio < .95) this.bloom.enabled = false; this.resize(); } }
    // and back up once it has been comfortably fast for a while (a few tries, so it never oscillates)
    this.fast = raw < .0185 ? (this.fast ?? 0) + 1 : Math.max(0, (this.fast ?? 0) - 4);
    if (this.fast > 420 && (this.climbs ?? 0) < 4) { const top = Math.min(devicePixelRatio, this.maxRatio); this.fast = 0; if (this.ratio < top) { this.climbs = (this.climbs ?? 0) + 1; this.ratio = Math.min(top, this.ratio * 1.25); if (this.ratio >= .95) this.bloom.enabled = true; this.resize(); } }
    const L = this.look, u = this.uniforms;
    if (this.anim) {
      const a = this.anim; a.t = Math.min(1, a.t + dt / a.dur); const k = ease(a.t);
      L.pos.lerpVectors(a.p0, a.p1, k); L.pos.y += a.lift * Math.sin(Math.PI * k) * (this.hall.id === 'grand' ? .35 : 1); L.yaw = a.y0 + a.dy * k; L.pitch = a.a0 + (a.a1 - a.a0) * k; if (a.t === 1) this.anim = null;
    } else if (this.tourPath) {
      const T = this.tourPath; T.t = Math.min(1, T.t + dt / T.dur); const k = T.t * T.t * (3 - 2 * T.t) * .5 + T.t * .5;
      T.p.getPoint(k, L.pos); const l = T.l.getPoint(k).sub(L.pos); L.yaw = Math.atan2(-l.x, -l.z); L.pitch = Math.atan2(l.y, Math.hypot(l.x, l.z)); if (T.t === 1) { this.stopTour(); this.name = 'overview'; this.cb.onView('overview'); }
    }
    else {
      const [sx, sy] = this.spin; if (Math.abs(sx) + Math.abs(sy) > .01) { if (!this.canvas.style.cursor.includes('grabbing')) this.#turn(sx * dt, sy * dt); const k = Math.exp(-dt * 4.5); this.spin = [sx * k, sy * k]; }
      if (Math.abs(this.push) > .002) { const m = this.push * (1 - Math.exp(-dt * 9)); this.push -= m; this.#dolly(m); }
      this.#walk(dt);
    }
    if (this.offsetGoal) for (const k of ['x', 'y']) this.offset[k] += (this.offsetGoal[k] - this.offset[k]) * Math.min(1, dt * 7);
    this.#lens(); this.camera.position.copy(L.pos); this.camera.rotation.set(L.pitch, L.yaw, 0, 'YXZ'); this.camera.updateMatrixWorld();
    u.uTime.value = reduced.matches ? 0 : now / 1000;
    if (now - (this.sampled ?? 0) > 90) { this.sampled = now; this.#sample(); }
    const q = 1 - Math.exp(-dt * 4), T = this.target; u.uHouse.value.lerp(T.house, q); u.uNeon.value.lerp(T.neon, q); u.uMood.value.lerp(T.mood, q);
    T.scr.forEach((c, i) => u.uScr.value[i].lerp(c, 1 - Math.exp(-dt * 9)));
    if (this.wipe) { const k = this.screenMat.uniforms.k; k.value = Math.min(1, k.value + dt * 1.1); if (k.value === 1) this.wipe = false; }
    for (const e of this.hall.moving) {
      let rest = true; for (let i = 0; i < 4; i++) { const d = e.goal[i] - e.cur[i]; if (Math.abs(d) > .003) { e.cur[i] += d * Math.min(1, dt * 10); rest = false; } else e.cur[i] = e.goal[i]; }
      if (rest) this.hall.moving.delete(e);
    }
    if (this.pointer && !this.anim && !this.tourPath && now - (this.hovered ?? 0) > 45) { this.hovered = now; this.#hover(this.#hit(...this.pointer)); }
    else if ((this.anim || this.tourPath) && this.hoverId) this.#hover(null);
    this.#seatsInView(); this.draw(dt); this.#peek(); this.onFrame?.();
  }
}
export { CLASSES };
