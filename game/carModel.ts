import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { CarSpec } from "@/racer-server/src/shared/cars";

/** Cars are lofted from a handful of proportions, so there are no model files to download. */

type Pt = [number, number];
const lerp = THREE.MathUtils.lerp;

/** Smoothly interpolate through [position, value] keys. */
function keyed(keys: Pt[], at: number) {
  if (at <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (at <= keys[i][0]) {
      const f = (at - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]);
      return lerp(keys[i - 1][1], keys[i][1], f * f * (3 - 2 * f));
    }
  }
  return keys[keys.length - 1][1];
}

/** Skin a surface over cross-sections. Each section runs from +x, over the top, to -x. */
function loft(sections: { z: number; pts: Pt[] }[], capped = true) {
  const n = sections[0].pts.length, pos: number[] = [], idx: number[] = [];
  for (const s of sections) for (const [x, y] of s.pts) pos.push(x, y, s.z);
  for (let i = 0; i < sections.length - 1; i++) for (let j = 0; j < n - 1; j++) {
    const a = i * n + j, c = a + n;
    idx.push(a, a + 1, c, a + 1, c + 1, c);
  }
  if (capped) for (const [s, front] of [[sections[0], false], [sections[sections.length - 1], true]] as const) {
    const base = pos.length / 3;
    const my = s.pts.reduce((t, p) => t + p[1], 0) / n;
    pos.push(0, my, s.z);
    for (const [x, y] of s.pts) pos.push(x, y, s.z);
    for (let j = 1; j <= n; j++) {
      const k = j === n ? 1 : j + 1;
      if (front) idx.push(base, base + j, base + k); else idx.push(base, base + k, base + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const mirror = (half: Pt[]): Pt[] => [...half, ...half.slice(0, -1).reverse().map(([x, y]): Pt => [-x, y])];

function box(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return g;
}
const merge = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts.map((p) => { const q = p.index ? p.toNonIndexed() : p; q.deleteAttribute("uv"); return q; }));
  return g!;
};

interface CarGeometry {
  paint: THREE.BufferGeometry; glass: THREE.BufferGeometry; dark: THREE.BufferGeometry; stripe: THREE.BufferGeometry | null;
  head: THREE.BufferGeometry; tail: THREE.BufferGeometry; tyre: THREE.BufferGeometry; rim: THREE.BufferGeometry;
  axles: [number, number, number][]; exhausts: [number, number, number][];
}
const cache = new Map<string, CarGeometry>();

function carGeometry(spec: CarSpec): CarGeometry {
  const hit = cache.get(spec.id);
  if (hit) return hit;
  const b = spec.body, L = b.length / 2, W = b.width / 2, R = b.wheelRadius;
  const zf = L - 0.88, zr = -L + 0.84, arch = R + 0.07;
  const belt = (b.fender + b.tail) / 2 - 0.06;

  const top = (z: number) => keyed([[-L, b.tail - 0.1], [-L + 0.18, b.tail], [zr, Math.max(b.fender, b.tail) + 0.02], [zr + 0.9, belt],
    [zf - 0.9, belt - 0.02], [zf, b.fender], [L - 0.35, lerp(b.nose, b.fender, 0.35)], [L, b.nose - 0.12]], z);
  const crown = (z: number) => top(z) + keyed([[-L, 0], [zr, -0.02], [0, 0.04], [zf, -0.05], [L, 0.02]], z);
  const wide = (z: number) => W * keyed([[-L, 0.88], [-L + 0.35, 0.97], [zr, 1], [0, 0.93], [zf, 1], [L - 0.4, 0.94], [L, 0.72]], z);
  const under = (z: number) => {
    let y = keyed([[-L, 0.34], [-L + 0.5, 0.17], [L - 0.4, 0.15], [L, 0.2]], z);
    for (const a of [zf, zr]) { const d = Math.abs(z - a); if (d < arch) y = Math.max(y, R + Math.sqrt(arch * arch - d * d)); }
    return y;
  };

  const stations = new Set<number>();
  for (let i = 0; i <= 56; i++) stations.add(-L + (i / 56) * 2 * L);
  for (const a of [zf, zr]) for (let k = -10; k <= 10; k++) stations.add(a + arch * Math.sin((k / 10) * (Math.PI / 2)) * 1.0001);
  const zs = [...stations].filter((z) => Math.abs(z) <= L).sort((p, q) => p - q)
    // Sections almost on top of each other make slivers that shade badly.
    .filter((z, i, all) => i === 0 || i === all.length - 1 || z - all[i - 1] > 0.018);
  const body = loft(zs.map((z) => {
    const h = top(z), c = crown(z), w = wide(z), u = Math.min(under(z), h - 0.05);
    return { z, pts: mirror([[w * 0.965, u], [w * 0.995, lerp(u, h, 0.25)], [w, lerp(u, h, 0.5)], [w * 0.975, lerp(u, h, 0.75)],
      [w * 0.93, h - 0.03], [w * 0.84, h], [w * 0.5, lerp(h, c, 0.75)], [0, c]]) };
  }));

  // Cabin: a glass canopy with a painted roof laid over it.
  const c0 = b.cabinZ - b.cabinLength / 2, c1 = b.cabinZ + b.cabinLength / 2;
  const canopy = (z: number, grow = 0) => {
    const f = keyed([[0, 0.02], [0.4, 0.9], [0.58, 1], [0.7, 0.95], [1, 0.02]], (z - c0) / (c1 - c0));
    const base = Math.min(top(z), belt) - 0.08, y = lerp(crown(z) - 0.02, b.roof, f);
    return { base, y: y + grow, wb: W * 0.86 * lerp(0.86, 1, f), wt: W * lerp(0.74, 0.62, f) + grow };
  };
  const span = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => lerp(c0, c1, lerp(from, to, i / n)));
  const glass = loft(span(0, 1, 28).map((z) => {
    const s = canopy(z);
    return { z, pts: mirror([[s.wb, s.base], [lerp(s.wb, s.wt, 0.55), lerp(s.base, s.y, 0.55)], [s.wt, s.y - 0.05], [s.wt * 0.86, s.y - 0.012], [0, s.y]]) };
  }));
  const roof = loft(span(0.3, 0.66, 10).map((z) => {
    const s = canopy(z, 0.012);
    return { z, pts: mirror([[s.wt + 0.01, s.y - 0.07], [s.wt * 0.86, s.y - 0.012], [0, s.y]]) };
  }), false);
  const pillars = [1, -1].map((side) => {
    const pts = span(0.02, 0.98, 24).map((z) => { const s = canopy(z, 0.004); return new THREE.Vector3(side * s.wt, s.y - 0.045, z); });
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.028, 5);
  });

  const paint = [body, roof, ...pillars];
  const dark = [
    box(2 * W - 0.6, 0.3, 2 * L - 0.6, 0, 0.32, 0),
    box(2 * W - 0.56, 0.4, zf - zr + 1.5 * arch, 0, 0.4, (zf + zr) / 2),
    box(2 * W * 0.9, 0.05, 0.5, 0, 0.13, L - 0.32), // splitter
    box(2 * W * 0.98, 0.07, zf - zr - 2 * arch, 0, 0.17, (zf + zr) / 2), // skirts
    box(2 * W * 0.76, 0.2, 0.3, 0, 0.3, -L + 0.12), // diffuser
    box(2 * W * 0.5, 0.13, 0.12, 0, 0.32, L - 0.05), // grille
    box(2 * W * 0.86, 0.17, 0.05, 0, b.tail - 0.2, -L + 0.018), // tail panel
    box(0.52, 0.12, 0.04, 0, b.tail - 0.38, -L + 0.012), // plate recess
    ...[0.32, -0.32].map((x) => { const p = new THREE.CylinderGeometry(0.075, 0.075, 0.16, 12, 1); p.rotateX(Math.PI / 2); p.translate(x, 0.32, -L); return p; }),
    ...[-0.45, -0.15, 0.15, 0.45].map((x) => box(0.025, 0.2, 0.34, x, 0.26, -L + 0.06)),
  ];
  for (const side of [1, -1]) {
    paint.push(box(0.17, 0.085, 0.1, side * (W - 0.01), belt + 0.13, c1 - b.cabinLength * 0.24)); // mirrors
    dark.push(box(0.14, 0.03, 0.05, side * (W - 0.08), belt + 0.1, c1 - b.cabinLength * 0.24));
  }
  const wingZ = -L + 0.2;
  if (b.wing === "lip") paint.push(box(2 * W * 0.82, 0.035, 0.22, 0, b.tail + 0.035, -L + 0.14, 0.22));
  else if (b.wing !== "none") {
    const rise = b.wing === "high" ? 0.34 : 0.17, y = Math.min(b.tail + rise, b.roof + 0.06);
    dark.push(box(2 * W * 0.94, 0.035, 0.34, 0, y, wingZ, 0.14));
    for (const side of [1, -1]) {
      dark.push(box(0.035, y - b.tail + 0.12, 0.16, side * W * 0.5, (y + b.tail) / 2 - 0.04, wingZ + 0.05));
      paint.push(box(0.03, 0.17, 0.4, side * W * 0.95, y, wingZ));
    }
  }

  const head: THREE.BufferGeometry[] = [], tail: THREE.BufferGeometry[] = [];
  const hz = L - 0.24;
  for (const side of [1, -1]) {
    // Lie the lamp along the slope of the wing so only a slim blade shows.
    const slope = Math.atan2(top(hz - 0.1) - top(hz + 0.1), 0.2);
    const lamp = box(0.34, 0.03, 0.1, 0, 0, 0, slope);
    lamp.rotateY(side * 0.3);
    lamp.translate(side * wide(hz) * 0.7, top(hz) - 0.004, hz);
    head.push(lamp, box(0.16, 0.022, 0.04, side * wide(L) * 0.72, 0.36, L - 0.008));
    tail.push(box(W * 0.62, 0.06, 0.05, side * W * 0.53, b.tail - 0.19, -L - 0.005));
  }
  tail.push(box(W * 0.6, 0.02, 0.04, 0, b.tail - 0.19, -L));

  let stripe: THREE.BufferGeometry | null = null;
  if (b.stripe) {
    const strip = (x: number, zz: number[], y: (z: number) => number) =>
      loft(zz.map((z) => ({ z, pts: [[x + 0.13, y(z)], [x, y(z) + 0.004], [x - 0.13, y(z)]] as Pt[] })), false);
    const hood = zs.filter((z) => z > c1 - 0.25), deck = zs.filter((z) => z < c0 + 0.2);
    stripe = merge([0.2, -0.2].flatMap((x) => [
      strip(x, hood, (z) => crown(z) + 0.004), strip(x, deck, (z) => crown(z) + 0.004),
      strip(x, span(0.3, 0.66, 10), (z) => canopy(z, 0.018).y),
    ]));
  }

  const tyre = new THREE.TorusGeometry(R - 0.085, 0.1, 10, 30);
  tyre.scale(1, 1, 1.35); tyre.rotateY(Math.PI / 2);
  const rimParts: THREE.BufferGeometry[] = [];
  const barrel = new THREE.CylinderGeometry(R - 0.09, R - 0.09, 0.2, 26, 1, true);
  barrel.rotateZ(Math.PI / 2); rimParts.push(barrel);
  const disc = new THREE.CylinderGeometry(R * 0.5, R * 0.5, 0.03, 20);
  disc.rotateZ(Math.PI / 2); rimParts.push(disc);
  for (let i = 0; i < 5; i++) for (const side of [1, -1]) {
    const spoke = box(0.022, R - 0.1, 0.03, side * 0.088, (R - 0.1) / 2, 0.034);
    const twin = box(0.022, R - 0.1, 0.03, side * 0.088, (R - 0.1) / 2, -0.034);
    for (const g of [spoke, twin]) { g.rotateX((i / 5) * Math.PI * 2); rimParts.push(g); }
  }
  const hub = new THREE.CylinderGeometry(0.055, 0.055, 0.2, 12);
  hub.rotateZ(Math.PI / 2); rimParts.push(hub);

  const wx = W - 0.12;
  const geometry: CarGeometry = {
    paint: merge(paint), glass, dark: merge(dark), stripe, head: merge(head), tail: merge(tail), tyre, rim: merge(rimParts),
    axles: [[wx, R, zf], [-wx, R, zf], [wx, R, zr], [-wx, R, zr]],
    exhausts: [[0.32, 0.32, -L - 0.03], [-0.32, 0.32, -L - 0.03]],
  };
  cache.set(spec.id, geometry);
  return geometry;
}

