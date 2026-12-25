import "server-only";
import { getServerSession } from "next-auth";
import { connection } from "next/server";
import { authOptions } from "./auth";

export interface SessionUser { id: string; name: string; image: string }

export async function getUser(): Promise<SessionUser | null> {
  // NextAuth generates a random CSRF token while reading the session. Waiting for a real
  // request keeps that out of the prerendered page, which Next.js would otherwise reject.
  await connection();
  const user = (await getServerSession(authOptions))?.user as { id?: string; name?: string | null; image?: string | null } | undefined;
  return user?.id ? { id: user.id, name: user.name ?? "Driver", image: user.image ?? "" } : null;
}

/** Only pass on something shaped like a room code. */
export const roomParam = (v: string | string[] | undefined) => (typeof v === "string" && /^[A-Za-z0-9]{5}$/.test(v) ? v.toUpperCase() : "");
