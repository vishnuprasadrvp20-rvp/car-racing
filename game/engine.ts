import * as THREE from "three";
import type { Room } from "@colyseus/sdk";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { botInput } from "@/racer-server/src/shared/bot";
import { getCar, type CarSpec } from "@/racer-server/src/shared/cars";
import { NITRO_SPEED, PHYSICS_DT, collideCars, createCar, resetCar, stepCar, type CarInput, type CarState } from "@/racer-server/src/shared/physics";
import { FLAG_BOOST, FLAG_BRAKE, FLAG_DRIFT, SEND_RATE, type CarUpdate, type RaceView } from "@/racer-server/src/shared/protocol";
import { getTrack, lapDelta, type Track } from "@/racer-server/src/shared/tracks";
import { RaceAudio } from "./audio";
import { createCarModel, type CarModel } from "./carModel";
import { Effects } from "./effects";
import { Controls } from "./input";
import { RemoteCar } from "./remoteCar";
import { buildWorld, type World } from "./world";

export type Quality = "auto" | "high" | "medium" | "low";

/** Remembers that this computer needs the light graphics path. */
const LITE_KEY = "vp-lite";
const limits: Record<Quality, number> = { auto: 1.5, high: 2, medium: 1, low: 0.75 };

export interface HudData {
  speed: number; gear: number; nitro: number; boosting: boolean; drifting: boolean;
  lap: number; laps: number; place: number; count: number;
  /** Milliseconds since the green light; negative during the countdown. */
  time: number; started: boolean; finished: boolean; wrongWay: boolean;
  ping: number; fps: number; endsIn: number;
  cars: { id: string; name: string; color: string; x: number; z: number; place: number; me: boolean; finishMs: number }[];
}

interface Other { model: CarModel; net: RemoteCar; blob: THREE.Mesh; tag: THREE.Sprite; pitch: number; lastSpeed: number; spec: CarSpec }