const shared = {
  glass: new THREE.MeshPhysicalMaterial({ color: "#05070a", metalness: 0.2, roughness: 0.06, clearcoat: 1, envMapIntensity: 1.3 }),
  dark: new THREE.MeshStandardMaterial({ color: "#0b0c0e", roughness: 0.55, metalness: 0.35 }),
  tyre: new THREE.MeshStandardMaterial({ color: "#0d0d0f", roughness: 0.92 }),
  rim: new THREE.MeshStandardMaterial({ color: "#c9d0d8", roughness: 0.3, metalness: 0.8, side: THREE.DoubleSide }),
  head: new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#dcebff", emissiveIntensity: 3.2 }),
};

const lite = {
  glass: new THREE.MeshPhongMaterial({ color: "#0a0e14", specular: "#8899aa", shininess: 90 }),
  dark: new THREE.MeshLambertMaterial({ color: "#0b0c0e" }), tyre: new THREE.MeshLambertMaterial({ color: "#0d0d0f" }),
  rim: new THREE.MeshPhongMaterial({ color: "#8d96a1", specular: "#ffffff", shininess: 60, side: THREE.DoubleSide }),
  head: new THREE.MeshBasicMaterial({ color: "#f2f7ff" }),
};

/** Lite cars mirror the sky cube directly, which is far cheaper than the full lighting model. */
let liteSky: THREE.CubeTexture | null = null;
export function setLiteReflections(sky: THREE.CubeTexture) {
  liteSky = sky;
  Object.assign(lite.glass, { envMap: sky, reflectivity: 0.4, combine: THREE.MixOperation });
  Object.assign(lite.rim, { envMap: sky, reflectivity: 0.3, combine: THREE.MixOperation });
}

