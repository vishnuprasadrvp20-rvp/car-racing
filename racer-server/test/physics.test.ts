import assert from "node:assert";
import { botInput } from "../src/shared/bot";
import { CARS, getCar } from "../src/shared/cars";
import { PHYSICS_DT, createCar, stepCar } from "../src/shared/physics";
import { TRACKS, getTrack, lapDelta } from "../src/shared/tracks";

describe("cars and tracks", () => {
  it("has 8 different cars and 4 maps", () => {
    assert.equal(CARS.length, 8);
    assert.equal(TRACKS.length, 4);
    assert.equal(new Set(CARS.map((c) => `${c.topSpeed}/${c.accel}/${c.handling}`)).size, 8);
  });

  for (const def of TRACKS) {
    it(`${def.name}: every car can finish a lap`, () => {
      const track = getTrack(def.id);
      for (const spec of CARS) {
        const car = createCar(track, 0);
        let dist = -10, s = car.loc.s, time = 0;
        while (dist < track.length && time < 120) {
          stepCar(car, botInput(car, spec, track), spec, track, PHYSICS_DT);
          dist += lapDelta(track, s, car.loc.s); s = car.loc.s; time += PHYSICS_DT;
        }
        assert.ok(dist >= track.length, `${spec.name} got stuck at ${Math.round(dist)} m`);
      }
    });

    it(`${def.name}: a driver who only holds the throttle never gets wedged`, () => {
      const track = getTrack(def.id);
      for (const steer of [-1, 0, 1]) {
        const car = createCar(track, 0);
        let dist = 0, s = car.loc.s;
        for (let i = 0; i < 90 / PHYSICS_DT; i++) {
          stepCar(car, { throttle: 1, brake: 0, steer, drift: false, nitro: false }, getCar("comet"), track, PHYSICS_DT);
          dist += lapDelta(track, s, car.loc.s); s = car.loc.s;
        }
        if (steer === 0) assert.ok(dist > track.length * 0.5, `only covered ${Math.round(dist)} m`);
        assert.ok(Number.isFinite(car.x) && Math.abs(car.loc.lateral) <= track.halfWidth + 3);
      }
    });
  }
});
