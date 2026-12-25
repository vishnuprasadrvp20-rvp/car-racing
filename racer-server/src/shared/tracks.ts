export type ThemeId = "neon" | "coast" | "alpine" | "canyon";

export interface TrackDef {
  id: string;
  name: string;
  blurb: string;
  theme: ThemeId;
  difficulty: "Easy" | "Medium" | "Hard";
  /** Width of the tarmac in metres. */
  width: number;
  /** Multiplies the points' ground plan and height. */
  scale: [number, number];
  /** Closed loop of [x, z, height] control points. */
  points: [number, number, number][];
}

export const TRACKS: readonly TrackDef[] = [
  { id: "coast", name: "Sunset Coast", blurb: "Wide, fast sweepers along the ocean at golden hour.",
    theme: "coast", difficulty: "Easy", width: 22, scale: [1.4, 1.2],
    points: [[-340, -60, 4], [-350, 110, 5], [-260, 260, 10], [-80, 300, 16], [80, 230, 18],
      [220, 260, 12], [370, 200, 7], [410, 40, 5], [330, -110, 6], [170, -130, 12],
      [40, -210, 14], [-120, -270, 9], [-280, -210, 5]] },
  { id: "neon", name: "Neon Harbor", blurb: "Midnight sprint between glowing towers and tight blocks.",
    theme: "neon", difficulty: "Medium", width: 20, scale: [1.2, 1],
    points: [[-320, -120, 0], [-320, 60, 0], [-290, 200, 0], [-150, 240, 3], [-90, 130, 6],
      [10, 60, 6], [110, 130, 4], [130, 270, 1], [260, 310, 0], [360, 210, 0], [350, 40, 0],
      [270, -80, 2], [310, -220, 3], [190, -310, 1], [40, -230, 0], [-90, -160, 0], [-190, -270, 0], [-300, -240, 0]] },
  { id: "canyon", name: "Dune Canyon", blurb: "Blind crests and red-rock hairpins. Catch some air.",
    theme: "canyon", difficulty: "Medium", width: 19, scale: [1.2, 2.4],
    points: [[-380, 0, 6], [-370, 150, 16], [-250, 240, 8], [-120, 170, 20], [0, 210, 10],
      [90, 320, 18], [240, 310, 30], [310, 180, 18], [210, 70, 8], [260, -60, 18],
      [390, -140, 10], [350, -280, 6], [190, -290, 18], [80, -170, 8], [-60, -140, 16],
      [-160, -250, 24], [-310, -200, 12]] },
  { id: "alpine", name: "Alpine Pass", blurb: "Snowy switchbacks climbing to the summit and back down.",
    theme: "alpine", difficulty: "Hard", width: 17, scale: [1.15, 1.2],
    points: [[-360, -180, 4], [-370, -20, 10], [-330, 130, 20], [-210, 170, 30], [-150, 60, 38],
      [-40, 20, 46], [30, 120, 54], [-20, 250, 62], [80, 340, 66], [210, 300, 60], [220, 160, 52],
      [170, 40, 44], [270, -40, 36], [380, 40, 30], [440, -90, 22], [370, -230, 14],
      [220, -220, 10], [120, -120, 12], [0, -170, 10], [-100, -300, 6], [-250, -300, 3]] },
];

/** Drivable gravel strip between the tarmac and the barrier, each side. */
export const SHOULDER = 3;
const SAMPLE_STEP = 4;

/** A track resampled at even spacing. Shared by physics, rendering and lap counting. */
export interface Track {
  def: TrackDef;
  length: number;
  count: number;
  step: number;
  halfWidth: number;
  /** Centreline position. */
  x: Float32Array; y: Float32Array; z: Float32Array;
  /** Unit direction of travel on the ground plane. */
  tx: Float32Array; tz: Float32Array;
  /** Signed curvature (1/m); positive bends right. */
  curve: Float32Array;
  pickups: { x: number; y: number; z: number; s: number }[];
}

const cache = new Map<string, Track>();