const flameGeometry = (() => { const g = new THREE.ConeGeometry(0.13, 1.5, 10, 1, true); g.rotateX(-Math.PI / 2); g.translate(0, 0, -0.75); return g; })();
const flameMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1, 3), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

export interface CarModel {
  /** Place this in the world; its origin is on the ground under the car. */
  group: THREE.Group;
  /** Tilts for roll and pitch, inside the group. */
  chassis: THREE.Group;
  setColor(color: string): void;
  animate(dt: number, speed: number, steer: number, braking: boolean, boosting: boolean): void;
  dispose(): void;
}

export function createCarModel(spec: CarSpec, color: string, simple = false): CarModel {
  const mats = simple ? lite : shared;
  const g = carGeometry(spec);
  const paint = simple ? new THREE.MeshPhongMaterial({ color, specular: "#b8c4d0", shininess: 70, envMap: liteSky, reflectivity: 0.1, combine: THREE.MixOperation }) : new THREE.MeshPhysicalMaterial({ color, metalness: 0.45, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.25 });
  const tailMat = new THREE.MeshStandardMaterial({ color: "#400", emissive: "#ff1420", emissiveIntensity: 1.4 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: spec.id === "apex" ? "#e8112d" : "#101114", roughness: 0.4, side: THREE.DoubleSide });
  const group = new THREE.Group(), chassis = new THREE.Group();
  group.rotation.order = "YXZ";
  group.add(chassis);
  const add = (geo: THREE.BufferGeometry | null, mat: THREE.Material, cast = false) => {
    if (!geo) return;
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast; m.receiveShadow = cast;
    chassis.add(m);
  };
  add(g.paint, paint, true); add(g.glass, mats.glass, true); add(g.dark, mats.dark);
  add(g.stripe, stripeMat); add(g.head, mats.head); add(g.tail, tailMat);

  const wheels = g.axles.map((p, i) => {
    const pivot = new THREE.Group(), spin = new THREE.Group();
    pivot.position.set(...p);
    const tyre = new THREE.Mesh(g.tyre, mats.tyre);
    tyre.castShadow = true;
    spin.add(tyre, new THREE.Mesh(g.rim, mats.rim));
    pivot.add(spin); group.add(pivot);
    return { pivot, spin, front: i < 2 };
  });
  const flames = g.exhausts.map((p) => {
    const m = new THREE.Mesh(flameGeometry, flameMaterial);
    m.position.set(...p); m.visible = false; chassis.add(m);
    return m;
  });

  let boost = 0;
  return {
    group, chassis,
    setColor: (c) => { paint.color.set(c); },
    animate(dt, speed, steer, braking, boosting) {
      for (const w of wheels) {
        w.spin.rotation.x += (speed / spec.body.wheelRadius) * dt;
        if (w.front) w.pivot.rotation.y = -steer * 0.42;
      }
      tailMat.emissiveIntensity = braking ? 7 : 1.4;
      boost += ((boosting ? 1 : 0) - boost) * Math.min(1, dt * 12);
      for (const f of flames) {
        f.visible = boost > 0.05;
        f.scale.set(boost, boost, boost * (0.75 + Math.random() * 0.5));
      }
    },
    dispose() { paint.dispose(); tailMat.dispose(); stripeMat.dispose(); },
  };
}
