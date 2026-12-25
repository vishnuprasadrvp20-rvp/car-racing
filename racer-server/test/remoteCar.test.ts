import assert from "node:assert";
import { RemoteCar } from "../../game/remoteCar";
import type { PlayerView } from "../src/shared/protocol";

describe("showing other players' cars", () => {
  for (const [delay, jitter] of [[10, 5], [80, 40], [150, 60]]) {
    it(`stays smooth with ${delay} ms delay and ${jitter} ms jitter`, () => {
      const car = new RemoteCar(), speed = 80, inbox: { at: number; p: PlayerView }[] = [];
      let seed = 1, last = 0;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let t = 0; t < 10000; t += 33) {
        last = Math.max(last, t + delay + rnd() * jitter); // delivered in order, like a WebSocket
        inbox.push({ at: last, p: { clock: t + 1, x: 0, y: 0, z: (t / 1000) * speed, heading: 0, speed, steer: 0, flags: 0 } as PlayerView });
      }
      let prev = NaN, worst = 0;
      for (let now = 0; now < 9500; now += 1000 / 60) {
        while (inbox.length && inbox[0].at <= now) car.push(inbox.shift()!.p, now);
        const z = car.sample(now).z;
        if (now > 2000) {
          worst = Math.max(worst, Math.abs(z - prev - speed / 60));
          assert.ok((now / 1000) * speed - z < ((delay + jitter + 80) / 1000) * speed, "car is shown too far in the past");
        }
        prev = z;
      }
      assert.ok(worst < 0.35, `worst jump between frames was ${worst.toFixed(2)} m`);
    });
  }
});
