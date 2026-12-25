"use client";

import { signOut } from "next-auth/react";
import { useEffect, useState } from "react";
import { friendlyError, watchLobby, type Listing } from "@/game/net";
import type { SessionUser } from "@/lib/session";
import { ROOM_CODE } from "@/racer-server/src/shared/protocol";
import { getTrack } from "@/racer-server/src/shared/tracks";
import { Avatar, TrackMap } from "./bits";

export function Lobby({ user, busy, error, onCreate, onJoin }: {
  user: SessionUser; busy: boolean; error: string; onCreate: (isPrivate: boolean) => void; onJoin: (code: string) => void;
}) {
  const [rooms, setRooms] = useState<Listing[] | null>(null);
  const [problem, setProblem] = useState("");
  const [code, setCode] = useState("");
  const [isPrivate, setPrivate] = useState(false);

  useEffect(() => {
    let gone = false, leave = () => {}, retry: ReturnType<typeof setTimeout>;
    const open = async () => {
      const again = () => { if (!gone) retry = setTimeout(open, 4000); };
      try {
        const lobby = await watchLobby((r) => { if (!gone) { setRooms(r); setProblem(""); } }, again);
        leave = () => { void lobby.leave(); };
        if (gone) leave();
      } catch (e) { if (!gone) { setProblem(friendlyError(e)); again(); } }
    };
    void open();
    return () => { gone = true; clearTimeout(retry); leave(); };
  }, []);

  const valid = ROOM_CODE.test(code);
  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-8 p-5 sm:p-8">
      <header className="flex items-center justify-between gap-4">
        <h1 className="display text-4xl">VP Racer</h1>
        <div className="flex items-center gap-3">
          <Avatar src={user.image} name={user.name} />
          <span className="hidden font-bold sm:block">{user.name}</span>
          <button className="btn" onClick={() => void signOut({ callbackUrl: "/" })}>Sign out</button>
        </div>
      </header>

      {error && <p role="alert" className="rounded border border-flame/60 bg-flame/10 px-4 py-3">{error}</p>}

      <div className="grid gap-5 md:grid-cols-2">
        <section className="panel flex flex-col gap-4 p-6">
          <h2 className="display text-3xl">Host a race</h2>
          <p className="text-mute">Race alone or with up to three friends. You choose the map and laps in the room.</p>
          <label className="flex cursor-pointer items-center gap-3">
            <input type="checkbox" className="size-5 accent-flame" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} />
            Private: only people with the code can join
          </label>
          <button className="btn btn-flame mt-auto text-lg" disabled={busy} onClick={() => onCreate(isPrivate)}>Create room</button>
        </section>

        <form className="panel flex flex-col gap-4 p-6" onSubmit={(e) => { e.preventDefault(); if (valid) onJoin(code); }}>
          <h2 className="display text-3xl">Join with a code</h2>
          <label className="text-mute" htmlFor="code">Ask the host for their five-character room code.</label>
          <input id="code" value={code} maxLength={5} autoComplete="off" spellCheck={false} placeholder="K7RTX"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
            className="display h-16 w-full rounded border border-line bg-ink px-4 text-4xl tracking-[0.2em] placeholder:text-line" />
          <button className="btn mt-auto text-lg" disabled={busy || !valid}>Join room</button>
        </form>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="display text-3xl">Open rooms</h2>
        {problem ? <p className="panel p-5 text-mute">{problem}</p>
          : !rooms ? <p className="panel p-5 text-mute">Looking for rooms…</p>
          : rooms.length === 0 ? <p className="panel p-5 text-mute">No open rooms right now. Create one and share the code.</p>
          : (
            <ul className="flex flex-col gap-2">
              {rooms.map((r) => {
                const open = r.metadata.phase === "lobby" && r.clients < r.maxClients;
                return (
                  <li key={r.roomId} className="panel flex items-center gap-4 px-4 py-3">
                    <TrackMap id={r.metadata.trackId} className="h-11 w-14 shrink-0 text-flame" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{r.metadata.host || "New room"}</p>
                      <p className="truncate text-sm text-mute">{getTrack(r.metadata.trackId).def.name}, {r.metadata.laps} {r.metadata.laps === 1 ? "lap" : "laps"}</p>
                    </div>
                    <span className="tabular-nums text-mute">{r.clients}/{r.maxClients}</span>
                    <button className="btn" disabled={busy || !open} onClick={() => onJoin(r.roomId)}>{open ? "Join" : r.metadata.phase === "lobby" ? "Full" : "Racing"}</button>
                  </li>
                );
              })}
            </ul>
          )}
      </section>
    </main>
  );
}
