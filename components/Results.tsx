"use client";

import type { Room } from "@colyseus/sdk";
import type { RoomSnapshot } from "@/game/net";
import { raceTime } from "@/lib/format";
import { getCar } from "@/racer-server/src/shared/cars";
import { getTrack } from "@/racer-server/src/shared/tracks";

export function Results({ room, snap, onLeave }: { room: Room; snap: RoomSnapshot; onLeave: () => void }) {
  const rows = [...snap.seats].sort((a, b) => a.place - b.place), me = rows.find((r) => r.id === room.sessionId);
  const isHost = snap.hostId === room.sessionId;
  const title = !me?.finishMs ? "Out of time" : rows.length === 1 ? "Finished" : me.place === 1 ? "You win" : `You finished ${["", "1st", "2nd", "3rd", "4th"][me.place]}`;
  return (
    <div className="fixed inset-0 z-30 grid place-items-center overflow-y-auto bg-ink/70 p-4">
      <section className="panel w-full max-w-2xl p-6 sm:p-8" aria-label="Race results">
        <h1 className="display text-6xl">{title}</h1>
        <p className="mt-2 text-mute">{getTrack(snap.trackId).def.name}, {snap.laps} {snap.laps === 1 ? "lap" : "laps"}</p>
        <table className="mt-6 w-full text-left tabular-nums">
          <thead className="text-sm text-mute"><tr className="align-baseline"><th className="pb-2 align-baseline font-medium">Place</th><th className="font-medium">Driver</th><th className="hidden font-medium sm:table-cell">Best lap</th><th className="text-right font-medium">Time</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={`border-t border-line ${r.id === room.sessionId ? "text-white" : "text-[#c6d0d9]"}`}>
                <td className="display py-3 text-3xl">{r.finishMs ? r.place : "–"}</td>
                <td><span className="font-bold">{r.name}</span><span className="flex items-center gap-1.5 text-sm text-mute"><i className="size-2.5 rounded-full" style={{ background: r.color }} />{getCar(r.carId).name}</span></td>
                <td className="hidden sm:table-cell">{r.bestLapMs ? raceTime(r.bestLapMs) : "–"}</td>
                <td className="text-right font-bold">{r.finishMs ? raceTime(r.finishMs) : "Did not finish"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-7 flex flex-wrap items-center gap-3">
          {isHost ? <button className="btn btn-flame text-lg" onClick={() => room.send("again")}>Back to room</button> : <p className="text-mute">Waiting for the host to go back to the room.</p>}
          <button className="btn ml-auto" onClick={onLeave}>Leave</button>
        </div>
      </section>
    </div>
  );
}
