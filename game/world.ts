import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SHOULDER, pointAt, type Track } from "@/racer-server/src/shared/tracks";
import { setLiteReflections } from "./carModel";
import { THEMES, type Theme } from "./themes";

/** Seeded so every player sees the same scenery. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise2(x: number, z: number) {
  const h = (i: number, j: number) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const xi = Math.floor(x), zi = Math.floor(z), f = x - xi, g = z - zi;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return (h(xi, zi) * (1 - u) + h(xi + 1, zi) * u) * (1 - v) + (h(xi, zi + 1) * (1 - u) + h(xi + 1, zi + 1) * u) * v;
}
const fbm = (x: number, z: number) => noise2(x, z) * 0.55 + noise2(x * 2.1, z * 2.1) * 0.28 + noise2(x * 4.3, z * 4.3) * 0.17;
const smooth = THREE.MathUtils.smoothstep;

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Extrude a cross-section of [lateral, height] points, listed left to right, along the track. */
function ribbon(track: Track, section: [number, number][], vLength: number) {
  const n = section.length, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const repeats = Math.max(1, Math.round(track.length / vLength));
  for (let i = 0; i <= track.count; i++) {
    const k = i % track.count, rx = -track.tz[k], rz = track.tx[k];
    section.forEach(([l, h], j) => {
      pos.push(track.x[k] + rx * l, track.y[k] + h, track.z[k] + rz * l);
      uv.push(j / (n - 1), (i / track.count) * repeats);
    });
    if (i < track.count) for (let j = 0; j < n - 1; j++) {
      const a = i * n + j, c = a + n;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function skyMaterial(t: Theme) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: {
      top: { value: new THREE.Color(t.sky.top) }, mid: { value: new THREE.Color(t.sky.mid) }, horizon: { value: new THREE.Color(t.sky.horizon) },
      sun: { value: new THREE.Color(t.sky.sun) }, dir: { value: new THREE.Vector3(...t.sunDir).normalize() },
      stars: { value: t.sky.stars }, clouds: { value: t.sky.clouds },
    },
    vertexShader: "varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; }",
    fragmentShader: `
      varying vec3 d; uniform vec3 top, mid, horizon, sun, dir; uniform float stars, clouds;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a*n(p); p = p*2.03 + 17.; a *= .5; } return v; }
      void main(){
        vec3 v = normalize(d); float y = max(v.y, 0.);
        vec3 c = mix(horizon, mid, smoothstep(0., .22, y)); c = mix(c, top, smoothstep(.12, .75, y));
        float s = max(dot(v, dir), 0.);
        c += sun * (pow(s, 900.) * 6. + pow(s, 60.) * .35 + pow(s, 8.) * .16);
        if (v.y > .015) {
          vec2 p = v.xz / (v.y + .12);
          float m = smoothstep(.5, .85, fbm(p * 1.3)) * smoothstep(.015, .2, v.y) * clouds;
          c = mix(c, mix(mid, sun, .55) * (1. + .5 * pow(s, 4.)), m * .8);
          vec2 q = v.xz / (v.y + .4) * 90.; vec2 g = floor(q);
          c += stars * step(.992, h(g)) * smoothstep(.45, .1, length(fract(q) - .5)) * (.4 + h(g + 7.)) * smoothstep(.05, .3, v.y);
        }
        gl_FragColor = vec4(c, 1.);
      }`,
  });
}

function roadTexture(t: Theme, width: number, wet: boolean) {
  const W = 512, H = 1024; // covers the road's width by 24 m
  return canvasTexture(W, H, (g) => {
    const r = seeded(7);
    g.fillStyle = t.road; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 26000; i++) {
      const v = r();
      g.fillStyle = v > 0.5 ? `rgba(255,255,255,${r() * 0.07})` : `rgba(0,0,0,${r() * 0.16})`;
      g.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2);
    }
    for (const x of [0.2, 0.36, 0.64, 0.8]) { // rubbered-in racing line
      const s = g.createLinearGradient(W * x - 30, 0, W * x + 30, 0);
      s.addColorStop(0, "rgba(0,0,0,0)"); s.addColorStop(0.5, "rgba(0,0,0,.2)"); s.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = s; g.fillRect(W * x - 30, 0, 60, H);
    }
    const m = W / width;
    g.fillStyle = wet ? "#cfe8ff" : "#e9e9e4";
    g.fillRect(0.35 * m, 0, 0.22 * m, H); g.fillRect(W - 0.57 * m, 0, 0.22 * m, H);
    g.fillStyle = wet ? "#ffd65a" : "rgba(240,240,232,.85)";
    for (const x of [1 / 3, 2 / 3]) for (let k = 0; k < 2; k++) g.fillRect(W * x - 0.08 * m, k * (H / 2), 0.16 * m, H * 0.17);
  });
}

