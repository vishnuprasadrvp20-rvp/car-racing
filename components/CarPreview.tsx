"use client";

import { useEffect, useRef } from "react";
import type { Showroom } from "@/game/showroom";

/** Turntable view of one car. The 3D code loads on demand, so pages show up first. */
export function CarPreview({ carId, color }: { carId: string; color: string }) {
  const host = useRef<HTMLDivElement>(null), show = useRef<Showroom | null>(null), want = useRef({ carId, color });

  useEffect(() => {
    let gone = false;
    void import("@/game/showroom").then(({ Showroom }) => {
      if (gone || !host.current) return;
      show.current = new Showroom(host.current);
      show.current.set(want.current.carId, want.current.color);
    });
    return () => { gone = true; show.current?.dispose(); show.current = null; };
  }, []);

  useEffect(() => { want.current = { carId, color }; show.current?.set(carId, color); }, [carId, color]);

  return <div ref={host} className="h-full w-full" aria-hidden
    // Fade the edges so the lit floor never ends in a hard line.
    style={{ maskImage: "linear-gradient(to right, transparent, #000 18%, #000 82%, transparent), linear-gradient(to bottom, #000 80%, transparent)", maskComposite: "intersect" }} />;
}
