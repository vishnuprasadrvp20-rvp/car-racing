import { schema, t, type SchemaType } from "@colyseus/schema";

/** Field meanings are documented on PlayerView / RaceView in shared/protocol.ts. */
export const Player = schema({
  id: t.string(), name: t.string(), picture: t.string(), carId: t.string(), color: t.string(),
  ready: t.boolean(), connected: t.boolean(), slot: t.uint8(),
  clock: t.float64(),
  x: t.float32(), y: t.float32(), z: t.float32(),
  heading: t.float32(), speed: t.float32(), steer: t.float32(), flags: t.uint8(),
  dist: t.float32(), place: t.uint8(), finishMs: t.float64(), bestLapMs: t.float64(),
});
export type Player = SchemaType<typeof Player>;

export const RaceState = schema({
  phase: t.string(), hostId: t.string(), trackId: t.string(), laps: t.uint8(), isPrivate: t.boolean(),
  startAt: t.float64(), endAt: t.float64(),
  players: t.map(Player),
});
export type RaceState = SchemaType<typeof RaceState>;
