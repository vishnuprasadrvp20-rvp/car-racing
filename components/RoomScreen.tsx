"use client";

import type { Room } from "@colyseus/sdk";
import { useState } from "react";
import type { RoomSnapshot } from "@/game/net";
import { CARS, carStats, getCar } from "@/racer-server/src/shared/cars";
import { MAX_PLAYERS, PAINTS } from "@/racer-server/src/shared/protocol";
import { TRACKS } from "@/racer-server/src/shared/tracks";
import { Avatar, TrackMap } from "./bits";
import { CarPreview } from "./CarPreview";

export function RoomScreen({ room, snap, onLeave }: { room: Room; snap: RoomSnapshot; onLeave: () => void }) {
  const [copied, setCopied] = useState(false);
  const me = snap.seats.find((s) => s.id === room.sessionId);
  if (!me) return null;
  const isHost = snap.hostId === me.id, car = getCar(me.carId), stats = carStats(car);
  const waitingFor = snap.seats.filter((s) => s.id !== snap.hostId && !s.ready);

  const copy = async () => {
    try { await navigator.clipboard.writeText(`${location.origin}/play?room=${room.roomId}`); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked: the code is on screen */ }
  };

  return (
    <main className="mx-auto grid min-h-dvh max-w-[1500px] gap-5 p-4 lg:h-dvh lg:min-h-[640px] lg:grid-cols-[1fr_380px] lg:p-6">
      <section className="flex min-h-0 flex-col gap-4" aria-label="Garage">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="display text-5xl sm:text-6xl">{car.name}</h1>
            <p className="mt-1 text-mute">{car.tagline}</p>
          </div>
          <dl className="w-44 shrink-0 space-y-2 sm:w-64">
            {([["Top speed", stats.speed, `${Math.round(car.topSpeed * 3.6)} km/h`], ["Acceleration", stats.accel, ""], ["Handling", stats.handling, ""]] as const).map(([name, v, note]) => (
              <div key={name}>
                <div className="flex justify-between text-sm"><dt>{name}</dt><dd className="text-mute">{note || Math.round(v * 100)}</dd></div>
                <div className="mt-1 h-1.5 bg-raised"><div className="h-full bg-flame transition-[width] duration-300" style={{ width: `${v * 100}%` }} /></div>
              </div>
            ))}
          </dl>
        </div>
        <div className="relative min-h-60 flex-1"><div className="absolute inset-0"><CarPreview carId={me.carId} color={me.color} /></div></div>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Paint">
          {PAINTS.map((p) => (
            <button key={p} role="radio" aria-checked={p === me.color} aria-label={`Paint ${p}`} onClick={() => room.send("car", { color: p })}
              className={`size-9 cursor-pointer rounded-full border-2 ${p === me.color ? "border-white" : "border-line"}`} style={{ background: p }} />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Car">
          {CARS.map((c) => (
            <button key={c.id} role="radio" aria-checked={c.id === me.carId} onClick={() => room.send("car", { carId: c.id, color: c.color })}
              className={`cursor-pointer rounded border px-3 py-2.5 text-left transition-colors ${c.id === me.carId ? "border-flame bg-flame/15" : "border-line bg-panel hover:border-[#51606d]"}`}>
              <span className="display block text-xl">{c.name}</span>
              <span className="text-sm text-mute">{Math.round(c.topSpeed * 3.6)} km/h</span>
            </button>
          ))}
        </div>
      </section>

      <aside className="flex min-h-0 flex-col gap-3">
        <div className="panel flex items-center justify-between gap-3 px-4 py-2.5">
          <div>
            <p className="text-sm text-mute">Room code{snap.isPrivate ? " (private)" : ""}</p>
            <p className="display text-4xl tracking-[0.12em]">{room.roomId}</p>
          </div>
          <button className="btn" onClick={() => void copy()}>{copied ? "Copied" : "Copy invite"}</button>
        </div>

        <ul className="panel divide-y divide-line" aria-label="Players">
          {Array.from({ length: MAX_PLAYERS }, (_, i) => {
            const s = snap.seats[i];
            return s ? (
              <li key={s.id} className="flex items-center gap-3 px-4 py-1.5">
                <Avatar src={s.picture} name={s.name} size={32} />
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="truncate font-bold">{s.name}{s.id === me.id && <span className="font-normal text-mute"> (you)</span>}</p>
                  <p className="flex items-center gap-1.5 text-sm text-mute"><i className="size-2.5 rounded-full" style={{ background: s.color }} />{getCar(s.carId).name}</p>
                </div>
                <span className={`text-sm font-bold ${!s.connected ? "text-mute" : s.id === snap.hostId ? "text-flame" : s.ready ? "text-go" : "text-mute"}`}>
                  {!s.connected ? "Reconnecting" : s.id === snap.hostId ? "Host" : s.ready ? "Ready" : "Not ready"}
                </span>
              </li>
            ) : <li key={i} className="px-4 py-2 text-mute">Open seat</li>;
          })}
        </ul>

        <fieldset className="panel min-w-0 p-3 lg:min-h-0 lg:overflow-y-auto" disabled={!isHost}>
          <legend className="sr-only">Race settings</legend>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Map">
            {TRACKS.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={t.id === snap.trackId} title={t.blurb} onClick={() => room.send("settings", { trackId: t.id })}
                className={`flex items-center gap-2 rounded border p-2 text-left enabled:cursor-pointer ${t.id === snap.trackId ? "border-flame bg-flame/15" : "border-line bg-ink enabled:hover:border-[#51606d] disabled:opacity-50"}`}>
                <TrackMap id={t.id} className={`h-11 w-12 shrink-0 ${t.id === snap.trackId ? "text-flame" : "text-mute"}`} />
                <span className="leading-tight"><b className="block">{t.name}</b><span className="text-sm text-mute">{t.difficulty}</span></span>
              </button>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between">
            <span id="laps">Laps</span>
            <div className="flex gap-1" role="radiogroup" aria-labelledby="laps">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={n === snap.laps} onClick={() => room.send("settings", { laps: n })}
                  className={`size-10 rounded border font-bold enabled:cursor-pointer ${n === snap.laps ? "border-flame bg-flame/15" : "border-line bg-ink disabled:opacity-50"}`}>{n}</button>
              ))}
            </div>
          </div>
          {!isHost && <p className="mt-3 text-sm text-mute">The host picks the map and laps.</p>}
        </fieldset>

        <div className="mt-auto flex flex-col gap-2">
          {isHost ? (
            <>
              <button className="btn btn-flame min-h-14 text-xl" disabled={waitingFor.length > 0} onClick={() => room.send("start")}>Start race</button>
              <p className="text-center text-sm text-mute">{waitingFor.length ? `Waiting for ${waitingFor.map((s) => s.name).join(", ")}` : snap.seats.length === 1 ? "You can start solo, or wait for friends." : "Everyone is ready."}</p>
            </>
          ) : (
            <button className={`btn min-h-14 text-xl ${me.ready ? "" : "btn-flame"}`} aria-pressed={me.ready} onClick={() => room.send("ready", !me.ready)}>{me.ready ? "Ready. Waiting for host" : "I’m ready"}</button>
          )}
          <button className="btn" onClick={onLeave}>Leave room</button>
        </div>
      </aside>
    </main>
  );
}
