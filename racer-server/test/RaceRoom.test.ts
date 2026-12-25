import assert from "node:assert";
import { boot, type ColyseusTestServer } from "@colyseus/testing";
import { SignJWT } from "jose";
import app from "../src/app.config";
import type { RaceRoom } from "../src/rooms/RaceRoom";
import { ROOM_CODE, type CarUpdate } from "../src/shared/protocol";
import { getTrack, pointAt } from "../src/shared/tracks";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sign = (sub: string, secret = process.env.GAME_TOKEN_SECRET!) =>
  new SignJWT({ name: `Driver ${sub}` }).setProtectedHeader({ alg: "HS256" }).setSubject(sub)
    .setIssuer("vp-car-racer").setAudience("game-server").setExpirationTime("5m").sign(new TextEncoder().encode(secret));
async function until(check: () => unknown, what: string, ms = 7000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (check()) return;
  assert.fail(`timed out waiting for ${what}`);
}

describe("race room", () => {
  let server: ColyseusTestServer<typeof app>;
  before(async () => { server = await boot(app); });
  after(() => server.shutdown());
  afterEach(() => server.cleanup());

  const as = async (sub: string) => { server.sdk.auth.token = await sign(sub); return server.sdk; };
  const serverRoom = (id: string) => server.getRoomById(id) as unknown as RaceRoom;

  it("turns away anyone without a valid sign-in token", async () => {
    server.sdk.auth.token = undefined as never;
    await assert.rejects(server.sdk.create("race"));
    server.sdk.auth.token = await sign("eve", "x".repeat(40));
    await assert.rejects(server.sdk.create("race"));
    await assert.rejects(server.sdk.joinOrCreate("lobby"));
  });

  it("creates a room with a short code, takes four players and refuses a fifth", async () => {
    const host = await (await as("p1")).create("race");
    assert.match(host.roomId, ROOM_CODE);
    for (const n of ["p2", "p3", "p4"]) await (await as(n)).joinById(host.roomId);
    const room = serverRoom(host.roomId);
    assert.equal(room.state.players.size, 4);
    assert.deepEqual([...room.state.players.values()].map((p) => p.slot), [0, 1, 2, 3]);
    await assert.rejects((await as("p5")).joinById(host.roomId));
  });

  it("gives one account one seat, and passes the host role on", async () => {
    const a1 = await (await as("a")).create("race");
    const b = await (await as("b")).joinById(a1.roomId);
    const room = serverRoom(a1.roomId);
    await (await as("a")).joinById(a1.roomId);
    await until(() => room.clients.length === 2, "the old tab to be dropped");
    assert.equal(room.state.players.size, 2);
    assert.equal(room.state.hostId, b.sessionId);
  });

  it("lists public rooms in the lobby but not private ones", async () => {
    const lobby = await (await as("watcher")).joinOrCreate("lobby");
    const seen = new Set<string>();
    lobby.onMessage("rooms", (rooms: { roomId: string }[]) => rooms.forEach((r) => seen.add(r.roomId)));
    lobby.onMessage("+", ([id]: [string]) => { seen.add(id); });
    lobby.onMessage("-", (id: string) => { seen.delete(id); });
    const open = await (await as("p1")).create("race");
    const hidden = await (await as("p2")).create("race", { isPrivate: true });
    await until(() => seen.has(open.roomId), "the public room");
    await sleep(150);
    assert.ok(!seen.has(hidden.roomId));
    await (await as("p3")).joinById(hidden.roomId);
  });

  it("runs a race: waits for ready, blocks cheats, counts laps, ranks finishers", async () => {
    const p1 = await (await as("p1")).create("race");
    const p2 = await (await as("p2")).joinById(p1.roomId);
    const room = serverRoom(p1.roomId), track = getTrack("coast");
    let corrections = 0;
    p1.onMessage("correct", () => { corrections++; });
    p2.onMessage("correct", () => {});
    p2.send("settings", { laps: 5 });
    p1.send("settings", { laps: 1 });
    p1.send("start");
    await sleep(100);
    assert.equal(room.state.phase, "lobby", "cannot start before everyone is ready");
    assert.equal(room.state.laps, 1, "only the host changes settings");

    p2.send("ready", true);
    await until(() => room.state.players.get(p2.sessionId)!.ready, "ready");
    p1.send("start");
    await until(() => room.state.phase === "loading", "loading");
    p1.send("loaded"); p2.send("loaded");
    await until(() => room.state.phase === "racing", "racing");
    await assert.rejects((await as("late")).joinById(p1.roomId), "no joining mid-race");

    const me = room.state.players.get(p1.sessionId)!;
    const at = (s: number) => { const q = pointAt(track, s, 0); return [1, q.x, q.y, q.z, q.heading, 80, 0, 0] as CarUpdate; };
    p1.send("u", at(track.length * 0.6));
    p1.send("u", ["a", null] as never);
    await until(() => corrections > 0, "the teleport to be rejected");
    assert.ok(me.dist < 0);

    // Speed the clock up rather than driving for real: grant movement budget directly.
    const racers = (room as unknown as { racers: Map<string, { budget: number }> }).racers;
    for (let s = 0; s <= track.length + 90; s += 60) {
      racers.get(p1.sessionId)!.budget = 1e6;
      p1.send("u", at(s));
      await sleep(10);
    }
    await until(() => me.finishMs > 0, "the finish");
    assert.equal(me.place, 1);
    assert.equal(room.state.phase, "racing", "others get time to finish");
    await p2.leave();
    await until(() => room.state.phase === "results", "results");
    p1.send("again");
    await until(() => room.state.phase === "lobby", "a rematch lobby");
  });
});
