// Creates .env.local with fresh secrets, keeping anything already filled in.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

let env = readFileSync(existsSync(".env.local") ? ".env.local" : ".env.example", "utf8");
for (const key of ["NEXTAUTH_SECRET", "GAME_TOKEN_SECRET"]) {
  const secret = randomBytes(32).toString("base64url");
  if (new RegExp(`^${key}=.+$`, "m").test(env)) continue;
  env = new RegExp(`^${key}=`, "m").test(env) ? env.replace(new RegExp(`^${key}=.*$`, "m"), `${key}=${secret}`) : `${env.trimEnd()}\n${key}=${secret}\n`;
}
writeFileSync(".env.local", env);
console.log(/^GOOGLE_CLIENT_ID=.+$/m.test(env)
  ? ".env.local is ready."
  : ".env.local is ready. Next: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (see README.md).");
