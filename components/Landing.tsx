"use client";

import { signIn } from "next-auth/react";
import { useState, type ReactNode } from "react";
import { CARS } from "@/racer-server/src/shared/cars";
import { CarPreview } from "./CarPreview";

export function Landing({ children }: { children: ReactNode }) {
  return (
    <main className="relative h-dvh min-h-[560px] overflow-hidden">
      <div className="absolute inset-0 md:left-[24%]"><CarPreview carId="fang" color={CARS[1].color} /></div>
      <div className="absolute inset-0 bg-linear-to-t from-ink via-ink/20 to-transparent md:bg-linear-to-r md:via-transparent" />
      <div className="relative flex h-full max-w-xl flex-col justify-end gap-6 p-6 sm:p-10 md:justify-center lg:pl-20">
        <h1 className="display text-7xl sm:text-8xl lg:text-9xl">VP<br />Racer</h1>
        <p className="max-w-sm text-lg text-[#c6d0d9]">Pick a car, share a room code, and race up to three friends on their own laptops.</p>
        {children}
      </div>
    </main>
  );
}

export function SignIn({ next, code, configured, failed }: { next: string; code: string; configured: boolean; failed: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col items-start gap-3">
      {code && <p>You are invited to room <b className="text-flame">{code}</b>.</p>}
      <button className="btn min-h-12 border-white bg-white text-[#1f1f1f] hover:bg-[#e8ecef]!" disabled={busy || !configured}
        onClick={() => { setBusy(true); void signIn("google", { callbackUrl: next }); }}>
        <GoogleMark /> {busy ? "Opening Google…" : "Sign in with Google"}
      </button>
      {failed && configured && <p role="alert" className="text-sm text-[#ffb39a]">Google sign-in did not finish. Please try again.</p>}
      {!configured && <p role="alert" className="max-w-sm text-sm text-[#ffb39a]">Google sign-in is not set up yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.local, then restart. The steps are in README.md.</p>}
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
