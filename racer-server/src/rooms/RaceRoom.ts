import { randomInt } from "node:crypto";
import { Room, matchMaker, type Client } from "colyseus";
import { CARS, getCar } from "../shared/cars";
import { NITRO_SPEED } from "../shared/physics";
import { SHOULDER, TRACKS, getTrack, gridSlot, lapDelta, locate, type Track } from "../shared/tracks";
import {
  COUNTDOWN_MS, FINISH_GRACE_MS, MAX_PLAYERS, PAINTS, SEND_RATE,
  type CarUpdate, type GameToken, type Phase, type RoomMeta,
} from "../shared/protocol";
import { verifyGameToken } from "../token";
import { Player, RaceState } from "./RaceState";

const LOADING_TIMEOUT_MS = 25_000;
const RACE_LIMIT_MS = 15 * 60_000;
const RECONNECT_SECONDS = 30;
/** How far a car may travel in one go after a network stall, in seconds of flat-out driving. */
const MAX_CATCHUP_S = 6;

/** Server-only bookkeeping, never sent to clients. */
interface Racer {
  loaded: boolean;
  /** Metres the player may still move; refills with time, so speed hacks run dry. */
  budget: number;
  lastSeen: number;
  index: number;
  s: number;
  lap: number;
  lapStart: number;
}

export class RaceRoom extends Room<{ state: RaceState; metadata: RoomMeta }> {
  maxClients = MAX_PLAYERS;
  maxMessagesPerSecond = 120;
  patchRate = 1000 / SEND_RATE;
  state = new RaceState({ phase: "lobby", hostId: "", trackId: TRACKS[0].id, laps: 3, isPrivate: false, startAt: 0, endAt: 0 });

  private racers = new Map<string, Racer>();
  private epoch = performance.now();
  private loadingSince = 0;
  private track: Track = getTrack(TRACKS[0].id);

  static onAuth(token: string) {
    return verifyGameToken(token);
  }

  messages = {
    /** Clients use the reply to line their clock up with ours. */
    clock: () => this.now(),

    car: (client: Client, m: { carId?: unknown; color?: unknown }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.phase !== "lobby") return;
      if (CARS.some((c) => c.id === m?.carId)) p.carId = m.carId as string;
      if (PAINTS.includes(m?.color as string)) p.color = m.color as string;
    },

    ready: (client: Client, ready: unknown) => {
      const p = this.state.players.get(client.sessionId);
      if (p && this.state.phase === "lobby") p.ready = ready === true;
    },

    settings: (client: Client, m: { trackId?: unknown; laps?: unknown }) => {
      if (!this.isHost(client) || this.state.phase !== "lobby") return;
      if (TRACKS.some((d) => d.id === m?.trackId)) this.state.trackId = m.trackId as string;
      if (Number.isInteger(m?.laps) && (m.laps as number) >= 1 && (m.laps as number) <= 5) this.state.laps = m.laps as number;
      this.publish();
    },

    start: (client: Client) => {
      if (!this.isHost(client) || this.state.phase !== "lobby") return;
      for (const p of this.state.players.values()) {
        if (p.id !== this.state.hostId && !p.ready) return;
      }
      this.beginLoading();
    },

    loaded: (client: Client) => {
      const r = this.racers.get(client.sessionId);
      if (r) r.loaded = true;
    },

    u: (client: Client, m: CarUpdate) => this.moveCar(client, m),

