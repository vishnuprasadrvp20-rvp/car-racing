import * as THREE from "three";

/** Fixed-size particle pool: nothing is allocated while racing, so no garbage-collector hitches. */
class Particles {
  readonly points: THREE.Points;
  private next = 0;
  private pos; private vel; private data; private life; private max; private grow;

  constructor(private n: number, additive: boolean) {
    this.pos = new Float32Array(n * 3).fill(-9999); this.vel = new Float32Array(n * 3);
    this.data = new Float32Array(n * 4); // r, g, b, alpha
    this.life = new Float32Array(n); this.max = new Float32Array(n).fill(1); this.grow = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("tint", new THREE.BufferAttribute(this.data, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("size", new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { scale: { value: 600 } },
      vertexShader: "attribute vec4 tint; attribute float size; uniform float scale; varying vec4 c; void main(){ c = tint; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = min(size * scale / max(.1, -p.z), 420.); }",
      fragmentShader: "varying vec4 c; void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = c.a * smoothstep(1., .1, d); if (a < .004) discard; gl_FragColor = vec4(c.rgb, a); }",
    }));
    this.points.frustumCulled = false;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, r: number, g: number, b: number, a: number) {
    const i = this.next; this.next = (i + 1) % this.n;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.data.set([r, g, b, a], i * 4);
    this.life[i] = this.max[i] = life; this.grow[i] = grow;
    (this.points.geometry.attributes.size.array as Float32Array)[i] = size;
  }

  update(dt: number, gravity: number) {
    const size = this.points.geometry.attributes.size.array as Float32Array;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = i * 3;
      if (this.life[i] <= 0) { this.pos[k + 1] = -9999; this.data[i * 4 + 3] = 0; continue; }
      this.vel[k + 1] -= gravity * dt;
      for (let j = 0; j < 3; j++) this.pos[k + j] += this.vel[k + j] * dt;
      size[i] += this.grow[i] * dt;
      this.data[i * 4 + 3] *= 1 - Math.min(1, dt / this.life[i]) * 0.9;
    }
    for (const a of ["position", "tint", "size"]) this.points.geometry.attributes[a].needsUpdate = true;
  }
}

const SKIDS = 700;

export class Effects {
  readonly group = new THREE.Group();
  private smoke = new Particles(320, false);
  private sparks = new Particles(260, true);
  private skid: THREE.Mesh; private skidNext = 0; private last = new Map<string, [number, number, number]>();
  private streaks: THREE.LineSegments; private streakZ: Float32Array;

  constructor(camera: THREE.Camera) {
    const g = new THREE.BufferGeometry(), idx: number[] = [];
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SKIDS * 12), 3).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < SKIDS; i++) { const a = i * 4; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.skid = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: "#050505", transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.skid.frustumCulled = false;
    this.group.add(this.skid, this.smoke.points, this.sparks.points);

    const N = 70, p = new Float32Array(N * 6); this.streakZ = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2, r = 2.6 + Math.random() * 4;
      p.set([Math.cos(a) * r, Math.sin(a) * r * 0.7, 0, Math.cos(a) * r, Math.sin(a) * r * 0.7, 0], i * 6);
      this.streakZ[i] = -Math.random() * 40;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(p, 3).setUsage(THREE.DynamicDrawUsage));
    this.streaks = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: "#dff1ff", transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.streaks.frustumCulled = false;
    camera.add(this.streaks);
  }

  /** Tyre smoke and rubber marks behind a sliding car. */
  drift(id: string, x: number, y: number, z: number, heading: number, vx: number, vz: number) {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    for (const side of [-0.8, 0.8]) {
      const wx = x - fx * 1.4 - fz * side, wz = z - fz * 1.4 + fx * side, key = id + side, prev = this.last.get(key);
      if (Math.random() < 0.6) this.smoke.emit(wx, y + 0.25, wz, vx * 0.12 + Math.random() - 0.5, 0.8 + Math.random(), vz * 0.12 + Math.random() - 0.5, 0.7 + Math.random() * 0.5, 0.9, 3.4, 0.86, 0.87, 0.9, 0.26);
      if (prev && Math.hypot(prev[0] - wx, prev[2] - wz) < 6) {
        const a = this.skid.geometry.attributes.position, ox = -fz * 0.14, oz = fx * 0.14, i = this.skidNext * 4;
        a.setXYZ(i, prev[0] - ox, prev[1], prev[2] - oz); a.setXYZ(i + 1, prev[0] + ox, prev[1], prev[2] + oz);
        a.setXYZ(i + 2, wx - ox, y + 0.025, wz - oz); a.setXYZ(i + 3, wx + ox, y + 0.025, wz + oz);
        a.needsUpdate = true; this.skidNext = (this.skidNext + 1) % SKIDS;
      }
      this.last.set(key, [wx, y + 0.025, wz]);
    }
  }
  endDrift(id: string) { this.last.delete(id + -0.8); this.last.delete(id + 0.8); }

  dust(x: number, y: number, z: number, color: THREE.Color) {
    this.smoke.emit(x + Math.random() - 0.5, y + 0.2, z + Math.random() - 0.5, Math.random() - 0.5, 1 + Math.random(), Math.random() - 0.5, 0.8, 0.8, 3.5, color.r, color.g, color.b, 0.3);
  }

  spark(x: number, y: number, z: number, vx: number, vz: number, n: number) {
    for (let i = 0; i < n; i++) this.sparks.emit(x, y + 0.4, z, vx * 0.5 + (Math.random() - 0.5) * 9, 1 + Math.random() * 5, vz * 0.5 + (Math.random() - 0.5) * 9, 0.25 + Math.random() * 0.4, 0.11, 0, 5, 2.4, 0.7, 1);
  }

  update(dt: number, viewportHeight: number, rush: number) {
    for (const p of [this.smoke, this.sparks]) (p.points.material as THREE.ShaderMaterial).uniforms.scale.value = viewportHeight;
    this.smoke.update(dt, -0.4); this.sparks.update(dt, 16);
    const mat = this.streaks.material as THREE.LineBasicMaterial;
    mat.opacity += (rush * 0.42 - mat.opacity) * Math.min(1, dt * 6);
    this.streaks.visible = mat.opacity > 0.01;
    if (this.streaks.visible) {
      const a = this.streaks.geometry.attributes.position;
      for (let i = 0; i < this.streakZ.length; i++) {
        this.streakZ[i] += dt * 110; if (this.streakZ[i] > -1) this.streakZ[i] = -40;
        a.setZ(i * 2, this.streakZ[i]); a.setZ(i * 2 + 1, this.streakZ[i] - 3.5);
      }
      a.needsUpdate = true;
    }
  }
}
