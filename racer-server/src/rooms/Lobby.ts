import { LobbyRoom } from "colyseus";
import { verifyGameToken } from "../token";

/** Live list of open rooms, for signed-in players only. */
export class Lobby extends LobbyRoom {
  static onAuth(token: string) {
    return verifyGameToken(token);
  }
}
