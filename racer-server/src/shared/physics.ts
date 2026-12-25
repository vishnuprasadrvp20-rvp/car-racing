import type { CarSpec } from "./cars";
import { SHOULDER, gridSlot, locate, pointAt, type Track, type TrackLocation } from "./tracks";

export const PHYSICS_DT = 1 / 120;
export const NITRO_SPEED = 1.2;
const GRAVITY = 24;
const CAR_HALF_WIDTH = 1;

export interface CarInput { throttle: number; brake: number; steer: number; drift: boolean; nitro: boolean }

export interface CarState {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  heading: number;
  /** Smoothed steering, -1 (left) .. 1 (right). */
  steer: number;
  /** Signed forward speed in m/s. */
  speed: number;
  /** Sideways slip in m/s. */
  slip: number;
  nitro: number;
  boosting: boolean;
  drifting: boolean;
  airborne: boolean;
  offroad: boolean;
  /** Impact strength this step (barrier or car), for effects. */
  hit: number;
  loc: TrackLocation;
}

export function createCar(track: Track, slot: number): CarState {
  const p = gridSlot(track, slot);
  const hint = Math.round((track.length + p.dist) / track.step) % track.count;
  return {
    x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, heading: p.heading, steer: 0, speed: 0, slip: 0,
    nitro: 0.4, boosting: false, drifting: false, airborne: false, offroad: false, hit: 0,
    loc: locate(track, p.x, p.z, hint),
  };
}

/** Put the car back on the racing line, pointing the right way. */
export function resetCar(c: CarState, track: Track, s = c.loc.s) {
  const p = pointAt(track, s, 0);
  Object.assign(c, { x: p.x, y: p.y, z: p.z, heading: p.heading, vy: 0, steer: 0, speed: 8, slip: 0, drifting: false });
  c.vx = Math.sin(p.heading) * 8; c.vz = Math.cos(p.heading) * 8;
  locate(track, c.x, c.z, Math.round(s / track.step) % track.count, 10, c.loc);
}

const approach = (v: number, to: number, by: number) => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));

export function stepCar(c: CarState, input: CarInput, spec: CarSpec, track: Track, dt: number) {
  c.hit = 0;
  c.offroad = Math.abs(c.loc.lateral) > track.halfWidth;
  c.boosting = input.nitro && c.nitro > 0 && input.throttle > 0;

  // Split velocity into along-the-car and sideways parts.
  let fx = Math.sin(c.heading), fz = Math.cos(c.heading);
  let forward = c.vx * fx + c.vz * fz;

  if (!c.airborne) {
    const top = spec.topSpeed * (c.boosting ? NITRO_SPEED : 1) * (c.offroad ? 0.7 : 1);
    const pull = spec.accel * (c.boosting ? 1.8 : 1);
    let a = 0;
    if (input.throttle > 0) a += input.throttle * pull * (forward < 0 ? 2 : 1 - Math.min(1, forward / top) ** 2);
    if (input.brake > 0) {
      if (forward > 0.5) a -= 42 * input.brake;
      else a -= 12 * input.brake * Math.max(0, 1 + forward / 14);
    }
    if (input.throttle === 0 && input.brake === 0) a -= Math.sign(forward) * Math.min(Math.abs(forward) / dt, 2 + Math.abs(forward) * 0.09);
    if (forward > top) a -= (forward - top) * 1.2;
    a -= 7 * c.loc.slope * (fx * c.loc.tx + fz * c.loc.tz);
    c.vx += fx * a * dt; c.vz += fz * a * dt;
    forward += a * dt;
  }

  // Steering eases in, and snaps back to centre faster than it winds on.
  const winding = Math.abs(input.steer) > Math.abs(c.steer) && input.steer * c.steer >= 0;
  c.steer = approach(c.steer, input.steer, (winding ? 5 : 9) * dt);

  if (input.drift && forward > 18 && Math.abs(c.steer) > 0.2) c.drifting = true;
  if (!input.drift || forward < 12) c.drifting = false;

  const grip = spec.handling * (c.drifting ? 1.45 : 1) * (c.offroad ? 0.8 : 1);
  const v = Math.abs(forward);
  const yaw = Math.min(v / 7, grip / Math.max(v, 1), 2.4) * (c.airborne ? 0.15 : 1);
  c.heading -= c.steer * yaw * Math.sign(forward) * dt;

  // Tyres bleed off sideways motion; drifting lets it slide.
  fx = Math.sin(c.heading); fz = Math.cos(c.heading);
  const rx = -fz, rz = fx;
  forward = c.vx * fx + c.vz * fz;
  let slip = c.vx * rx + c.vz * rz;
  if (!c.airborne) {
    const before = Math.hypot(forward, slip);
    slip *= Math.exp(-(c.drifting ? 2.4 : 9) * dt);
    if (forward > 0) forward += (before - Math.hypot(forward, slip)) * (c.drifting ? 0.75 : 0.9);
    c.vx = fx * forward + rx * slip; c.vz = fz * forward + rz * slip;
  }

  c.x += c.vx * dt; c.z += c.vz * dt;
  locate(track, c.x, c.z, c.loc.index, 6, c.loc);
  hitBarrier(c, track, dt);

  // Follow the road, or fly when it drops away faster than gravity.
  const oldY = c.y;
  c.vy -= GRAVITY * dt;
  c.y += c.vy * dt;
  if (c.y <= c.loc.ground) {
    c.y = c.loc.ground;
    c.vy = Math.max(-30, Math.min(14, (c.y - oldY) / dt));
  }
  c.airborne = c.y - c.loc.ground > 0.25;

  c.nitro += (c.boosting ? -0.3 : c.drifting ? 0.2 : 0.025) * dt;
  c.nitro = Math.max(0, Math.min(1, c.nitro));
  c.speed = c.vx * Math.sin(c.heading) + c.vz * Math.cos(c.heading);
  c.slip = slip;
}

