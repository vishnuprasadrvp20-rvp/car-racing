import { jwtVerify } from "jose";
import type { GameToken } from "./shared/protocol";

const secret = process.env.GAME_TOKEN_SECRET ?? "";
if (secret.length < 32) {
  throw new Error("GAME_TOKEN_SECRET is missing or too short. Run `npm run setup` in the project root.");
}
const key = new TextEncoder().encode(secret);

/** Accepts only tokens the website minted for a signed-in Google account. */
export async function verifyGameToken(token: string | undefined): Promise<GameToken> {
  if (!token) throw new Error("Sign in with Google to play.");
  const { payload } = await jwtVerify(token, key, {
    algorithms: ["HS256"], issuer: "vp-car-racer", audience: "game-server",
  });
  if (!payload.sub) throw new Error("Invalid token.");
  return { sub: payload.sub, name: String(payload.name ?? "Driver"), picture: payload.picture as string | undefined };
}