    again: (client: Client) => {
      if (this.isHost(client) && this.state.phase === "results") this.backToLobby();
    },
  };

  async onCreate(options: { isPrivate?: boolean; trackId?: string }) {
    this.roomId = await freeRoomCode();
    if (TRACKS.some((d) => d.id === options?.trackId)) this.state.trackId = options.trackId!;
    this.state.isPrivate = options?.isPrivate === true;
    if (this.state.isPrivate) await this.setPrivate(true);
    this.setTimestep(() => this.tick(), 1000 / 30);
  }

  onJoin(client: Client) {
    const user = client.auth as GameToken;
    // One seat per Google account: a second tab takes over from the first.
    for (const other of this.clients) {
      if (other !== client && (other.auth as GameToken)?.sub === user.sub) {
        other.userData = { replaced: true };
        this.removePlayer(other.sessionId);
        other.leave(4100, "You joined this room from another tab.");
      }
    }
    const used = new Set([...this.state.players.values()].map((p) => p.slot));
    const slot = [0, 1, 2, 3].find((i) => !used.has(i)) ?? 0;
    const car = CARS[slot];
    this.state.players.set(client.sessionId, new Player({
      id: client.sessionId, name: user.name.slice(0, 24), picture: user.picture ?? "",
      carId: car.id, color: car.color, ready: false, connected: true, slot,
      clock: 0, x: 0, y: 0, z: 0, heading: 0, speed: 0, steer: 0, flags: 0,
      dist: 0, place: slot + 1, finishMs: 0, bestLapMs: 0,
    }));
    if (!this.state.players.has(this.state.hostId)) this.state.hostId = client.sessionId;
    this.publish();
  }

  onDrop(client: Client) {
    if ((client.userData as { replaced?: boolean })?.replaced) return;
    const p = this.state.players.get(client.sessionId);
    if (p) p.connected = false;
    this.allowReconnection(client, RECONNECT_SECONDS).catch(() => {});
  }

  onReconnect(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (p) p.connected = true;
  }

  onLeave(client: Client) {
    this.removePlayer(client.sessionId);
  }

  private removePlayer(id: string) {
    if (!this.state.players.delete(id)) return;
    this.racers.delete(id);
    if (this.state.hostId === id) {
      const all = [...this.state.players.values()];
      this.state.hostId = (all.find((p) => p.connected) ?? all[0])?.id ?? "";
    }
    this.publish();
  }

  private now() {
    return performance.now() - this.epoch;
  }

  private isHost(client: Client) {
    return client.sessionId === this.state.hostId;
  }

  private setPhase(phase: Phase) {
    this.state.phase = phase;
    this.publish();
  }

  /** Update this room's entry in the lobby list. */
  private publish() {
    const host = this.state.players.get(this.state.hostId);
    void this.setMetadata({
      host: host?.name ?? "", trackId: this.state.trackId, laps: this.state.laps, phase: this.state.phase as Phase,
    });
  }

  private beginLoading() {
    void this.lock();
    this.track = getTrack(this.state.trackId);
    this.racers.clear();
    for (const p of this.state.players.values()) {
      const g = gridSlot(this.track, p.slot);
      Object.assign(p, {
        clock: 0, x: g.x, y: g.y, z: g.z, heading: g.heading, speed: 0, steer: 0, flags: 0,
        dist: g.dist, place: p.slot + 1, finishMs: 0, bestLapMs: 0,
      });
      const s = this.track.length + g.dist;
      this.racers.set(p.id, {
        loaded: false, budget: 0, lastSeen: 0, index: Math.round(s / this.track.step) % this.track.count, s, lap: 1, lapStart: 0,
      });
    }
    this.state.startAt = this.state.endAt = 0;
    this.loadingSince = this.now();
    this.setPhase("loading");
  }

  private backToLobby() {
    for (const p of this.state.players.values()) p.ready = false;
    void this.unlock();
    this.setPhase("lobby");
  }

  private tick() {
    const now = this.now(), { state } = this;
    if (state.phase === "loading") {
      const waiting = [...state.players.values()].some((p) => p.connected && !this.racers.get(p.id)?.loaded);
      if (waiting && now - this.loadingSince < LOADING_TIMEOUT_MS) return;
      state.startAt = now + COUNTDOWN_MS;
      this.setPhase("countdown");
    } else if (state.phase === "countdown" && now >= state.startAt) {
      for (const r of this.racers.values()) { r.lastSeen = state.startAt; r.lapStart = state.startAt; }
      state.endAt = state.startAt + RACE_LIMIT_MS;
      this.setPhase("racing");
    } else if (state.phase === "racing") {
      this.rank();
      const racing = [...state.players.values()].filter((p) => !p.finishMs);
      if (racing.length === 0 || now >= state.endAt) {
        state.endAt = now;
        this.setPhase("results");
      }
    }
  }

  private rank() {
    [...this.state.players.values()]
      .sort((a, b) => (a.finishMs || Infinity) - (b.finishMs || Infinity) || b.dist - a.dist)
      .forEach((p, i) => { if (p.place !== i + 1) p.place = i + 1; });
  }

  /**
   * Players simulate their own car, so steering never waits on the network. The
   * server checks each move is physically possible and does all the lap counting.
   */
  private moveCar(client: Client, m: CarUpdate) {
    const p = this.state.players.get(client.sessionId), r = this.racers.get(client.sessionId);
    if (!p || !r || this.state.phase !== "racing") return;
    if (!Array.isArray(m) || m.length !== 8 || !m.every((n) => Number.isFinite(n))) return;
    const [clock, x, y, z, heading, speed, steer, flags] = m;
    const now = this.now(), track = this.track;

    const maxSpeed = getCar(p.carId).topSpeed * NITRO_SPEED * 1.15 + 5;
    r.budget = Math.min(r.budget + ((now - r.lastSeen) / 1000) * maxSpeed, maxSpeed * MAX_CATCHUP_S);
    r.lastSeen = now;
    const moved = Math.hypot(x - p.x, z - p.z);
    const loc = locate(track, x, z, r.index, Math.min(track.count >> 2, Math.ceil(moved / track.step) + 6));
    // A little slack covers the sideways hop of a reset and bumps between cars.
    const legal = moved <= r.budget + 18
      && Math.abs(loc.lateral) <= track.halfWidth + SHOULDER + 2
      && Math.abs(y - loc.ground) < 40;
    if (!legal) {
      client.send("correct", { s: r.s });
      return;
    }
    r.budget = Math.max(0, r.budget - moved);

    p.clock = Math.min(clock, now);
    p.x = x; p.y = y; p.z = z; p.heading = heading; p.steer = Math.max(-1, Math.min(1, steer)); p.flags = flags & 7;
    p.speed = Math.max(-20, Math.min(maxSpeed, speed));
    r.index = loc.index;
    if (p.finishMs) return; // cruising after the flag

    p.dist += lapDelta(track, r.s, loc.s);
    r.s = loc.s;
    while (p.dist >= r.lap * track.length && !p.finishMs) {
      // Work back to the moment the line was crossed, between two updates.
      const crossedAt = now - ((p.dist - r.lap * track.length) / Math.max(speed, 5)) * 1000;
      const lapMs = crossedAt - r.lapStart;
      if (!p.bestLapMs || lapMs < p.bestLapMs) p.bestLapMs = lapMs;
      r.lapStart = crossedAt;
      if (r.lap >= this.state.laps) {
        p.finishMs = crossedAt - this.state.startAt;
        this.state.endAt = Math.min(this.state.endAt, now + FINISH_GRACE_MS);
      } else r.lap++;
    }
  }
}

/** Short codes without lookalike characters, easy to read out to a friend. */
async function freeRoomCode() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (;;) {
    const code = Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join("");
    if ((await matchMaker.query({ roomId: code })).length === 0) return code;
  }
}
