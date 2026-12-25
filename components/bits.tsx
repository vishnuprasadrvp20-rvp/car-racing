"use client";

import Image from "next/image";
import { useMemo } from "react";
import { getTrack } from "@/racer-server/src/shared/tracks";

export function Avatar({ src, name, size = 36 }: { src: string; name: string; size?: number }) {
  return src.startsWith("https://")
    ? <Image unoptimized src={src} alt="" width={size} height={size} referrerPolicy="no-referrer" className="shrink-0 rounded-full" />
    : <span className="grid shrink-0 place-items-center rounded-full bg-raised font-bold" style={{ width: size, height: size }}>{name.slice(0, 1).toUpperCase()}</span>;
}

/** Shape of a track, drawn from the same data the cars drive on. */
export function TrackMap({ id, className, stroke = 26 }: { id: string; className?: string; stroke?: number }) {
  const { d, box } = useMemo(() => {
    const t = getTrack(id), xs: number[] = [], zs: number[] = [];
    let path = "";
    // Mirrored in x so that right-hand bends look right-handed from above.
    for (let i = 0; i < t.count; i += 3) { const x = -t.x[i], z = -t.z[i]; xs.push(x); zs.push(z); path += `${i ? "L" : "M"}${x.toFixed(0)} ${z.toFixed(0)}`; }
    const x0 = Math.min(...xs) - 30, z0 = Math.min(...zs) - 30;
    return { d: path + "Z", box: `${x0} ${z0} ${Math.max(...xs) + 30 - x0} ${Math.max(...zs) + 30 - z0}` };
  }, [id]);
  return <svg viewBox={box} className={className} aria-hidden><path d={d} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinejoin="round" /></svg>;
}
