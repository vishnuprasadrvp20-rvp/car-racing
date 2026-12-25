/** Names and shapes shared by the browser and the game server. */
export const RACE_ROOM = "race";
export const LOBBY_ROOM = "lobby";
export const MAX_PLAYERS = 4;
export const SEND_RATE = 30;
export const COUNTDOWN_MS = 4000;
/** Once someone finishes, everyone else has this long. */
export const FINISH_GRACE_MS = 45_000;
export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{5}$/;

export type Phase = "lobby" | "loading" | "countdown" | "racing" | "results";

/** Claims inside the short-lived token the website hands the game server. */
export interface GameToken { sub: string; name: string; picture?: string }

/** [clock, x, y, z, heading, speed, steer, flags] */
export type CarUpdate = [number, number, number, number, number, number, number, number];
export const FLAG_BOOST = 1, FLAG_DRIFT = 2, FLAG_BRAKE = 4;

export interface PlayerView {
  id: string; name: string; picture: string; carId: string; color: string;
  ready: boolean; connected: boolean; slot: number;
  clock: number; x: number; y: number; z: number; heading: number; speed: number; steer: number; flags: number;
  dist: number; place: number; finishMs: number; bestLapMs: number;
}

export interface RaceView {
  phase: Phase; hostId: string; trackId: string; laps: number; isPrivate: boolean;
  /** Server clock (ms) at which the lights go green, and when stragglers are cut off. */
  startAt: number; endAt: number;
  players: { size: number; get(id: string): PlayerView | undefined; forEach(cb: (p: PlayerView, id: string) => void): void };
}

export interface RoomMeta { host: string; trackId: string; laps: number; phase: Phase }

export const PAINTS = ["#1677ff", "#e8112d", "#ff7a00", "#f2b705", "#19b36b", "#7c3aed", "#d9e2ec", "#14181f", "#ff2e93", "#00c2d1"];
