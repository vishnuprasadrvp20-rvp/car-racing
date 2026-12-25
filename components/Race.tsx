"use client";

import type { Room } from "@colyseus/sdk";
import { useEffect, useRef, useState } from "react";
import { RaceEngine, type HudData, type Quality } from "@/game/engine";
import { raceTime } from "@/lib/format";
import type { Phase } from "@/racer-server/src/shared/protocol";
import { getTrack } from "@/racer-server/src/shared/tracks";

const MAP = 168;

export function Race({ room, trackId, phase, onLeave }: { room: Room; trackId: string; phase: Phase; onLeave: () => void }) {
  const box = useRef<HTMLDivElement>(null), hud = useRef<HTMLDivElement>(null), engine = useRef<RaceEngine | null>(null);
  const [muted, setMuted] = useState(() => localStorage.getItem("vp-muted") === "1");
  const [quality, setQuality] = useState<Quality>(() => (localStorage.getItem("vp-quality") as Quality) || "auto");
  const [menu, setMenu] = useState(false);
  const [failed, setFailed] = useState("");
  const first = useRef(quality);

  useEffect(() => {
    let e: RaceEngine | null = null;
    // A new canvas every time: a WebGL context cannot be reused once released.
    let canvas: HTMLCanvasElement | null = null;
    const host = box.current!;
    const boot = () => {
      try {
        canvas = document.createElement("canvas");
        canvas.className = "block";
        host.replaceChildren(canvas);
        e = new RaceEngine(canvas, room, first.current, hudWriter(hud.current!, trackId));
        engine.current = e;
        e.prepare().then((r) => {
          if (r === "too-slow" && engine.current) { e?.dispose(); boot(); }
        }).catch((err) => { console.error(err); setFailed("The race could not start on this browser."); });
      } catch (err) { console.error(err); setFailed("3D graphics are not available. Turn on hardware acceleration in your browser settings, then reload."); }
    };
    // Let the loading message paint before the heavy work starts.
    const t = setTimeout(boot, 60);
    return () => { clearTimeout(t); engine.current = null; e?.dispose(); canvas?.remove(); };
  }, [room, trackId]);

  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (ev.code === "Escape") setMenu((m) => !m);
      if (ev.code === "KeyM") setMuted((m) => !m);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  useEffect(() => { localStorage.setItem("vp-muted", muted ? "1" : "0"); engine.current?.setMuted(muted); }, [muted]);

  const change = (q: Quality) => { setQuality(q); localStorage.setItem("vp-quality", q); engine.current?.setQuality(q); };

  return (
    <div className="fixed inset-0 select-none overflow-hidden bg-ink">
      <div ref={box} className="absolute inset-0" />

      <div ref={hud} className="hud-text pointer-events-none absolute inset-0" hidden={phase === "results"}>
        <div className="absolute left-5 top-4 flex items-start gap-6">
          <p className="display text-7xl"><span data-hud="place">1</span><span className="text-3xl opacity-80" data-hud="count">/1</span></p>
          <div>
            <p className="display text-3xl" data-hud="lap">Lap 1/3</p>
            <p className="mt-1 text-xl font-bold" data-hud="time">0:00.00</p>
          </div>
        </div>
        <ol data-hud="board" className="absolute left-5 top-28 flex w-52 flex-col gap-1 text-base font-bold" />
        <canvas data-hud="map" width={MAP * 2} height={MAP * 2} className="absolute right-4 top-14" style={{ width: MAP, height: MAP }} />
        <div className="absolute bottom-5 right-6 w-64 text-right">
          <p className="display text-8xl"><span data-hud="speed">0</span><span className="ml-2 text-2xl opacity-80">km/h</span></p>
          <div className="mt-2 flex items-center gap-3">
            <span className="display text-2xl" data-hud="gear">1</span>
            <div className="h-3.5 flex-1 -skew-x-12 overflow-hidden bg-black/55 ring-1 ring-white/25"><div data-hud="nitro" className="h-full origin-left bg-nitro" /></div>
          </div>
        </div>
        <div className="absolute inset-x-0 top-[24%] text-center">
          <p data-hud="big" className="display text-9xl" />
          <p data-hud="note" className="display mt-3 text-4xl" />
        </div>
        <p data-hud="net" className="absolute bottom-3 left-5 text-sm opacity-80" />
      </div>

      {phase === "loading" && (
        <div className="absolute inset-0 grid place-items-center bg-ink">
          <div className="text-center">
            <p className="display text-6xl">{getTrack(trackId).def.name}</p>
            <p className="mt-3 animate-pulse text-mute">Waiting for every driver to load…</p>
            <Keys className="mt-10" />
          </div>
        </div>
      )}
      {failed && <p role="alert" className="absolute inset-0 grid place-items-center bg-ink p-8 text-center text-lg">{failed}</p>}

      <button className="btn absolute right-4 top-3 z-20 min-h-9 px-3 text-sm" onClick={() => setMenu(true)}>Menu</button>
      {menu && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-ink/60 p-4" onClick={() => setMenu(false)}>
          <div role="dialog" aria-label="Race menu" className="panel w-full max-w-md space-y-5 p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="display text-4xl">Menu</h2>
            <p className="text-sm text-mute">The race keeps going while this is open.</p>
            <div role="radiogroup" aria-label="Graphics quality" className="grid grid-cols-4 gap-1">
              {(["auto", "low", "medium", "high"] as const).map((q) => (
                <button key={q} role="radio" aria-checked={q === quality} onClick={() => change(q)} className={`btn px-0 capitalize ${q === quality ? "border-flame bg-flame/15" : ""}`}>{q}</button>
              ))}
            </div>
            <Keys />
            <div className="flex flex-wrap gap-2">
              <button className="btn" aria-pressed={muted} onClick={() => setMuted(!muted)}>{muted ? "Unmute" : "Mute"}</button>
              <button className="btn" onClick={onLeave}>Leave race</button>
              <button className="btn btn-flame ml-auto" autoFocus onClick={() => setMenu(false)}>Keep racing</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Keys({ className = "" }: { className?: string }) {
  return (
    <dl className={`grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-left ${className}`}>
      {[["W A S D or arrows", "Drive"], ["Space", "Hold while turning to drift and fill nitro"], ["Shift", "Nitro"], ["R", "Back on track"], ["C", "Change camera"], ["M", "Mute"]].map(([k, v]) => (
        <div key={k} className="contents"><dt className="font-bold">{k}</dt><dd className="text-mute">{v}</dd></div>
      ))}
    </dl>
  );
}

/** Writes the HUD straight to the page. Going through React 20 times a second would cost frames. */
function hudWriter(root: HTMLElement, trackId: string) {
  const el = (n: string) => root.querySelector<HTMLElement>(`[data-hud="${n}"]`)!;
  const [place, count, lap, time, board, speed, gear, nitro, big, note, net] = ["place", "count", "lap", "time", "board", "speed", "gear", "nitro", "big", "note", "net"].map(el);
  const last = new Map<HTMLElement, string>();
  const set = (e: HTMLElement, v: string) => { if (last.get(e) !== v) { last.set(e, v); e.textContent = v; } };
  const map = minimap(el("map") as HTMLCanvasElement, trackId);

  return (h: HudData) => {
    set(place, String(h.place)); set(count, `/${h.count}`); set(lap, `Lap ${h.lap}/${h.laps}`);
    if (!h.finished) set(time, raceTime(h.time));
    set(speed, String(h.speed)); set(gear, h.gear < 0 ? "R" : String(h.gear));
    nitro.style.transform = `scaleX(${h.nitro.toFixed(3)})`;
    nitro.style.filter = h.boosting ? "brightness(1.7)" : "";

    const left = Math.ceil(-h.time / 1000);
    const text = h.finished ? "Finish" : Number.isFinite(h.time) && !h.started ? (left <= 3 ? String(Math.max(1, left)) : "") : h.started && h.time < 900 ? "Go" : "";
    if (last.get(big) !== text) { set(big, text); big.style.color = text === "Go" ? "var(--color-go)" : ""; big.style.animation = "none"; void big.offsetWidth; big.style.animation = "pop .35s ease-out"; }
    set(note, h.wrongWay ? "Wrong way" : h.endsIn >= 0 ? `Race ends in ${Math.ceil(h.endsIn / 1000)}` : "");
    set(net, `${h.fps} fps   ${h.ping} ms`);

    const key = h.cars.map((c) => c.id + c.place + (c.finishMs ? 1 : 0)).join();
    if (board.dataset.key !== key) {
      board.dataset.key = key;
      board.replaceChildren(...(h.count > 1 ? h.cars : []).map((c) => {
        const li = document.createElement("li"), dot = document.createElement("i");
        li.className = `flex items-center gap-2 px-2 py-0.5 ${c.me ? "bg-white/25" : "bg-black/35"}`;
        dot.className = "size-3 shrink-0 rounded-full"; dot.style.background = c.color;
        const name = document.createElement("span"); name.className = "truncate"; name.textContent = `${c.place}  ${c.name}`; // text only: names come from other players
        li.append(dot, name);
        if (c.finishMs) { const t = document.createElement("span"); t.className = "ml-auto"; t.textContent = raceTime(c.finishMs); li.append(t); }
        return li;
      }));
    }
    map(h.cars);
  };
}

function minimap(canvas: HTMLCanvasElement, trackId: string) {
  const t = getTrack(trackId), g = canvas.getContext("2d")!, S = canvas.width, pad = 22;
  const x0 = Math.min(...t.x), x1 = Math.max(...t.x), z0 = Math.min(...t.z), z1 = Math.max(...t.z);
  const k = (S - pad * 2) / Math.max(x1 - x0, z1 - z0);
  const px = (x: number) => S / 2 - (x - (x0 + x1) / 2) * k, py = (z: number) => S / 2 - (z - (z0 + z1) / 2) * k;
  const path = new Path2D();
  for (let i = 0; i < t.count; i += 2) path.lineTo(px(t.x[i]), py(t.z[i]));
  path.closePath();
  return (cars: HudData["cars"]) => {
    g.clearRect(0, 0, S, S);
    g.lineJoin = "round"; g.strokeStyle = "rgba(0,0,0,.55)"; g.lineWidth = 15; g.stroke(path);
    g.strokeStyle = "rgba(255,255,255,.9)"; g.lineWidth = 7; g.stroke(path);
    for (const c of [...cars].sort((a, b) => Number(a.me) - Number(b.me))) {
      g.beginPath(); g.arc(px(c.x), py(c.z), c.me ? 12 : 9, 0, 7);
      g.fillStyle = c.color; g.fill(); g.lineWidth = 4; g.strokeStyle = c.me ? "#fff" : "#000"; g.stroke();
    }
  };
}