function hitBarrier(c: CarState, track: Track, dt: number) {
  const limit = track.halfWidth + SHOULDER - CAR_HALF_WIDTH;
  const { lateral, tx, tz } = c.loc;
  if (Math.abs(lateral) <= limit) return;
  const side = Math.sign(lateral), nx = -tz * side, nz = tx * side; // points out of the track
  const over = Math.abs(lateral) - limit;
  c.x -= nx * over; c.z -= nz * over;
  c.loc.lateral = side * limit;
  const out = c.vx * nx + c.vz * nz;
  if (out > 0) {
    c.vx -= nx * out * 1.2; c.vz -= nz * out * 1.2;
    const scrub = 1 - Math.min(0.3, out * 0.012);
    c.vx *= scrub; c.vz *= scrub;
    c.hit = Math.max(c.hit, out);
  }
  // Ease the nose back along the road, so a car can never wedge itself against a wall.
  const want = Math.atan2(tx, tz);
  const diff = Math.atan2(Math.sin(want - c.heading), Math.cos(want - c.heading));
  c.heading += Math.max(-2.2 * dt, Math.min(2.2 * dt, diff));
}

export interface Obstacle { x: number; y: number; z: number; vx: number; vz: number; heading: number }

/**
 * Push this car out of another. Each player resolves only their own car, so both
 * sides take half of the separation and it adds up.
 */
export function collideCars(c: CarState, o: Obstacle) {
  if (Math.abs(c.y - o.y) > 1.6 || (c.x - o.x) ** 2 + (c.z - o.z) ** 2 > 30) return;
  const R = 2.05, OFF = 1.2;
  const fx = Math.sin(c.heading), fz = Math.cos(c.heading), gx = Math.sin(o.heading), gz = Math.cos(o.heading);
  for (const a of [-OFF, OFF]) for (const b of [-OFF, OFF]) {
    let dx = c.x + fx * a - o.x - gx * b, dz = c.z + fz * a - o.z - gz * b;
    let d = Math.hypot(dx, dz);
    if (d >= R) continue;
    if (d < 0.01) { dx = -fz; dz = fx; d = 1; }
    dx /= d; dz /= d;
    const push = (R - d) * 0.5;
    c.x += dx * push; c.z += dz * push;
    const closing = (c.vx - o.vx) * dx + (c.vz - o.vz) * dz;
    if (closing < 0) {
      c.vx -= dx * closing * 0.6; c.vz -= dz * closing * 0.6;
      c.hit = Math.max(c.hit, -closing);
    }
  }
}
