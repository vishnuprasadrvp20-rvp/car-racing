import type { CarSpec } from "./cars";
import type { CarInput, CarState } from "./physics";
import { pointAt, type Track } from "./tracks";

/** A simple driver, used by the tests to prove every car can lap every track. */
export function botInput(c: CarState, spec: CarSpec, track: Track): CarInput {
  const look = pointAt(track, c.loc.s + 10 + c.speed * 0.45, 0);
  const want = Math.atan2(look.x - c.x, look.z - c.z);
  const err = Math.atan2(Math.sin(want - c.heading), Math.cos(want - c.heading));
  let limit = Infinity;
  for (let d = 0; d < 180; d += track.step) {
    const k = Math.abs(track.curve[Math.floor((c.loc.s + d) / track.step) % track.count]);
    limit = Math.min(limit, Math.sqrt((spec.handling * 0.9) / Math.max(k, 1e-4) + 2 * 30 * d));
  }
  return {
    steer: Math.max(-1, Math.min(1, -err * 5)),
    throttle: c.speed < limit ? 1 : 0, brake: c.speed > limit + 2 ? 1 : 0,
    drift: false, nitro: c.nitro > 0.3 && limit > spec.topSpeed * 1.3,
  };
}