const NO_INPUT: CarInput = { throttle: 0, brake: 0, steer: 0, drift: false, nitro: false };
const { clamp, lerp } = THREE.MathUtils;
const angle = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class RaceEngine {
  private renderer: THREE.WebGLRenderer;
  /** Off entirely in lite mode, which draws straight to the screen. */
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private lite: boolean; private minScale: number;
  private camera = new THREE.PerspectiveCamera(62, 1, 0.3, 4000);
  private world: World;
  private effects: Effects;
  private controls: Controls;
  private audio: RaceAudio | null = null;
  private track: Track;

  private spec: CarSpec;
  private car: CarState;
  private prev = { x: 0, y: 0, z: 0, heading: 0 };
  private model: CarModel;
  private blob: THREE.Mesh;
  private others = new Map<string, Other>();
  private obstacles: { x: number; y: number; z: number; vx: number; vz: number; heading: number }[] = [];
  private taken: number[];

  private raf = 0; private last = 0; private acc = 0; private sendAt = 0; private hudAt = 0; private elapsed = 0;
  private dist = -10; private lastS: number;
  private camHeading: number; private camMode = 0; private shake = 0; private pitch = 0; private roll = 0; private lastSpeed = 0;
  private lastBeep = 99; private wrongFor = 0; private wasFinished = false;
  private offset = 0; private rtt = Infinity; private ping = 0; private syncTimer: ReturnType<typeof setInterval>;
  private scale: number; private maxScale: number; private frames = 0; private frameTime = 0; private fps = 60; private slow = 0; private settle = 0;
  private cleanup: (() => void)[] = [];
  private disposed = false;
  private v = new THREE.Vector3(); private look = new THREE.Vector3();
  private dustColor: THREE.Color;

  constructor(
    private canvas: HTMLCanvasElement,
    private room: Room,
    private quality: Quality,
    private onHud: (h: HudData) => void,
  ) {
    const state = this.state, me = state.players.get(room.sessionId)!;
    this.track = getTrack(state.trackId);
    this.spec = getCar(me.carId);
    this.car = createCar(this.track, me.slot);
    this.dist = -(this.track.length - this.car.loc.s);
    this.lastS = this.car.loc.s;
    this.camHeading = this.car.heading;
    this.taken = this.track.pickups.map(() => 0);

    this.lite = quality === "low" || (quality === "auto" && localStorage.getItem(LITE_KEY) === "1");
    this.minScale = this.lite ? 0.4 : 0.65;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = !this.lite;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.world = buildWorld(this.track, this.renderer, this.lite);
    this.renderer.toneMappingExposure = this.world.theme.exposure;
    this.dustColor = new THREE.Color(this.world.theme.groundAlt);
    const { scene, theme } = this.world;
    scene.add(this.camera);
    this.effects = new Effects(this.camera);
    scene.add(this.effects.group);

    this.model = createCarModel(this.spec, me.color, this.lite);
    this.blob = this.makeBlob();
    scene.add(this.model.group, this.blob);

    if (!this.lite) {
      this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: quality === "high" ? 4 : 2 }));
      this.composer.addPass(new RenderPass(scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), theme.bloom, 0.5, theme.bloomThreshold);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }

    this.maxScale = Math.min(devicePixelRatio, this.lite ? 0.75 : limits[quality]);
    this.scale = Math.min(this.maxScale, 1.25);
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(canvas.parentElement!);
    this.resize();

    this.controls = new Controls((code) => this.press(code));
    this.syncTimer = setInterval(() => this.syncClock(), 3000);
    for (let i = 0; i < 4; i++) setTimeout(() => this.syncClock(), i * 180);
    const onState = () => this.readState();
    room.onStateChange(onState);
    const offCorrect = room.onMessage("correct", (m: { s: number }) => { resetCar(this.car, this.track, m.s); this.lastS = m.s; this.snapPrev(); });
    this.cleanup.push(() => observer.disconnect(), () => room.onStateChange.remove(onState), offCorrect);
    this.snapPrev();
    this.readState();
  }

  private get state() { return this.room.state as unknown as RaceView; }

  private draw(dt: number) {
    if (this.composer) this.composer.render(dt); else this.renderer.render(this.world.scene, this.camera);
  }

  /** Time a few real frames, waiting for the graphics card to finish each one. */
  private benchmark() {
    const gl = this.renderer.getContext(), px = new Uint8Array(4);
    const shot = () => { this.draw(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    shot(); shot();
    const t = performance.now();
    for (let i = 0; i < 4; i++) shot();
    return (performance.now() - t) / 4;
  }

  /**
   * Compile every shader and upload every texture before the lights, so the race itself
   * never hitches. Resolves to "too-slow" when the caller should start again in lite mode.
   */
  async prepare(): Promise<"ok" | "too-slow"> {
    this.updateCamera(1, this.car.x, this.car.y, this.car.z);
    this.effects.group.visible = true;
    await this.renderer.compileAsync(this.world.scene, this.camera);
    if (this.disposed) return "ok";
    if (!this.lite && this.quality === "auto") {
      if (this.benchmark() > 24) { localStorage.setItem(LITE_KEY, "1"); return "too-slow"; }
    } else if (this.lite) {
      const ms = this.benchmark();
      if (ms > 14) { this.scale = Math.max(this.minScale, this.scale * Math.sqrt(14 / ms)); this.resize(); }
    }
    this.draw(0.016);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    this.room.send("loaded");
    return "ok";
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.maxScale = Math.min(devicePixelRatio, this.lite ? Math.min(1, limits[q]) : limits[q]);
    this.scale = this.maxScale; this.slow = 0; this.settle = 0;
    if (this.bloom) this.bloom.enabled = q !== "low";
    this.world.sun.castShadow = q !== "low";
    this.resize();
  }
  setMuted(m: boolean) { this.audio?.setMuted(m); }

  private makeBlob() {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d")!, r = g.createRadialGradient(32, 32, 8, 32, 32, 32);
    r.addColorStop(0, "rgba(0,0,0,.75)"); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 5.6).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    m.rotation.order = "YXZ";
    return m;
  }

  private makeTag(name: string, color: string) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 64;
    const g = c.getContext("2d")!;
    g.font = "700 30px Arial"; g.textAlign = "center"; g.textBaseline = "middle";
    const w = Math.min(244, g.measureText(name).width + 36);
    g.fillStyle = "rgba(8,10,16,.72)"; g.beginPath(); g.roundRect(128 - w / 2, 8, w, 44, 10); g.fill();
    g.fillStyle = color; g.fillRect(128 - w / 2 + 8, 48, w - 16, 4);
    g.fillStyle = "#fff"; g.fillText(name, 128, 30, 220);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    s.scale.set(3.6, 0.9, 1); s.position.y = 2.3;
    return s;
  }

  private readState() {
    const now = this.serverNow(), seen = new Set<string>();
    this.state.players.forEach((p, id) => {
      if (id === this.room.sessionId) return;
      seen.add(id);
      let o = this.others.get(id);
      if (!o) {
        const spec = getCar(p.carId), model = createCarModel(spec, p.color, this.lite), blob = this.makeBlob(), tag = this.makeTag(p.name, p.color);
        model.group.add(tag);
        this.world.scene.add(model.group, blob);
        o = { model, blob, tag, spec, net: new RemoteCar(), pitch: 0, lastSpeed: 0 };
        Object.assign(o.net.out, { x: p.x, y: p.y, z: p.z, h: p.heading });
        this.others.set(id, o);
      }
      if (p.clock > 0) o.net.push(p, now);
    });
    for (const [id, o] of this.others) if (!seen.has(id)) {
      this.world.scene.remove(o.model.group, o.blob); o.model.dispose(); this.others.delete(id);
    }
  }

  private serverNow() { return performance.now() + this.offset; }

  private syncClock() {
    if (this.disposed) return;
    const sent = performance.now();
    this.room.request("clock").then((server: unknown) => {
      const rtt = performance.now() - sent;
      this.ping = Math.round(rtt);
      // The fastest round trip gives the most accurate estimate.
      if (rtt <= this.rtt * 1.1) { this.rtt = Math.min(rtt, this.rtt); this.offset = (server as number) + rtt / 2 - performance.now(); }
      else this.rtt *= 1.05;
    }).catch(() => {});
  }

  private press(code: string) {
    if (!this.audio) { this.audio = new RaceAudio(); this.audio.setMuted(localStorage.getItem("vp-muted") === "1"); }
    this.audio.resume();
    if (code === "KeyC") this.camMode = (this.camMode + 1) % 3;
    if (code === "KeyR" && this.started && !this.finished) { resetCar(this.car, this.track); this.snapPrev(); }
  }

  private get started() { const { phase, startAt } = this.state; return phase === "racing" || phase === "results" || (phase === "countdown" && startAt > 0 && this.serverNow() >= startAt); }
  private get finished() { return (this.state.players.get(this.room.sessionId)?.finishMs ?? 0) > 0; }

  private snapPrev() { const { x, y, z, heading } = this.car; this.prev = { x, y, z, heading }; }

  private resize() {
    const box = this.canvas.parentElement!, w = Math.max(1, box.clientWidth), h = Math.max(1, box.clientHeight);
    this.renderer.setPixelRatio(this.scale); this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(this.scale); this.composer?.setSize(w, h);
    this.canvas.style.width = "100%"; this.canvas.style.height = "100%";
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** Trade a little resolution for smoothness whenever the machine falls behind. */
  private adapt(dt: number) {
    this.frames++; this.frameTime += dt;
    if (this.frameTime < 1) return;
    this.fps = Math.round(this.frames / this.frameTime);
    this.frames = 0; this.frameTime = 0;
    if (++this.settle < 2 || this.quality !== "auto") return;
    if (this.fps < 52) {
      if (this.scale > this.minScale) { this.scale = Math.max(this.minScale, this.scale * (this.fps < 35 ? 0.7 : 0.86)); this.resize(); this.maxScale = Math.min(this.maxScale, this.scale * 1.08); }
      else if (++this.slow === 2 && this.bloom) this.bloom.enabled = false;
      else if (this.slow === 4) { this.world.sun.castShadow = false; localStorage.setItem(LITE_KEY, "1"); }
      this.settle = 0;
    } else if (this.fps >= 58 && this.scale < this.maxScale - 0.04 && this.settle > 5) {
      this.scale = Math.min(this.maxScale, this.scale * 1.1); this.resize(); this.settle = 0;
    }
  }

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const real = Math.max(0, (now - this.last) / 1000), dt = Math.min(real, 0.1);
    this.last = now; this.elapsed += dt;
    if (real < 0.5) this.adapt(real); // ignore gaps from a hidden tab

    const input = !this.started ? NO_INPUT : this.finished ? { ...botInput(this.car, this.spec, this.track), nitro: false } : this.controls.read();
    this.moveOthers(dt);
    this.acc += dt;
    let hit = 0;
    while (this.acc >= PHYSICS_DT) {
      this.acc -= PHYSICS_DT;
      this.snapPrev();
      if (!this.started) continue;
      stepCar(this.car, input, this.spec, this.track, PHYSICS_DT);
      for (const o of this.obstacles) collideCars(this.car, o);
      hit = Math.max(hit, this.car.hit);
    }
    const c = this.car, a = this.acc / PHYSICS_DT;
    this.dist += lapDelta(this.track, this.lastS, c.loc.s); this.lastS = c.loc.s;

    const x = lerp(this.prev.x, c.x, a), y = lerp(this.prev.y, c.y, a), z = lerp(this.prev.z, c.z, a);
    const heading = this.prev.heading + angle(this.prev.heading, c.heading) * a;
    this.placeOwn(dt, x, y, z, heading, input);
    this.fx(dt, x, y, z, hit);
    this.updatePickups();
    this.updateCamera(dt, x, y, z);
    this.world.update(this.elapsed);
    this.followShadow(x, y, z);
    this.sound(input, hit);
    this.draw(dt);
    this.send(now, input);
    if (now - this.hudAt > 50) { this.hudAt = now; this.hud(); }
  };

  private placeOwn(dt: number, x: number, y: number, z: number, heading: number, input: CarInput) {
    const c = this.car, g = this.model.group;
    const along = Math.sin(heading) * c.loc.tx + Math.cos(heading) * c.loc.tz;
    const targetPitch = c.airborne ? -Math.atan2(c.vy, 40) * 0.6 : -Math.atan(c.loc.slope) * along;
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 10);
    g.position.set(x, y, z);
    g.rotation.set(this.pitch, heading, 0);
    const accel = clamp((c.speed - this.lastSpeed) / Math.max(dt, 1e-3), -40, 25); this.lastSpeed = c.speed;
    const ch = this.model.chassis;
    ch.rotation.x += (clamp(-accel * 0.0016, -0.03, 0.05) - ch.rotation.x) * Math.min(1, dt * 7);
    this.roll += (c.steer * Math.min(1, c.speed / 40) * -0.055 - this.roll) * Math.min(1, dt * 7);
    ch.rotation.z = this.roll;
    ch.position.y = c.offroad ? Math.sin(this.elapsed * 47) * 0.012 * Math.min(1, c.speed / 20) : 0;
    this.model.animate(dt, c.speed, c.steer, input.brake > 0, c.boosting);
    this.blob.position.set(x, c.loc.ground + 0.03, z); this.blob.rotation.set(-Math.atan(c.loc.slope) * along, heading, 0);
  }

  private moveOthers(dt: number) {
    const now = this.serverNow();
    this.obstacles.length = 0;
    for (const [id, o] of this.others) {
      const s = o.net.sample(now), g = o.model.group;
      const dy = s.y - g.position.y, dh = Math.hypot(s.x - g.position.x, s.z - g.position.z);
      if (dh > 0.02 && dh < 20) o.pitch += (-Math.atan2(dy, dh) - o.pitch) * Math.min(1, dt * 6);
      g.position.set(s.x, s.y, s.z); g.rotation.set(o.pitch, s.h, 0);
      o.model.chassis.rotation.z += (-s.steer * 0.05 - o.model.chassis.rotation.z) * Math.min(1, dt * 7);
      o.model.animate(dt, s.speed, s.steer, (s.flags & FLAG_BRAKE) > 0, (s.flags & FLAG_BOOST) > 0);
      o.blob.position.set(s.x, s.y + 0.03, s.z); o.blob.rotation.set(o.pitch, s.h, 0);
      const vx = Math.sin(s.h) * s.speed, vz = Math.cos(s.h) * s.speed;
      if (s.flags & FLAG_DRIFT) this.effects.drift(id, s.x, s.y, s.z, s.h, vx, vz); else this.effects.endDrift(id);
      const far = g.position.distanceTo(this.camera.position);
      o.tag.scale.set(3.6, 0.9, 1).multiplyScalar(clamp(far / 22, 0.75, 5));
      o.tag.position.y = 1.9 + clamp(far / 40, 0.2, 3.5);
      const p = this.state.players.get(id);
      if (p?.connected) this.obstacles.push({ x: s.x, y: s.y, z: s.z, vx, vz, heading: s.h });
    }
  }

  private fx(dt: number, x: number, y: number, z: number, hit: number) {
    const c = this.car;
    if ((c.drifting || Math.abs(c.slip) > 6) && !c.airborne) this.effects.drift("me", x, y, z, c.heading, c.vx, c.vz); else this.effects.endDrift("me");
    if (c.offroad && c.speed > 15 && !c.airborne) this.effects.dust(x - Math.sin(c.heading) * 1.8, y, z - Math.cos(c.heading) * 1.8, this.dustColor);
    if (hit > 1.5) {
      const side = Math.sign(c.loc.lateral);
      this.effects.spark(x - c.loc.tz * side, y, z + c.loc.tx * side, c.vx, c.vz, Math.min(22, 4 + hit));
      this.shake = Math.min(0.55, this.shake + hit * 0.02);
    }
    this.effects.update(dt, this.canvas.height * 0.8, c.boosting ? 1 : clamp((c.speed - 62) / 60, 0, 0.35));
  }

  private updatePickups() {
    const { pickups } = this.world, m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(this.v.set(0, 1, 0), this.elapsed * 2.4);
    this.track.pickups.forEach((p, i) => {
      if (this.started && !this.taken[i] && Math.hypot(p.x - this.car.x, p.z - this.car.z) < 3) {
        this.taken[i] = this.elapsed; this.car.nitro = Math.min(1, this.car.nitro + 0.34); this.audio?.pickup();
      } else if (this.taken[i] && this.elapsed - this.taken[i] > 12) this.taken[i] = 0;
      const s = this.taken[i] ? 0 : 1;
      m.compose(this.look.set(p.x, p.y + 1.25 + Math.sin(this.elapsed * 3 + i) * 0.15, p.z), q, this.v.set(s, s, s));
      pickups.setMatrixAt(i, m);
    });
    pickups.instanceMatrix.needsUpdate = true;
  }

  private updateCamera(dt: number, x: number, y: number, z: number) {
    const c = this.car, cam = this.camera, fast = clamp(c.speed / 90, 0, 1.2);
    // Trail the direction of travel a little, so drifts swing the car across the screen.
    const travel = c.speed > 6 ? Math.atan2(c.vx, c.vz) : c.heading;
    const want = c.heading + angle(c.heading, travel) * 0.45;
    this.camHeading += angle(this.camHeading, want) * (1 - Math.exp(-dt * 7.5));
    const fx = Math.sin(this.camHeading), fz = Math.cos(this.camHeading);
    this.shake = Math.max(0, this.shake - dt * 1.4);
    const jitter = this.shake * 0.35 + (c.boosting ? 0.018 : 0) + Math.max(0, fast - 0.75) * 0.02;
    const jx = Math.sin(this.elapsed * 61) * jitter, jy = Math.sin(this.elapsed * 73 + 1) * jitter;
    if (this.camMode === 2) {
      const hx = Math.sin(c.heading), hz = Math.cos(c.heading);
      cam.position.set(x + hx * 0.9, y + 1.12 + jy * 0.5, z + hz * 0.9);
      this.look.set(x + hx * 20, y + 0.9 - Math.sin(this.pitch) * 20, z + hz * 20);
    } else {
      const back = (this.camMode === 1 ? 9.4 : 6.1) + fast * 1.1, up = this.camMode === 1 ? 3.6 : 2.15;
      cam.position.set(x - fx * back + fz * jx, Math.max(y + up - Math.sin(-this.pitch) * back * 0.7, c.loc.ground + 0.9) + jy, z - fz * back - fx * jx);
      this.look.set(x + fx * 7, y + 1.0 + Math.sin(-this.pitch) * 5, z + fz * 7);
    }
    cam.lookAt(this.look);
    const fov = 60 + fast * 15 + (c.boosting ? 9 : 0);
    if (Math.abs(cam.fov - fov) > 0.02) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 4); cam.updateProjectionMatrix(); }
  }

  private followShadow(x: number, y: number, z: number) {
    // Move the light in whole shadow-map texels so edges do not shimmer.
    const { sun, theme } = this.world, d = this.v.set(...theme.sunDir).normalize(), step = 110 / 2048 * 8;
    const px = Math.round((x + Math.sin(this.camHeading) * 28) / step) * step, pz = Math.round((z + Math.cos(this.camHeading) * 28) / step) * step, py = Math.round(y);
    sun.target.position.set(px, py, pz);
    sun.position.set(px + d.x * 160, py + d.y * 160, pz + d.z * 160);
  }

  private gear() {
    const f = clamp(this.car.speed / (this.spec.topSpeed * NITRO_SPEED), 0, 0.999), g = Math.floor(f ** 0.8 * 7);
    const lo = (g / 7) ** 1.25, hi = ((g + 1) / 7) ** 1.25;
    return { gear: g + 1, rpm: 0.3 + 0.7 * ((f - lo) / (hi - lo)) };
  }

  private sound(input: CarInput, hit: number) {
    const left = Math.ceil((this.state.startAt - this.serverNow()) / 1000);
    if (this.state.phase === "countdown" && left !== this.lastBeep) { if (left <= 3 && left > 0) this.audio?.beep(); if (left <= 0) this.audio?.beep(true); this.lastBeep = left; }
    if (this.finished && !this.wasFinished) { this.wasFinished = true; this.audio?.finish(); }
    if (!this.audio) return;
    const c = this.car;
    this.audio.update(this.started ? this.gear().rpm : this.controls.read().throttle * 0.6 + 0.1, input.throttle, clamp(c.speed / 90, 0, 1.2), c.boosting, c.airborne ? 0 : (c.drifting ? 0.5 : 0) + Math.abs(c.slip) / 30);
    if (hit > 1.5) this.audio.crash(hit);
  }

  private send(now: number, input: CarInput) {
    if (this.state.phase !== "racing" || now < this.sendAt) return;
    this.sendAt = Math.max(this.sendAt + 1000 / SEND_RATE, now - 20);
    const c = this.car, r = (v: number) => Math.round(v * 1000) / 1000;
    const flags = (c.boosting ? FLAG_BOOST : 0) | (c.drifting ? FLAG_DRIFT : 0) | (input.brake ? FLAG_BRAKE : 0);
    const update: CarUpdate = [Math.round(this.serverNow()), r(c.x), r(c.y), r(c.z), r(Math.atan2(Math.sin(c.heading), Math.cos(c.heading))), r(c.speed), r(c.steer), flags];
    if (this.room.connection?.isOpen) this.room.send("u", update);
  }

  private hud() {
    const c = this.car, state = this.state, me = state.players.get(this.room.sessionId);
    const back = c.vx * c.loc.tx + c.vz * c.loc.tz < -4;
    this.wrongFor = back ? this.wrongFor + 0.05 : 0;
    const cars: HudData["cars"] = [];
    state.players.forEach((p, id) => {
      const mine = id === this.room.sessionId, o = this.others.get(id);
      cars.push({ id, name: p.name, color: p.color, place: p.place, me: mine, finishMs: p.finishMs, x: mine ? c.x : o?.net.out.x ?? p.x, z: mine ? c.z : o?.net.out.z ?? p.z });
    });
    cars.sort((a, b) => a.place - b.place);
    const now = this.serverNow();
    this.onHud({
      speed: Math.round(Math.abs(c.speed) * 3.6), gear: c.speed < -0.5 ? -1 : this.gear().gear, nitro: c.nitro, boosting: c.boosting, drifting: c.drifting,
      lap: clamp(Math.floor(this.dist / this.track.length) + 1, 1, state.laps), laps: state.laps, place: me?.place ?? 1, count: cars.length,
      time: state.startAt ? now - state.startAt : -Infinity, started: this.started, finished: this.finished, wrongWay: this.wrongFor > 0.6,
      ping: this.ping, fps: this.fps, endsIn: cars.some((p) => p.finishMs) ? Math.max(0, state.endAt - now) : -1, cars,
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf); clearInterval(this.syncTimer);
    this.cleanup.forEach((f) => f());
    this.controls.dispose(); this.audio?.dispose();
    for (const o of this.others.values()) { this.world.scene.remove(o.model.group); o.model.dispose(); }
    this.world.scene.remove(this.model.group); // car geometry is cached for the garage
    this.model.dispose();
    this.world.dispose();
    this.composer?.dispose(); this.renderer.dispose();
  }
}
