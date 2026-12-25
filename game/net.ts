import { Client, type Room } from "@colyseus/sdk";
import type { Phase, RaceView, RoomMeta } from "@/racer-server/src/shared/protocol";
import { LOBBY_ROOM, RACE_ROOM } from "@/racer-server/src/shared/protocol";

const TOKEN_KEY = "vp-reconnect";
let client: Client | null = null;

/** A connected client carrying a fresh token for the signed-in player. */
async function connect() {
  const res = await fetch("/api/game-token", { method: "POST" });
  if (res.status === 401) { location.reload(); throw new Error("Please sign in again."); }
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Could not start a game session.");
  client ??= new Client(process.env.NEXT_PUBLIC_GAME_SERVER_URL || `${location.origin}/game`);
  client.auth.token = (await res.json()).token;
  return client;
}

export interface Listing { roomId: string; clients: number; maxClients: number; metadata: RoomMeta }

export async function watchLobby(onRooms: (rooms: Listing[]) => void, onLost: () => void) {
  const lobby = await (await connect()).joinOrCreate(LOBBY_ROOM, { filter: { name: RACE_ROOM } });
  const rooms = new Map<string, Listing>(), emit = () => onRooms([...rooms.values()].filter((r) => r.metadata));
  lobby.onMessage("rooms", (list: Listing[]) => { rooms.clear(); list.forEach((r) => rooms.set(r.roomId, r)); emit(); });
  lobby.onMessage("+", ([id, r]: [string, Listing]) => { rooms.set(id, r); emit(); });
  lobby.onMessage("-", (id: string) => { rooms.delete(id); emit(); });
  lobby.onLeave(() => onLost());
  return lobby;
}

const remember = (room: Room) => { sessionStorage.setItem(TOKEN_KEY, room.reconnectionToken); return room; };
export const forgetRoom = () => sessionStorage.removeItem(TOKEN_KEY);

export const createRoom = async (options: { isPrivate: boolean }) => remember(await (await connect()).create(RACE_ROOM, options));
export const joinRoom = async (code: string) => remember(await (await connect()).joinById(code));

/** After a page refresh, slip back into the seat the server is holding. */
export async function resumeRoom() {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (!token) return null;
  try { return remember(await (await connect()).reconnect(token)); } catch { forgetRoom(); return null; }
}

export function friendlyError(e: unknown) {
  const m = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (/lock|full|seat/i.test(m)) return "That room is full or already racing.";
  if (/not found|no rooms|invalid room/i.test(m)) return "No room with that code. Check it with your host.";
  if (/fetch|network|offline|proxy|unexpected|json|internal/i.test(m) || !m) return "The game server is not answering. Check that it is running, then try again.";
  return m;
}

export interface Seat { id: string; name: string; picture: string; carId: string; color: string; ready: boolean; connected: boolean; slot: number; finishMs: number; bestLapMs: number; place: number }
export interface RoomSnapshot { phase: Phase; hostId: string; trackId: string; laps: number; isPrivate: boolean; seats: Seat[] }

/** The slow-changing part of the room, for React. Positions are left to the race engine. */
export function snapshot(room: Room): RoomSnapshot | null {
  const s = room.state as unknown as RaceView;
  if (!s?.players || !s.phase) return null;
  const seats: Seat[] = [], done = s.phase === "results";
  s.players.forEach((p) => seats.push({
    id: p.id, name: p.name, picture: p.picture, carId: p.carId, color: p.color, ready: p.ready, connected: p.connected, slot: p.slot,
    finishMs: done ? p.finishMs : 0, bestLapMs: done ? p.bestLapMs : 0, place: done ? p.place : 0,
  }));
  seats.sort((a, b) => a.slot - b.slot);
  return { phase: s.phase, hostId: s.hostId, trackId: s.trackId, laps: s.laps, isPrivate: s.isPrivate, seats };
}
