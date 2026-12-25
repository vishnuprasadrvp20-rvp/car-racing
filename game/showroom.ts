import * as THREE from "three";
import { getCar } from "@/racer-server/src/shared/cars";
import { createCarModel, type CarModel } from "./carModel";

export class Showroom {
  private renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  private model: CarModel | null = null;
  private carId = "";
  private spin = 0.7;
  private last = performance.now();
  private observer: ResizeObserver;

  constructor(private host: HTMLElement) {
    const { renderer, scene } = this;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    host.appendChild(renderer.domElement);

    // Softboxes for the paint to reflect.
    const studio = new THREE.Scene();
    studio.background = new THREE.Color("#0d1014");
    const panel = (w: number, h: number, x: number, y: number, z: number, k: number, c = "#ffffff") => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); studio.add(m);
    };
    panel(10, 2.4, 0, 8, 0, 9); panel(1.2, 7, 9, 3, 3, 6); panel(1.2, 7, -9, 3, -3, 6); panel(9, 1.3, 0, 2.5, -10, 5, "#ff9a6a"); panel(9, 1.3, 0, 2.5, 10, 4, "#a8d4ff");
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(studio, 0.02).texture;
    pmrem.dispose();

    const key = new THREE.DirectionalLight("#fff", 2.2);
    key.position.set(3, 7, 4); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 6; key.shadow.bias = -0.0005; key.shadow.normalBias = 0.04;
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
    // A lit turntable that fades into the page.
    const c = document.createElement("canvas"); c.width = c.height = 512;
    const g = c.getContext("2d")!, r = g.createRadialGradient(256, 256, 20, 256, 256, 256);
    r.addColorStop(0, "rgba(98,112,126,1)"); r.addColorStop(0.45, "rgba(58,68,78,.9)"); r.addColorStop(1, "rgba(11,13,16,0)");
    g.fillStyle = r; g.fillRect(0, 0, 512, 512);
    const glow = new THREE.CanvasTexture(c); glow.colorSpace = THREE.SRGBColorSpace;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(5.2, 64).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: glow, transparent: true }));
    floor.receiveShadow = true;
    scene.add(key, floor, new THREE.HemisphereLight("#dfeaf5", "#39424b", 1.2));

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
    renderer.setAnimationLoop(this.frame);
  }

  set(carId: string, color: string) {
    if (carId !== this.carId) {
      if (this.model) { this.scene.remove(this.model.group); this.model.dispose(); }
      this.model = createCarModel(getCar(carId), color);
      // Self-shadowing shows up as ripples this close; the floor shadow is enough.
      this.model.group.traverse((o) => { o.receiveShadow = false; });
      this.scene.add(this.model.group);
      this.carId = carId;
    } else this.model?.setColor(color);
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Keep the whole car in frame on tall, narrow shapes too.
    this.camera.position.set(0, 2.3, Math.max(7.6, 12.6 / this.camera.aspect));
    this.camera.lookAt(0, 0.55, 0);
    this.camera.updateProjectionMatrix();
  }

  private frame = (now: number) => {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now; this.spin += dt * 0.35;
    if (this.model) { this.model.group.rotation.y = this.spin; this.model.animate(dt, 0, 0.35, false, false); }
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.observer.disconnect();
    this.model?.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
