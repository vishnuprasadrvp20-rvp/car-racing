import type { CarInput } from "@/racer-server/src/shared/physics";

const KEYS: Record<string, string> = {
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  Space: "drift", ShiftLeft: "nitro", ShiftRight: "nitro", KeyN: "nitro",
};

export class Controls {
  private held = new Set<string>();
  /** `onPress` receives one-shot keys: KeyR, KeyC, KeyM. */
  constructor(private onPress: (code: string) => void) {
    addEventListener("keydown", this.down); addEventListener("keyup", this.up); addEventListener("blur", this.clear);
  }
  private down = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (KEYS[e.code]) { this.held.add(e.code); e.preventDefault(); }
    if (!e.repeat) this.onPress(e.code);
  };
  private up = (e: KeyboardEvent) => { this.held.delete(e.code); };
  /** Losing focus must not leave a key stuck down. */
  private clear = () => this.held.clear();

  read(): CarInput {
    const on = (name: string) => { for (const c of this.held) if (KEYS[c] === name) return 1; return 0; };
    return { throttle: on("up"), brake: on("down"), steer: on("right") - on("left"), drift: on("drift") === 1, nitro: on("nitro") === 1 };
  }
  dispose() { removeEventListener("keydown", this.down); removeEventListener("keyup", this.up); removeEventListener("blur", this.clear); }
}