type Place = { x: number; y: number; z: number; rot: number; scale: number; tint?: THREE.Color; sy?: number };

function instances(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], places: Place[], cast = true) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, places.length));
  mesh.count = places.length;
  const o = new THREE.Object3D();
  places.forEach((p, i) => {
    o.position.set(p.x, p.y, p.z); o.rotation.set(0, p.rot, 0); o.scale.set(p.scale, p.sy ?? p.scale, p.scale);
    o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
    if (p.tint) mesh.setColorAt(i, p.tint);
  });
  mesh.castShadow = cast; mesh.receiveShadow = false;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Bake a flat colour into a geometry so several parts can share one material. */
function tinted(g: THREE.BufferGeometry, color: string, top?: string) {
  const q = g.index ? g.toNonIndexed() : g, n = q.attributes.position.count;
  const a = new THREE.Color(color), b = new THREE.Color(top ?? color), c = new THREE.Color(), out = new Float32Array(n * 3);
  q.computeBoundingBox();
  const { min, max } = q.boundingBox!;
  for (let i = 0; i < n; i++) c.lerpColors(a, b, (q.attributes.position.getY(i) - min.y) / (max.y - min.y || 1)).toArray(out, i * 3);
  q.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return q;
}

function palmGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -1, 0), new THREE.Vector3(0.3, 3, 0), new THREE.Vector3(1.1, 7.5, 0)]);
  parts.push(tinted(new THREE.TubeGeometry(curve, 6, 0.2, 6), "#6b4a2f", "#9a7650"));
  for (let i = 0; i < 9; i++) {
    const pos: number[] = [], idx: number[] = [], len = 3.3 + (i % 3) * 0.4;
    for (let k = 0; k <= 5; k++) {
      const f = k / 5, w = 0.55 * Math.sin(Math.PI * Math.min(1, f * 0.9 + 0.12)), y = 0.9 * f - 2.5 * f * f;
      pos.push(f * len, y - w * 0.45, w, f * len, y, 0, f * len, y - w * 0.45, -w);
      if (k < 5) for (const j of [0, 1]) { const a = k * 3 + j; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    g.rotateY((i / 9) * Math.PI * 2 + (i % 2) * 0.2); g.translate(1.1, 7.45, 0);
    parts.push(tinted(g, i % 2 ? "#3f7d2f" : "#2f6a2a", "#7fae45"));
  }
  return mergeGeometries(parts)!;
}

function pineGeometry() {
  const parts = [tinted(new THREE.CylinderGeometry(0.18, 0.28, 2, 6).translate(0, 0.4, 0), "#4d382a")];
  for (let i = 0; i < 4; i++) {
    const r = 2.1 - i * 0.46;
    parts.push(tinted(new THREE.ConeGeometry(r, 2.6, 9).rotateY(i).translate(0, 2.3 + i * 1.45, 0), "#1c4434", i > 1 ? "#ffffff" : "#c9dbe6"));
  }
  return mergeGeometries(parts)!;
}

function rockGeometry(seed: number, color: string, top: string) {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.7 + 0.55 * noise2(x * 1.7 + seed, z * 1.7 + y * 1.3 + seed);
    p.setXYZ(i, x * k, y * k * 0.75, z * k);
  }
  g.computeVertexNormals();
  return tinted(g, color, top);
}

