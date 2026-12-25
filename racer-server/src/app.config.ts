import { defineRoom, defineServer, monitor } from "colyseus";
import { Lobby } from "./rooms/Lobby";
import { RaceRoom } from "./rooms/RaceRoom";

export default defineServer({
  rooms: {
    race: defineRoom(RaceRoom).enableRealtimeListing(),
    lobby: defineRoom(Lobby),
  },
  express: (app) => {
    app.get("/health", (_req, res) => { res.json({ ok: true }); });
    // Lists and can close every room, so it stays off unless asked for.
    if (process.env.COLYSEUS_MONITOR === "1") app.use("/monitor", monitor());
  },
});