export function getTrack(id: string): Track {
  const def = TRACKS.find((t) => t.id === id) ?? TRACKS[0];
  let track = cache.get(def.id);
  if (!track) cache.set(def.id, (track = buildTrack(def)));
  return track;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

function catmull(a: number, b: number, c: number, d: number, t: number) {
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
}

function buildTrack(def: TrackDef): Track {
  const P = def.points, n = P.length, fine: number[][] = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [P[mod(i - 1, n)], P[i], P[(i + 1) % n], P[(i + 2) % n]];
    for (let k = 0; k < 64; k++) fine.push([0, 1, 2].map((j) => catmull(a[j], b[j], c[j], d[j], k / 64) * def.scale[j === 2 ? 1 : 0]));
  }
  // Smoothing takes the kinks out of the raw spline so corners have an even radius.
  const smooth = fine.map((_, i) => {
    const sum = [0, 0, 0];
    for (let k = -28; k <= 28; k++) { const q = fine[mod(i + k, fine.length)]; for (let j = 0; j < 3; j++) sum[j] += q[j]; }
    return sum.map((v) => v / 57);
  });
  const dist = [0];
  for (let i = 1; i <= smooth.length; i++) {
    const p = smooth[i - 1], q = smooth[i % smooth.length];
    dist.push(dist[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  const length = dist[smooth.length], count = Math.round(length / SAMPLE_STEP), step = length / count;
  const arr = () => new Float32Array(count);
  const x = arr(), y = arr(), z = arr(), tx = arr(), tz = arr(), curve = arr();
  for (let i = 0, j = 0; i < count; i++) {
    while (dist[j + 1] < i * step) j++;
    const f = (i * step - dist[j]) / (dist[j + 1] - dist[j]);
    const p = smooth[j], q = smooth[(j + 1) % smooth.length];
    x[i] = p[0] + (q[0] - p[0]) * f; z[i] = p[1] + (q[1] - p[1]) * f; y[i] = p[2] + (q[2] - p[2]) * f;
  }
  for (let i = 0; i < count; i++) {
    const a = mod(i - 1, count), b = (i + 1) % count;
    const dx = x[b] - x[a], dz = z[b] - z[a], l = Math.hypot(dx, dz);
    tx[i] = dx / l; tz[i] = dz / l;
  }
  for (let i = 0; i < count; i++) {
    const a = mod(i - 1, count), b = (i + 1) % count;
    curve[i] = (tx[a] * tz[b] - tz[a] * tx[b]) / (2 * step);
  }
  const track: Track = { def, length, count, step, halfWidth: def.width / 2, x, y, z, tx, tz, curve, pickups: [] };
  const groups = Math.floor(length / 260);
  for (let g = 1; g <= groups; g++) {
    const s = (g * length) / (groups + 1);
    const lane = ((g % 3) - 1) * track.halfWidth * 0.5;
    const p = pointAt(track, s, lane);
    track.pickups.push({ x: p.x, y: p.y, z: p.z, s });
  }
  return track;
}

/** World position at distance `s` along the track, `lateral` metres to the right of centre. */
export function pointAt(t: Track, s: number, lateral: number) {
  const f = mod(s, t.length) / t.step, i = Math.floor(f) % t.count, j = (i + 1) % t.count, k = f - Math.floor(f);
  const tx = t.tx[i] + (t.tx[j] - t.tx[i]) * k, tz = t.tz[i] + (t.tz[j] - t.tz[i]) * k;
  return {
    x: t.x[i] + (t.x[j] - t.x[i]) * k - tz * lateral,
    y: t.y[i] + (t.y[j] - t.y[i]) * k,
    z: t.z[i] + (t.z[j] - t.z[i]) * k + tx * lateral,
    heading: Math.atan2(tx, tz),
  };
}

export interface TrackLocation {
  index: number;
  /** Distance along the lap in metres. */
  s: number;
  /** Metres right (+) or left (-) of the centreline. */
  lateral: number;
  ground: number;
  slope: number;
  tx: number; tz: number;
}

/**
 * Find where a point sits on the track, searching only near `hint`. That keeps it
 * cheap, and means a car can never "teleport" to a neighbouring piece of road.
 */
export function locate(t: Track, x: number, z: number, hint: number, reach = 10, out = {} as TrackLocation): TrackLocation {
  let best = hint, bestD = Infinity;
  for (let k = -reach; k <= reach; k++) {
    const i = mod(hint + k, t.count), d = (x - t.x[i]) ** 2 + (z - t.z[i]) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  const along = (x - t.x[best]) * t.tx[best] + (z - t.z[best]) * t.tz[best];
  const i = along >= 0 ? best : mod(best - 1, t.count), j = (i + 1) % t.count;
  const f = Math.min(1, Math.max(0, along >= 0 ? along / t.step : 1 + along / t.step));
  let tx = t.tx[i] + (t.tx[j] - t.tx[i]) * f, tz = t.tz[i] + (t.tz[j] - t.tz[i]) * f;
  const l = Math.hypot(tx, tz); tx /= l; tz /= l;
  const cx = t.x[i] + (t.x[j] - t.x[i]) * f, cz = t.z[i] + (t.z[j] - t.z[i]) * f;
  out.index = best;
  out.s = mod((i + f) * t.step, t.length);
  out.lateral = -(x - cx) * tz + (z - cz) * tx;
  out.ground = t.y[i] + (t.y[j] - t.y[i]) * f;
  out.slope = (t.y[j] - t.y[i]) / t.step;
  out.tx = tx; out.tz = tz;
  return out;
}

/** Starting position for grid slot 0..3, behind the line. */
export function gridSlot(t: Track, slot: number) {
  const back = 10 + slot * 7;
  return { ...pointAt(t, -back, slot % 2 ? 4 : -4), dist: -back };
}

/** Shortest signed distance from lap position `a` to `b`. */
export function lapDelta(t: Track, a: number, b: number) {
  const d = mod(b - a, t.length);
  return d > t.length / 2 ? d - t.length : d;
}
