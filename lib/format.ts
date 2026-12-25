export function raceTime(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, h = Math.floor(ms / 10) % 100;
  return `${m}:${String(s).padStart(2, "0")}.${String(h).padStart(2, "0")}`;
}
