import type { ThemeId } from "@/racer-server/src/shared/tracks";

export interface Theme {
  sky: { top: string; mid: string; horizon: string; sun: string; stars: number; clouds: number };
  /** Direction towards the sun or moon. */
  sunDir: [number, number, number];
  sunColor: string; sunIntensity: number;
  hemiSky: string; hemiGround: string; hemiIntensity: number;
  fog: string; fogDensity: number;
  exposure: number; bloom: number; bloomThreshold: number;
  ground: string; groundAlt: string; cliff: string;
  hills: number;
  road: string; roadRoughness: number;
  barrier: [string, string]; glow: string | null;
}

export const THEMES: Record<ThemeId, Theme> = {
  coast: {
    sky: { top: "#23508f", mid: "#e08a6a", horizon: "#ffc583", sun: "#ffdca0", stars: 0, clouds: 0.75 },
    sunDir: [-0.72, 0.3, -0.52], sunColor: "#ffbd80", sunIntensity: 3.6,
    hemiSky: "#a9bfe8", hemiGround: "#8a6a4a", hemiIntensity: 1.1,
    fog: "#eeb088", fogDensity: 0.00085, exposure: 0.95, bloom: 0.28, bloomThreshold: 1,
    ground: "#6f8a3c", groundAlt: "#d6b578", cliff: "#a98058", hills: 34,
    road: "#3a3b40", roadRoughness: 0.72, barrier: ["#f4f4f4", "#e23b2e"], glow: null,
  },
  neon: {
    sky: { top: "#05060f", mid: "#141233", horizon: "#54246b", sun: "#a9b8ff", stars: 1, clouds: 0.3 },
    sunDir: [0.4, 0.65, -0.5], sunColor: "#8fa4ff", sunIntensity: 1.1,
    hemiSky: "#5a55a8", hemiGround: "#2a1838", hemiIntensity: 1.5,
    fog: "#21143a", fogDensity: 0.0018, exposure: 1.15, bloom: 0.62, bloomThreshold: 0.85,
    ground: "#14141d", groundAlt: "#1c1b29", cliff: "#101018", hills: 0,
    road: "#1b1c24", roadRoughness: 0.3, barrier: ["#1d2030", "#2a2f45"], glow: "#00e5ff",
  },
  canyon: {
    sky: { top: "#2a6fbf", mid: "#8fc0e0", horizon: "#f6dcb4", sun: "#fff2cf", stars: 0, clouds: 0.35 },
    sunDir: [0.5, 0.62, 0.45], sunColor: "#ffe9c4", sunIntensity: 3.6,
    hemiSky: "#bcd8f5", hemiGround: "#b0693c", hemiIntensity: 1.1,
    fog: "#ecc9a0", fogDensity: 0.0009, exposure: 0.9, bloom: 0.2, bloomThreshold: 1,
    ground: "#c9814a", groundAlt: "#e0a566", cliff: "#a34f2b", hills: 55,
    road: "#45403d", roadRoughness: 0.85, barrier: ["#f2ede4", "#d9742b"], glow: null,
  },
  alpine: {
    sky: { top: "#2f6ab0", mid: "#9cc6ea", horizon: "#eaf4fc", sun: "#ffffff", stars: 0, clouds: 0.6 },
    sunDir: [-0.5, 0.55, 0.5], sunColor: "#fff3e2", sunIntensity: 3,
    hemiSky: "#cfe4ff", hemiGround: "#93a4b8", hemiIntensity: 1.1,
    fog: "#d3e4f3", fogDensity: 0.0011, exposure: 0.82, bloom: 0.18, bloomThreshold: 1,
    ground: "#e9f1f9", groundAlt: "#cddcec", cliff: "#6d7480", hills: 95,
    road: "#3b3f46", roadRoughness: 0.6, barrier: ["#e8edf2", "#2468c9"], glow: null,
  },
};
