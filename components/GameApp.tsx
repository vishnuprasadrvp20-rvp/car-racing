"use client";

import type { Room } from "@colyseus/sdk";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoom, forgetRoom, friendlyError, joinRoom, resumeRoom, snapshot, type RoomSnapshot } from "@/game/net";
import type { SessionUser } from "@/lib/session";
import { Lobby } from "./Lobby";
import { Results } from "./Results";
import { RoomScreen } from "./RoomScreen";

const Race = dynamic(() => import("./Race").then((m) => m.Race), { ssr: false, loading: () => <Splash text="Loading the track…" /> });

export function Splash({ text }: { text: string }) {
  return <div className="grid h-dvh place-items-center"><p className="display animate-pulse text-4xl">{text}</p></div>;
}

export function GameApp({ user, inviteCode }: { user: SessionUser; inviteCode: string }) {
  const [room, setRoom] = useState<Room | null>(null);
  const [snap, setSnap] = useState<RoomSnapshot | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const started = useRef(false);

  const enter = useCallback((r: Room) => {
    let seen = "";
    const read = () => {
      const s = snapshot(r), key = JSON.stringify(s);
      if (s && key !== seen) { seen = key; setSnap(s); }
    };
    r.onStateChange(read);
    r.onDrop(() => setOffline(true));
    r.onReconnect(() => { setOffline(false); sessionStorage.setItem("vp-reconnect", r.reconnectionToken); });
    r.onLeave((code, reason) => {
      forgetRoom();
      setRoom(null); setSnap(null); setOffline(false);
      history.replaceState(null, "", "/play");
      if (code !== 4000) setError(reason || "You lost connection to the room.");
    });
    history.replaceState(null, "", `/play?room=${r.roomId}`);
    setRoom(r); setError("");
    read();
  }, []);

  const attempt = useCallback(async (get: () => Promise<Room | null>) => {
    setBusy(true); setError("");
    try { const r = await get(); if (r) enter(r); } catch (e) { setError(friendlyError(e)); }
    setBusy(false);
  }, [enter]);

  // First load: go back to a held seat after a refresh, or follow an invite link.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void Promise.resolve().then(() => attempt(async () => (await resumeRoom()) ?? (inviteCode ? joinRoom(inviteCode) : null)));
  }, [attempt, inviteCode]);

  if (!room) {
    return busy && inviteCode ? <Splash text={`Joining ${inviteCode}…`} /> : (
      <Lobby user={user} busy={busy} error={error}
        onCreate={(isPrivate) => void attempt(() => createRoom({ isPrivate }))}
        onJoin={(code) => void attempt(() => joinRoom(code))} />
    );
  }
  if (!snap) return <Splash text="Joining room…" />;

  const leave = () => { void room.leave(); };
  const racing = snap.phase === "loading" || snap.phase === "countdown" || snap.phase === "racing";
  return (
    <>
      {snap.phase === "lobby" && <RoomScreen room={room} snap={snap} onLeave={leave} />}
      {/* The race stays on screen behind the results. */}
      {(racing || snap.phase === "results") && <Race room={room} trackId={snap.trackId} phase={snap.phase} onLeave={leave} />}
      {snap.phase === "results" && <Results room={room} snap={snap} onLeave={leave} />}
      {offline && <p role="status" className="fixed inset-x-0 top-0 z-50 bg-flame py-2 text-center font-bold text-[#160600]">Connection lost. Reconnecting…</p>}
    </>
  );
}
