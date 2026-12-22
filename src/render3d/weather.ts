/** Rain (typhoon) and snow (some winter days) as particles around where the camera looks. */
import * as THREE from 'three';

const RAIN = 1600;
const SNOW = 1400;

function flakeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/** Stable pseudo-random 0..1 per particle. */
function rand(i: number, k: number): number {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export class Weather {
  readonly group = new THREE.Group();
  private rain: THREE.LineSegments;
  private snow: THREE.Points;
  private clock = 0;

  constructor() {
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(RAIN * 6), 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#b8cde0', transparent: true, opacity: 0.55 }));
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(SNOW * 3), 3));
    this.snow = new THREE.Points(sg, new THREE.PointsMaterial({ map: flakeTexture(), size: 0.18, transparent: true, depthWrite: false, color: '#ffffff' }));
    this.rain.frustumCulled = this.snow.frustumCulled = false;
    this.group.add(this.rain, this.snow);
  }

  /** Centre (x, y, z) of the view, `radius` around it; `dt` real seconds (0 while paused). */
  update(raining: boolean, snowing: boolean, cx: number, cy: number, cz: number, radius: number, dt: number): void {
    this.clock += dt;
    const t = this.clock;
    const top = cy + radius * 0.9;
    const height = radius * 1.2;
    this.rain.visible = raining;
    this.snow.visible = snowing && !raining;
    if (raining) {
      const a = this.rain.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = a.array as Float32Array;
      // Slanted by the gale.
      const wind = 0.35;
      for (let i = 0; i < RAIN; i++) {
        const x = cx + (rand(i, 1) - 0.5) * radius * 2;
        const z = cz + (rand(i, 2) - 0.5) * radius * 2;
        const fall = (rand(i, 3) * height + t * 22) % height;
        const y = top - fall;
        const o = i * 6;
        arr[o] = x + fall * wind;
        arr[o + 1] = y;
        arr[o + 2] = z;
        arr[o + 3] = x + fall * wind + 0.12;
        arr[o + 4] = y - 0.45;
        arr[o + 5] = z;
      }
      a.needsUpdate = true;
    }
    if (snowing && !raining) {
      const a = this.snow.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = a.array as Float32Array;
      for (let i = 0; i < SNOW; i++) {
        const fall = (rand(i, 3) * height + t * (0.8 + rand(i, 4) * 0.6)) % height;
        arr[i * 3] = cx + (rand(i, 1) - 0.5) * radius * 2 + Math.sin(t * 0.8 + i) * 0.3;
        arr[i * 3 + 1] = top - fall;
        arr[i * 3 + 2] = cz + (rand(i, 2) - 0.5) * radius * 2 + Math.cos(t * 0.6 + i * 1.3) * 0.3;
      }
      a.needsUpdate = true;
      (this.snow.material as THREE.PointsMaterial).size = Math.max(0.12, radius * 0.008);
    }
  }
}
