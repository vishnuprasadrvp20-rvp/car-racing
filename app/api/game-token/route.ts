import { SignJWT } from "jose";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

/** Swaps the website session for a short-lived token the game server accepts. */
export async function POST() {
  const session = await getServerSession(authOptions);
  const user = session?.user as { id?: string; name?: string | null; image?: string | null } | undefined;
  if (!user?.id) return Response.json({ error: "Sign in to play." }, { status: 401 });

  const secret = process.env.GAME_TOKEN_SECRET ?? "";
  if (secret.length < 32) return Response.json({ error: "GAME_TOKEN_SECRET is not set. Run npm run setup." }, { status: 500 });

  // The email address stays here: other players only ever see a name and picture.
  const token = await new SignJWT({ name: user.name ?? "Driver", picture: user.image ?? undefined })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id).setIssuer("vp-car-racer").setAudience("game-server")
    .setIssuedAt().setExpirationTime("10m")
    .sign(new TextEncoder().encode(secret));
  return Response.json({ token });
}
