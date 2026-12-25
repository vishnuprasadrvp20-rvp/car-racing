# VP Racer

Arcade street racing in the browser for one to four players, each on their own laptop.

- **Website** (`app/`, `components/`, `game/`): Next.js, Google sign-in, lobby, garage and the three.js race.
- **Game server** (`racer-server/`): Colyseus. Rooms, countdown, lap counting and results.
- **Shared rules** (`racer-server/src/shared/`): cars, tracks and driving physics, used by both.

## Set up (once)

```
npm install
npm run setup
```

`setup` installs the game server and creates `.env.local` with fresh secrets. Then add Google sign-in:

1. Open <https://console.cloud.google.com/apis/credentials> and create a project if you have none.
2. Fill in the **OAuth consent screen** (External). While it is in "Testing", add every player's Gmail address as a test user.
3. **Create credentials > OAuth client ID > Web application**, with the authorised redirect URI
   `http://localhost:3000/api/auth/callback/google`
4. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env.local`.

## Play

```
npm run dev
```

Open <http://localhost:3000>. This starts the website (port 3000) and the game server (port 2567) together.

For real races use the faster production build: `npm run build`, then `npm start`.

## Play from other laptops

Google only allows sign-in on `localhost` or a public `https://` address, so `http://192.168.x.x:3000` will not work.
Give your laptop a public address with a tunnel. For example, with [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/):

1. `cloudflared tunnel --url http://localhost:3000` and note the `https://….trycloudflare.com` address.
2. In `.env.local`, set `NEXTAUTH_URL` to that address.
3. In the Google console, add `<that address>/api/auth/callback/google` as another redirect URI.
4. `npm run build`, then `npm start`. Everyone opens the https address and signs in with their own Google account.

One address is enough: the website passes game traffic on to the game server. Free tunnel addresses change every time,
so for regular play deploy it as below.

## Deploy (Vercel + a game server host)

Vercel can host the website, but not the game server: races need one always-running process that holds the rooms in
memory and keeps a live connection to every player. Put the two halves in different places.

1. **Game server** on Render: New > Blueprint > pick this repository. `render.yaml` holds the settings; check `region` first,
   it cannot be changed later. Enter `GAME_TOKEN_SECRET` when asked. `<its address>/health` should answer `{"ok":true}`.
   The free plan sleeps after 15 idle minutes and takes about a minute to wake, so open `/health` before you play.
   Any other host that runs a long-lived Node process works too: root directory `racer-server`, Node 22 or newer,
   install `npm ci --omit=dev`, start `npm start`, exactly **one** instance.
2. **Website** on Vercel, from the repository root, with these environment variables:

   | Name | Value |
   | --- | --- |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | from the Google console |
   | `NEXTAUTH_URL` | `https://your-site.vercel.app` |
   | `NEXTAUTH_SECRET` | a long random string |
   | `GAME_TOKEN_SECRET` | the same value as on the game server |
   | `NEXT_PUBLIC_GAME_SERVER_URL` | the game server's `https://` address, no trailing slash |

   `NEXT_PUBLIC_` values are built in, so redeploy after changing that one.
3. In the Google console add `https://your-site.vercel.app/api/auth/callback/google` as a redirect URI.

## Controls

| Key | Action |
| --- | --- |
| W A S D or arrows | Drive |
| Space (while turning) | Drift, which fills nitro |
| Shift | Nitro |
| R | Back on track |
| C | Change camera |
| M / Esc | Mute / menu and graphics quality |

## Change things

- Cars: `racer-server/src/shared/cars.ts` (speed, acceleration, grip, body shape)
- Maps: `racer-server/src/shared/tracks.ts` (points on a loop), and their look in `game/themes.ts`
- Checks: `npm test`, `npm run typecheck`, `npm run lint`