function mesaGeometry(seed: number) {
  const g = new THREE.CylinderGeometry(0.72, 1, 1, 26, 14), q = g.attributes.position;
  for (let i = 0; i < q.count; i++) {
    const x = q.getX(i), y = q.getY(i), z = q.getZ(i), a = Math.atan2(z, x);
    if (Math.hypot(x, z) < 0.05) continue;
    const k = 0.78 + 0.42 * noise2(Math.cos(a) * 2.4 + seed, Math.sin(a) * 2.4 + seed) + 0.06 * Math.sin(y * 26);
    q.setXYZ(i, x * k, y + 0.5, z * k);
  }
  g.computeVertexNormals();
  const f = g.toNonIndexed(), n = f.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color();
  const bands = ["#8a3f22", "#b55c30", "#c97a45", "#a04a28", "#d08a52"].map((b) => new THREE.Color(b));
  for (let i = 0; i < n; i++) {
    const y = f.attributes.position.getY(i);
    c.copy(bands[Math.min(4, Math.max(0, Math.floor((y * 11 + 0.2) % 5)))]).toArray(col, i * 3);
  }
  f.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return f;
}

function cactusGeometry() {
  const arm = (x: number, y: number, h: number) => [
    new THREE.CapsuleGeometry(0.17, h, 3, 7).translate(x, y + h / 2, 0),
    new THREE.CapsuleGeometry(0.15, Math.abs(x), 3, 6).rotateZ(Math.PI / 2).translate(x / 2, y, 0),
  ];
  return mergeGeometries([new THREE.CapsuleGeometry(0.28, 3.4, 4, 8).translate(0, 1.7, 0), ...arm(0.8, 1.6, 1.1), ...arm(-0.75, 2.1, 0.8)]
    .map((g) => tinted(g, "#3f6b3a", "#6c9a52")))!;
}

export interface World {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  theme: Theme;
  pickups: THREE.InstancedMesh;
  update(time: number): void;
  dispose(): void;
}

