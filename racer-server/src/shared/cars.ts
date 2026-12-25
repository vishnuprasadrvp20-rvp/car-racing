/** Everything about a car: how it drives, and the proportions used to model it. */
export interface CarSpec {
  id: string;
  name: string;
  tagline: string;
  /** Top speed in m/s, before nitro. */
  topSpeed: number;
  /** Peak acceleration in m/s². */
  accel: number;
  /** Lateral grip in m/s²; how hard the car can corner. */
  handling: number;
  color: string;
  body: CarBody;
}

export interface CarBody {
  length: number;
  width: number;
  /** Height of the body at the nose, over the wheels, and at the tail. */
  nose: number;
  fender: number;
  tail: number;
  roof: number;
  /** Cabin centre along the car (+ is forward) and its length. */
  cabinZ: number;
  cabinLength: number;
  wheelRadius: number;
  wing: "none" | "lip" | "low" | "high";
  stripe: boolean;
}

const body = (b: Partial<CarBody>): CarBody => ({
  length: 4.5, width: 1.96, nose: 0.56, fender: 0.84, tail: 0.86, roof: 1.18,
  cabinZ: -0.15, cabinLength: 2.3, wheelRadius: 0.35, wing: "none", stripe: false, ...b,
});

export const CARS: readonly CarSpec[] = [
  { id: "comet", name: "Comet GT", tagline: "Balanced and forgiving. Start here.",
    topSpeed: 82, accel: 18, handling: 40, color: "#1677ff",
    body: body({ wing: "lip", cabinZ: -0.3 }) },
  { id: "fang", name: "Fang R", tagline: "Mid-engine wedge with a mean streak.",
    topSpeed: 86, accel: 18, handling: 38, color: "#e8112d",
    body: body({ nose: 0.48, tail: 0.92, roof: 1.1, cabinZ: 0.2, wing: "low" }) },
  { id: "mirage", name: "Mirage LT", tagline: "Featherweight. Lives for corners.",
    topSpeed: 79, accel: 17, handling: 43, color: "#ff7a00",
    body: body({ length: 4.2, width: 1.9, roof: 1.08, cabinZ: 0.05, cabinLength: 2.0, wing: "high" }) },
  { id: "titan", name: "Titan V8", tagline: "Old-school muscle. Brutal off the line.",
    topSpeed: 85, accel: 22, handling: 36.5, color: "#f2b705",
    body: body({ length: 4.85, width: 2.02, nose: 0.74, fender: 0.94, tail: 0.96, roof: 1.32,
      cabinZ: -0.5, cabinLength: 2.2, wheelRadius: 0.38, wing: "lip", stripe: true }) },
  { id: "pulse", name: "Pulse EV", tagline: "Instant torque, silent menace.",
    topSpeed: 80, accel: 24, handling: 38.5, color: "#d9e2ec",
    body: body({ nose: 0.6, tail: 0.94, roof: 1.24, cabinLength: 2.9, cabinZ: -0.1 }) },
  { id: "nomad", name: "Nomad RS", tagline: "Rally-bred hot hatch. Grips everything.",
    topSpeed: 78, accel: 20, handling: 42, color: "#19b36b",
    body: body({ length: 4.1, nose: 0.72, fender: 0.95, tail: 1.02, roof: 1.44,
      cabinZ: -0.45, cabinLength: 2.7, wheelRadius: 0.37, wing: "high" }) },
  { id: "zephyr", name: "Zephyr X", tagline: "Slippery long-tail. Fastest in a straight line.",
    topSpeed: 93, accel: 16, handling: 36.5, color: "#7c3aed",
    body: body({ length: 4.9, nose: 0.46, fender: 0.82, tail: 0.84, roof: 1.08, cabinZ: 0.35, cabinLength: 2.7, wing: "lip" }) },
  { id: "apex", name: "Apex One", tagline: "Track-day hypercar. Rewards precision.",
    topSpeed: 89, accel: 19, handling: 37.5, color: "#14181f",
    body: body({ length: 4.6, width: 2.04, nose: 0.46, fender: 0.86, tail: 0.92, roof: 1.06,
      cabinZ: 0.3, cabinLength: 2.2, wheelRadius: 0.36, wing: "high", stripe: true }) },
];

export const getCar = (id: string): CarSpec => CARS.find((c) => c.id === id) ?? CARS[0];

/** 0..1 bar values for the garage UI. */
export function carStats(c: CarSpec) {
  const bar = (v: number, min: number, max: number) => 0.25 + (0.75 * (v - min)) / (max - min);
  return {
    speed: bar(c.topSpeed, 76, 93),
    accel: bar(c.accel, 14, 24),
    handling: bar(c.handling, 35, 43),
  };
}
