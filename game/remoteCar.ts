import type { PlayerView } from "../racer-server/src/shared/protocol";

interface Snap { t: number; x: number; y: number; z: number; h: number; speed: number; steer: number; flags: number }
const turn = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/**
 * Shows another player's car slightly in the past, gliding between the positions we
 * have received. If updates stall it coasts on its last speed instead of freezing.
 */
export class RemoteCar {
  private snaps: Snap[] = [];
  private lead = 0;
  /** The delay in use. It drifts towards `lead` so playback never visibly jumps. */
  private delay = 0;
  private lastSample = 0;
  readonly out: Snap = { t: 0, x: 0, y: 0, z: 0, h: 0, speed: 0, steer: 0, flags: 0 };

  push(p: PlayerView, now: number) {
    const last = this.snaps[this.snaps.length - 1];
    if (last && p.clock <= last.t) return;
    this.snaps.push({ t: p.clock, x: p.x, y: p.y, z: p.z, h: p.heading, speed: p.speed, steer: p.steer, flags: p.flags });
    if (this.snaps.length > 30) this.snaps.shift();
    // How old updates are when they reach us, tracking the slow ones: this is the delay we need.
    const age = now - p.clock;
    this.lead = age > this.lead ? this.lead + (age - this.lead) * 0.25 : this.lead + (age - this.lead) * 0.02;
  }

  sample(now: number): Snap {
    const { snaps, out } = this, want = Math.min(350, this.lead + 45), frame = Math.max(0, now - this.lastSample);
    const drift = Math.abs(want - this.delay) > 250 ? Infinity : frame * 0.05;
    this.delay += Math.max(-drift, Math.min(drift, want - this.delay));
    this.lastSample = now;
    const t = now - this.delay;
    if (!snaps.length) return out;
    let i = snaps.length - 1;
    while (i > 0 && snaps[i].t > t) i--;
    const a = snaps[i], b = snaps[i + 1];
    if (b && t >= a.t) {
      const f = (t - a.t) / (b.t - a.t), far = Math.hypot(b.x - a.x, b.z - a.z) > 40;
      const k = far ? 1 : f; // a reset: jump rather than slide across the map
      out.x = a.x + (b.x - a.x) * k; out.y = a.y + (b.y - a.y) * k; out.z = a.z + (b.z - a.z) * k;
      out.h = a.h + turn(a.h, b.h) * k; out.speed = a.speed + (b.speed - a.speed) * k; out.steer = a.steer + (b.steer - a.steer) * k;
      out.flags = b.flags;
    } else {
      const dt = Math.max(0, Math.min(0.3, (t - a.t) / 1000));
      out.x = a.x + Math.sin(a.h) * a.speed * dt; out.z = a.z + Math.cos(a.h) * a.speed * dt; out.y = a.y;
      out.h = a.h; out.speed = a.speed; out.steer = a.steer; out.flags = a.flags;
    }
    return out;
  }
}