/** `lite` swaps in cheaper materials and thins the scenery out for slow graphics cards. */
export function buildWorld(track: Track, renderer: THREE.WebGLRenderer, lite: boolean): World {
  const id = track.def.theme, theme = THEMES[id], night = id === "neon";
  const scene = new THREE.Scene(), rnd = seeded(track.count);
  scene.fog = new THREE.FogExp2(theme.fog, theme.fogDensity);

  // The sky is drawn once into a cube map; its cloud shader is too costly to run every frame.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMaterial(theme));
  const skyMap = new THREE.WebGLCubeRenderTarget(lite ? 512 : 1024, { type: THREE.HalfFloatType, generateMipmaps: false });
  const skyScene = new THREE.Scene();
  skyScene.add(sky);
  new THREE.CubeCamera(0.1, 10, skyMap).update(renderer, skyScene);
  scene.background = skyMap.texture;
  if (lite) setLiteReflections(skyMap.texture);

  // Reflections on the cars come from the sky plus a few soft "studio" panels.
  const envScene = new THREE.Scene();
  envScene.add(sky);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 24).rotateX(-Math.PI / 2).translate(0, -2, 0), new THREE.MeshBasicMaterial({ color: theme.ground }));
  envScene.add(floor);
  if (night) for (const [i, c] of ["#ff2bd6", "#00e5ff", "#7a5cff", "#ff8a00"].entries()) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(9, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(5), side: THREE.DoubleSide }));
    panel.position.set(Math.cos(i * 1.57 + 0.6) * 12, 4 + i, Math.sin(i * 1.57 + 0.6) * 12); panel.lookAt(0, 0, 0);
    envScene.add(panel);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(envScene, 0.02, 0.1, 100);
  pmrem.dispose(); sky.geometry.dispose(); sky.material.dispose();
  scene.environment = env.texture;
  scene.environmentIntensity = night ? 0.9 : 0.55;

  scene.add(new THREE.HemisphereLight(theme.hemiSky, theme.hemiGround, theme.hemiIntensity));
  const sun = new THREE.DirectionalLight(theme.sunColor, theme.sunIntensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -55; cam.right = cam.top = 55; cam.near = 10; cam.far = 320;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);

  const std = ({ roughness = 0.8, metalness = 0, ...o }: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial => {
    if (!lite) return new THREE.MeshStandardMaterial({ roughness, metalness, ...o });
    const { normalMap: _n, normalScale: _s, envMapIntensity: _e, ...plain } = o;
    return new THREE.MeshLambertMaterial(plain as THREE.MeshLambertMaterialParameters);
  };

  /** Big flat surfaces at night would otherwise mirror the neon panels as huge blobs. */
  const dim = <T extends THREE.Material>(m: T) => {
    if (night && m instanceof THREE.MeshStandardMaterial) { m.envMap = env.texture; m.envMapIntensity = 0.3; }
    return m;
  };

  // ---- Road, kerbs, barriers -------------------------------------------------
  const H = track.halfWidth, E = H + SHOULDER;
  const road = new THREE.Mesh(ribbon(track, [[-H, 0], [H, 0]], 24), dim(std({
    map: roadTexture(theme, track.def.width, night), roughness: theme.roadRoughness, metalness: night ? 0.25 : 0,
    color: lite ? "#ffffff" : "#e6e6e6",
  })));
  road.receiveShadow = true;
  scene.add(road);

  const kerb = canvasTexture(8, 64, (g) => { g.fillStyle = "#f3f3f3"; g.fillRect(0, 0, 8, 64); g.fillStyle = night ? "#c4128f" : "#d32222"; g.fillRect(0, 0, 8, 32); });
  const gravel = canvasTexture(128, 128, (g) => {
    g.fillStyle = "#" + new THREE.Color(theme.ground).lerp(new THREE.Color(theme.road), 0.45).getHexString(); g.fillRect(0, 0, 128, 128);
    const r = seeded(3);
    for (let i = 0; i < 2200; i++) { g.fillStyle = r() > 0.5 ? "rgba(255,255,255,.12)" : "rgba(0,0,0,.16)"; g.fillRect(r() * 128, r() * 128, 2, 2); }
  });
  const wall = canvasTexture(16, 256, (g) => {
    g.fillStyle = theme.barrier[0]; g.fillRect(0, 0, 16, 256);
    g.fillStyle = theme.barrier[1]; g.fillRect(0, 0, 16, 96);
    g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(0, 0, 2, 256);
  });
  const kerbMat = std({ map: kerb, roughness: 0.6 }), gravelMat = std({ map: gravel, roughness: 1 });
  const wallMat = std({ map: wall, side: THREE.DoubleSide, roughness: 0.55 }), skirtMat = std({ color: theme.cliff, roughness: 1, side: THREE.DoubleSide });
  const glowMat = theme.glow ? new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.glow).multiplyScalar(2.2), side: THREE.DoubleSide }) : null;
  const pinkMat = theme.glow ? new THREE.MeshBasicMaterial({ color: new THREE.Color("#ff2bd6").multiplyScalar(2.2), side: THREE.DoubleSide }) : null;
  for (const s of [-1, 1]) {
    const strip = (pts: [number, number][]) => pts.map(([l, h]): [number, number] => [l * s, h]).sort((a, b) => a[0] - b[0]);
    const add = (pts: [number, number][], v: number, mat: THREE.Material, shadow = true) => {
      const m = new THREE.Mesh(ribbon(track, pts, v), mat);
      m.receiveShadow = shadow; scene.add(m);
      return m;
    };
    add(strip([[H - 0.02, 0.01], [H + 0.45, 0.07], [H + 0.9, 0.01]]), 4, kerbMat);
    add(strip([[H + 0.9, 0], [E, 0]]), 6, gravelMat);
    const profile: [number, number][] = [[E, 0], [E + 0.08, 0.95], [E + 0.42, 0.95], [E + 0.5, -0.3]];
    add(s > 0 ? profile : profile.map(([l, h]): [number, number] => [-l, h]).reverse(), 12, wallMat).castShadow = true;
    add(strip([[E + 0.45, -0.1], [E + 5, -2.2], [E + 16, -9]]), 20, skirtMat);
    const glow = s > 0 ? glowMat : pinkMat;
    if (glow) add(strip([[E + 0.06, 1.0], [E + 0.2, 1.02]]), 20, glow, false);
  }

  // ---- Terrain ---------------------------------------------------------------
  const cx = (Math.min(...track.x) + Math.max(...track.x)) / 2, cz = (Math.min(...track.z) + Math.max(...track.z)) / 2;
  const nearest = (x: number, z: number) => {
    let d = Infinity, w = 0, y = 0;
    for (let i = 0; i < track.count; i += 2) {
      const q = (x - track.x[i]) ** 2 + (z - track.z[i]) ** 2;
      if (q < d) d = q;
      const k = 1 / (q + 60) ** 2; w += k; y += k * track.y[i];
    }
    return { d: Math.sqrt(d), y: y / w };
  };
  const seaSide = (x: number, z: number) => smooth(-(x - cx) * 0.7 - (z - cz) * 0.55, 250, 520); // towards the sunset
  const heightAt = (x: number, z: number, n = nearest(x, z)) => {
    const away = smooth(n.d, E + 12, E + 190);
    let y = n.y - 1.6 - 1.4 * smooth(n.d, E, E + 12);
    y += (fbm(x * 0.006, z * 0.006) - 0.28) * theme.hills * 2.2 * away + (fbm(x * 0.03, z * 0.03) - 0.4) * 5 * away * (theme.hills ? 1 : 0);
    if (id === "coast") y = THREE.MathUtils.lerp(y, -14, seaSide(x, z) * smooth(n.d, E + 6, E + 60));
    return y;
  };
  const SIZE = 2000, SEG = 190, tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG).rotateX(-Math.PI / 2).translate(cx, 0, cz);
  {
    const p = tg.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
    const A = new THREE.Color(theme.ground), B = new THREE.Color(theme.groundAlt), C = new THREE.Color(theme.cliff);
    for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)));
    tg.computeVertexNormals();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), y = p.getY(i);
      let mix = smooth(fbm(x * 0.02 + 9, z * 0.02), 0.35, 0.65);
      if (id === "coast") mix = Math.max(mix * 0.35, 1 - smooth(y, 1, 5)); // sand by the water
      c.lerpColors(A, B, mix).lerp(C, 1 - smooth(tg.attributes.normal.getY(i), 0.72, 0.9));
      c.multiplyScalar(0.88 + 0.24 * noise2(x * 0.11, z * 0.11)).toArray(col, i * 3);
    }
    tg.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const ground = new THREE.Mesh(tg, dim(std({ vertexColors: true, roughness: 1 })));
    ground.receiveShadow = true; scene.add(ground);
  }

  let water: ReturnType<typeof std> | null = null;
  if (id === "coast") {
    const ripples = canvasTexture(256, 256, (g) => {
      const img = g.createImageData(256, 256), w = (x: number, y: number) => {
        let v = 0; // whole wave counts, so the texture tiles
        for (const [a, b, k] of [[2, 5, 1], [5, -3, 0.8], [-4, 9, 0.6], [11, 2, 0.45], [-9, -13, 0.4], [17, 8, 0.3], [-6, 21, 0.3]]) v += k * Math.sin(((a * x + b * y) / 256) * Math.PI * 2 + a);
        return v;
      };
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
        const i = (y * 256 + x) * 4;
        img.data[i] = 128 + (w(x + 1, y) - w(x - 1, y)) * 70; img.data[i + 1] = 128 + (w(x, y + 1) - w(x, y - 1)) * 70; img.data[i + 2] = 255; img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    }, false);
    ripples.repeat.set(71, 53);
    water = std({ color: "#1c5f78", roughness: 0.12, metalness: 0.35, normalMap: ripples, normalScale: new THREE.Vector2(0.3, 0.3) });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), water);
    sea.position.set(cx, -1.5, cz); scene.add(sea);
  }

  // ---- Props -----------------------------------------------------------------
  const vc = std({ vertexColors: true, roughness: 0.9 }), leafy = std({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  /** Scatter things beside the track, never on it. */
  const scatter = (n: number, min: number, max: number, make: (x: number, y: number, z: number, d: number) => Place | null, clear = min) => {
    const out: Place[] = [];
    for (let i = 0; i < n * (lite ? 0.45 : 1); i++) {
      const p = pointAt(track, rnd() * track.length, (rnd() < 0.5 ? -1 : 1) * (E + min + rnd() * (max - min)));
      const near = nearest(p.x, p.z);
      if (near.d < E + clear) continue;
      const y = heightAt(p.x, p.z, near);
      if (id === "coast" && y < 0.4) continue;
      const q = make(p.x, y, p.z, near.d);
      if (q) out.push(q);
    }
    return out;
  };
  const spin = () => rnd() * Math.PI * 2;
  /** Regularly spaced trackside items. */
  const alongside = (every: number, lateral: number, both = true) => {
    const out: Place[] = [], n = Math.floor(track.length / every);
    for (let i = 0; i < n; i++) for (const s of both ? [-1, 1] : [i % 2 ? 1 : -1]) {
      const p = pointAt(track, (i + 0.5) * (track.length / n), s * lateral);
      if (nearest(p.x, p.z).d > E) out.push({ x: p.x, y: p.y, z: p.z, rot: p.heading + (s > 0 ? Math.PI : 0), scale: 1 });
    }
    return out;
  };

  if (id === "coast") {
    scene.add(instances(palmGeometry(), leafy, [
      ...alongside(34, E + 3.4).map((p) => ({ ...p, y: p.y - 1, rot: spin(), scale: 0.95 + rnd() * 0.4 })),
      ...scatter(420, 8, 150, (x, y, z) => ({ x, y, z, rot: spin(), scale: 0.8 + rnd() * 0.6 }))]));
    scene.add(instances(rockGeometry(2, "#7d6a55", "#c7ad8b"), vc, scatter(150, 6, 130, (x, y, z) => ({ x, y, z, rot: spin(), scale: 0.8 + rnd() * 3 }))));
    const villa = mergeGeometries([
      tinted(new THREE.BoxGeometry(14, 5, 10).translate(0, 1.5, 0), "#e9ded0", "#fff8ee"), tinted(new THREE.BoxGeometry(8, 4, 8).translate(-2, 5.8, 0), "#f3e8da"),
      tinted(new THREE.BoxGeometry(15, 0.4, 11).translate(0, 4.1, 0), "#c8623c"), tinted(new THREE.BoxGeometry(9, 0.4, 9).translate(-2, 8, 0), "#c8623c"),
      ...[-4.5, -1.5, 1.5, 4.5].map((x) => tinted(new THREE.BoxGeometry(1.8, 2.2, 10.1).translate(x, 1.9, 0), "#23405a"))])!;
    scene.add(instances(villa, vc, scatter(70, 26, 130, (x, y, z) => ({ x, y, z, rot: spin(), scale: 0.9 + rnd() * 0.5 }), 20)));
  }
  if (id === "alpine") {
    scene.add(instances(pineGeometry(), vc, scatter(1500, 5, 190, (x, y, z) => ({ x, y: y - 0.4, z, rot: spin(), scale: 0.9 + rnd() * 1.1 }))));
    scene.add(instances(rockGeometry(5, "#59606b", "#f4f8fc"), vc, scatter(220, 5, 160, (x, y, z) => ({ x, y, z, rot: spin(), scale: 1 + rnd() * 4.5 }), 8)));
    const cabin = mergeGeometries([tinted(new THREE.BoxGeometry(8, 4, 7).translate(0, 1.5, 0), "#5e3d26", "#80543a"),
      tinted(new THREE.CylinderGeometry(0.1, 5.6, 3.6, 4, 1).rotateY(Math.PI / 4).translate(0, 5.2, 0), "#f3f8fd"),
      ...[-2, 2].map((x) => tinted(new THREE.BoxGeometry(1.4, 1.4, 7.1).translate(x, 1.9, 0), "#ffcf7a"))])!;
    scene.add(instances(cabin, vc, scatter(45, 16, 80, (x, y, z) => ({ x, y, z, rot: spin(), scale: 1 + rnd() * 0.4 }), 14)));
  }
  if (id === "canyon") {
    for (const seed of [1, 7]) scene.add(instances(mesaGeometry(seed), vc, scatter(46, 46, 300, (x, y, z, d) => {
      const r = 16 + rnd() * Math.min(46, d * 0.22);
      return d > r * 1.35 + E + 5 ? { x, y: y - 8, z, rot: spin(), scale: r, sy: 34 + rnd() * 75 } : null;
    })));
    scene.add(instances(rockGeometry(4, "#8c4526", "#d68f58"), vc, scatter(420, 4, 170, (x, y, z) => ({ x, y, z, rot: spin(), scale: 0.6 + rnd() * rnd() * 7 }), 9)));
    scene.add(instances(cactusGeometry(), vc, scatter(260, 4, 120, (x, y, z) => ({ x, y: y - 0.3, z, rot: spin(), scale: 0.8 + rnd() * 0.8 }))));
  }
  if (night) {
    const windows = canvasTexture(256, 512, (g) => {
      const r = seeded(11);
      g.fillStyle = "#000"; g.fillRect(0, 0, 256, 512);
      for (let y = 0; y < 32; y++) { const lit = r() < 0.12; for (let x = 0; x < 16; x++) if (lit || r() < 0.36) {
        g.fillStyle = ["#ffd9a0", "#ffe9c9", "#9fd8ff", "#c8b6ff"][Math.floor(r() * 4)]; g.globalAlpha = 0.25 + r() * 0.75;
        g.fillRect(x * 16 + 3, y * 16 + 4, 10, 8);
      } }
      g.globalAlpha = 1;
    });
    const tower = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), uv = tower.attributes.uv;
    for (let i = 8; i < 16; i++) uv.setXY(i, 0, 0); // plain roofs
    const facade = std({ color: "#23243a", emissive: "#ffffff", emissiveMap: windows, emissiveIntensity: 1.15, roughness: 0.4, metalness: 0.4 });
    const blocks = scatter(420, 14, 260, (x, y, z, d) => {
      const w = 16 + rnd() * 18;
      return d > E + w * 0.75 + 3 ? { x, y: y - 4, z, rot: Math.floor(rnd() * 4) * (Math.PI / 2) + 0.2, scale: w, sy: 24 + rnd() * rnd() * 130 + Math.min(50, d * 0.18) } : null;
    });
    scene.add(instances(tower, facade, blocks, false));
    const rims = ["#00e5ff", "#ff2bd6", "#8a5cff", "#ffb000"];
    rims.forEach((c, k) => {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2) });
      const chosen = blocks.filter((_, i) => i % 8 === k);
      scene.add(instances(new THREE.BoxGeometry(1.03, 1, 1.03), mat, chosen.map((b) => ({ ...b, y: b.y + b.sy! - 1.5, sy: 0.9 })), false));
      const sign = new THREE.BoxGeometry(0.06, 0.45, 0.16).translate(0.53, 0.55, 0.3);
      scene.add(instances(sign, mat, chosen, false));
    });
  }

  if (id !== "canyon") { // street lights
    const pole = mergeGeometries([new THREE.CylinderGeometry(0.08, 0.13, 8, 6).translate(0, 4, 0), new THREE.BoxGeometry(0.12, 0.12, 3).translate(0, 8, 1.4)])!;
    const posts = alongside(night ? 44 : 66, E + 1.1, night);
    scene.add(instances(pole, std({ color: "#3a3f48", metalness: 0.6, roughness: 0.5 }), posts));
    scene.add(instances(new THREE.BoxGeometry(0.4, 0.1, 1.3).translate(0, 7.92, 2.3),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(night ? "#d8c4ff" : "#fff4dd").multiplyScalar(night ? 4 : 1) }), posts, false));
    if (night) { // pools of light, painted on rather than lit, to stay fast
      const pool = canvasTexture(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, "rgba(255,255,255,.55)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
      const mat = new THREE.MeshBasicMaterial({ map: pool, color: "#7e6cff", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
      scene.add(instances(new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2).translate(0, 0.06, 7), mat, posts, false));
    }
  }

  // Chevron boards on the outside of tight corners.
  const chevron = canvasTexture(256, 64, (g) => {
    g.fillStyle = "#101216"; g.fillRect(0, 0, 256, 64); g.strokeStyle = night ? "#00e5ff" : "#ffc400"; g.lineWidth = 13;
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(18 + i * 62, 6); g.lineTo(44 + i * 62, 32); g.lineTo(18 + i * 62, 58); g.stroke(); }
  });
  const boards: Record<"left" | "right", Place[]> = { left: [], right: [] };
  for (let i = 0; i < track.count; i += 5) if (Math.abs(track.curve[i]) > 1 / 130) {
    const right = track.curve[i] > 0, p = pointAt(track, i * track.step, (right ? -1 : 1) * (E + 0.9));
    boards[right ? "right" : "left"].push({ x: p.x, y: p.y + 0.9, z: p.z, rot: p.heading + (right ? -1 : 1) * (Math.PI / 2 + 0.5) + Math.PI, scale: 1 });
  }
  for (const side of ["left", "right"] as const) {
    const g = new THREE.PlaneGeometry(4.6, 1.2).translate(0, 0.75, 0), u = g.attributes.uv;
    if (side === "left") for (let i = 0; i < 4; i++) u.setX(i, 1 - u.getX(i));
    scene.add(instances(g, std({ map: chevron, emissive: "#ffffff", emissiveMap: chevron, emissiveIntensity: night ? 1.6 : 0.25, side: THREE.DoubleSide }), boards[side]));
  }

  // Start line and gantry.
  {
    const p = pointAt(track, 0, 0), gate = new THREE.Group();
    gate.position.set(p.x, p.y, p.z); gate.rotation.y = p.heading;
    const checks = canvasTexture(256, 32, (g) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? "#111" : "#f5f5f5"; g.fillRect(x * 16, y * 16, 16, 16); } });
    const line = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2.4).rotateX(-Math.PI / 2), std({ map: checks, polygonOffset: true, polygonOffsetFactor: -3 }));
    line.position.y = 0.03; line.receiveShadow = true;
    const banner = canvasTexture(1024, 128, (g) => {
      const c = g.createLinearGradient(0, 0, 1024, 0); c.addColorStop(0, "#ff2e63"); c.addColorStop(0.5, "#ff8a00"); c.addColorStop(1, "#ff2e63");
      g.fillStyle = c; g.fillRect(0, 0, 1024, 128); g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = "italic 900 84px Arial"; g.fillText(track.def.name.toUpperCase(), 512, 68);
      for (let x = 0; x < 4; x++) for (let y = 0; y < 8; y++) for (const o of [0, 960]) { g.fillStyle = (x + y) % 2 ? "#111" : "#fff"; g.fillRect(o + x * 16, y * 16, 16, 16); }
    });
    const bannerMat = std({ map: banner, emissive: "#ffffff", emissiveMap: banner, emissiveIntensity: night ? 1 : 0.3 });
    const frame = std({ color: "#22262e", metalness: 0.7, roughness: 0.4 });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(2 * E + 2, 2.3, 0.7), [frame, frame, frame, frame, bannerMat, bannerMat]);
    beam.position.y = 8; beam.castShadow = true;
    gate.add(line, beam);
    for (const s of [-1, 1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.9, 9.2, 0.9), frame); leg.position.set(s * (E + 0.9), 4.4, 0); leg.castShadow = true; gate.add(leg); }
    scene.add(gate);
  }

  // Nitro canisters.
  const can = mergeGeometries([new THREE.CylinderGeometry(0.42, 0.42, 1.25, 14), new THREE.CylinderGeometry(0.16, 0.36, 0.35, 14).translate(0, 0.78, 0), new THREE.TorusGeometry(1.05, 0.05, 6, 32)])!;
  const pickups = new THREE.InstancedMesh(can, new THREE.MeshStandardMaterial({ color: "#0a7cff", emissive: "#1aa0ff", emissiveIntensity: 2.2, metalness: 0.4, roughness: 0.3 }), track.pickups.length);
  pickups.instanceMatrix.setUsage(THREE.DynamicDrawUsage); pickups.frustumCulled = false;
  scene.add(pickups);

  // Nothing here moves, so skip the per-frame matrix work.
  scene.traverse((o) => { if (o !== sun && o !== sun.target) { o.updateMatrix(); o.matrixAutoUpdate = false; } });
  scene.matrixAutoUpdate = true;

  return {
    scene, sun, theme, pickups,
    update(time) {
      if (water?.normalMap) water.normalMap.offset.set(time * 0.012, time * 0.02);
    },
    dispose() {
      env.dispose(); skyMap.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.userData.keep) return;
        m.geometry.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
          mat.dispose();
        }
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
    },
  };
}
