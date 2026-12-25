# VP Racer game server

Colyseus server for the lobby, race rooms, countdown, lap counting and results. Start it from the project root
with `npm run dev` or `npm start`; see the main README.

- `src/rooms/RaceRoom.ts`: one race room, up to four players
- `src/rooms/Lobby.ts`: live list of public rooms
- `src/token.ts`: accepts only tokens issued by the website after Google sign-in
- `src/shared/`: cars, tracks and physics, also used by the browser

Players simulate their own car so that steering is instant. The server checks each move is physically possible,
counts laps and times the finish. Rooms live in memory, so run a single process.

Settings: `GAME_TOKEN_SECRET` (required), `GAME_PORT` (default 2567), `COLYSEUS_MONITOR=1` to enable `/monitor`
(it can close rooms, so do not expose it publicly).
