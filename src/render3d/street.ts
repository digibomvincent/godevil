/** Street life in 3D: lamps that pool light on the pavement at night, and traffic. */
import * as THREE from 'three';
import { BLOCKS, MAP_SIZE, ROAD } from '../sim/cityGen';
import type { World } from '../sim/world';

const PERIOD = (MAP_SIZE - ROAD) / BLOCKS;
const CAR_COLORS = ['#d8473a', '#3a6fd8', '#f0c93a', '#e8e8e8', '#2b2f36', '#3aa86b', '#8a5ad8', '#e88a3a'];

interface Car {
  group: THREE.Group;
  /** Horizontal road (runs along x) or vertical. */
  horizontal: boolean;
  /** Which road (0..BLOCKS) and lane centre across it. */
  lane: number;
  dir: 1 | -1;
  speed: number;
  offset: number;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,220,150,1)');
  g.addColorStop(0.5, 'rgba(255,200,120,0.35)');
  g.addColorStop(1, 'rgba(255,190,110,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Street {
  readonly group = new THREE.Group();
  private lampHeads = new THREE.MeshLambertMaterial({ color: '#fff2c0', emissive: new THREE.Color('#ffd98a'), emissiveIntensity: 0 });
  private glow = new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  private headlights = new THREE.MeshLambertMaterial({ color: '#fffbe8', emissive: new THREE.Color('#fff3c4'), emissiveIntensity: 0 });
  private tail = new THREE.MeshLambertMaterial({ color: '#7a1010', emissive: new THREE.Color('#ff2a1a'), emissiveIntensity: 0 });
  private cars: Car[] = [];
  /** Seconds of driving so far: stands still while the game is paused. */
  private clock = 0;

  build(world: World): void {
    this.group.clear();
    this.cars = [];
    this.buildLamps(world);
    for (let i = 0; i < 30; i++) this.cars.push(this.makeCar(i, world.seed));
  }

  private buildLamps(world: World): void {
    const { width, height, tiles } = world.map;
    const pole = new THREE.MeshLambertMaterial({ color: '#3b3f46' });
    const head = new THREE.SphereGeometry(0.09, 8, 6);
    const pool = new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2);
    for (let y = 0; y < height; y += 4) {
      for (let x = 0; x < width; x += 4) {
        if (tiles[y * width + x] !== 'sidewalk') continue;
        const p = new THREE.Mesh(unitBox, pole);
        p.scale.set(0.05, 0.9, 0.05);
        p.position.set(x + 0.15, 0.45, y + 0.15);
        p.castShadow = true;
        const lamp = new THREE.Mesh(head, this.lampHeads);
        lamp.position.set(x + 0.15, 0.95, y + 0.15);
        const light = new THREE.Mesh(pool, this.glow);
        light.position.set(x + 0.15, 0.02, y + 0.15);
        light.renderOrder = 1;
        this.group.add(p, lamp, light);
      }
    }
  }

  private makeCar(i: number, seed: number): Car {
    const h = (seed * 7919 + i * 104729) >>> 0;
    const horizontal = i % 2 === 0;
    const road = (h >>> 3) % (BLOCKS + 1);
    const dir: 1 | -1 = (h >>> 7) % 2 === 0 ? 1 : -1;
    // Keep to the right: heading +x drives on the +z lane, heading +z on the −x lane.
    const lane = road * PERIOD + (horizontal ? (dir === 1 ? 1.5 : 0.5) : dir === 1 ? 0.5 : 1.5);
    const g = new THREE.Group();
    const body = new THREE.MeshLambertMaterial({ color: CAR_COLORS[h % CAR_COLORS.length] });
    const add = (m: THREE.Material, x: number, y: number, z: number, w: number, hh: number, d: number) => {
      const mesh = new THREE.Mesh(unitBox, m);
      mesh.scale.set(w, hh, d);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      g.add(mesh);
    };
    add(body, 0, 0.16, 0, 0.72, 0.16, 0.36);
    add(body, -0.05, 0.3, 0, 0.4, 0.13, 0.32);
    add(new THREE.MeshLambertMaterial({ color: '#2a3442' }), -0.05, 0.3, 0, 0.42, 0.09, 0.33);
    const tyre = new THREE.MeshLambertMaterial({ color: '#1a1a1a' });
    for (const [x, z] of [[0.22, 0.17], [0.22, -0.17], [-0.22, 0.17], [-0.22, -0.17]]) add(tyre, x, 0.07, z, 0.14, 0.14, 0.05);
    add(this.headlights, 0.36, 0.17, 0.11, 0.02, 0.05, 0.07);
    add(this.headlights, 0.36, 0.17, -0.11, 0.02, 0.05, 0.07);
    add(this.tail, -0.36, 0.18, 0.11, 0.02, 0.04, 0.06);
    add(this.tail, -0.36, 0.18, -0.11, 0.02, 0.04, 0.06);
    // Local +x is forward.
    g.rotation.y = horizontal ? (dir === 1 ? 0 : Math.PI) : dir === 1 ? -Math.PI / 2 : Math.PI / 2;
    this.group.add(g);
    return { group: g, horizontal, lane, dir, speed: 1.4 + ((h >>> 11) % 100) / 100, offset: (h >>> 13) % 500 };
  }

  /** `dt` real seconds since the last frame (0 while paused), `hour` for how busy the roads are. */
  update(dt: number, hour: number, dark: number): void {
    this.clock += dt;
    this.lampHeads.emissiveIntensity = dark * 2;
    this.glow.opacity = dark * 0.55;
    this.headlights.emissiveIntensity = 0.3 + dark * 2.5;
    this.tail.emissiveIntensity = 0.2 + dark * 1.5;
    // Busy at rush hour, nearly empty in the small hours.
    const rush = Math.exp(-((hour - 8.5) ** 2) / 3) + Math.exp(-((hour - 18) ** 2) / 4);
    const busy = hour < 6 || hour > 23 ? 0.2 : 0.45 + 0.55 * Math.min(1, rush);
    const active = Math.round(this.cars.length * busy);
    const span = MAP_SIZE + 4;
    this.cars.forEach((c, i) => {
      if (i >= active) {
        c.group.visible = false;
        return;
      }
      const along = (((c.offset + this.clock * c.speed) % span) + span) % span - 2;
      const pos = c.dir === 1 ? along : MAP_SIZE - along;
      c.group.visible = pos > 0.3 && pos < MAP_SIZE - 0.3;
      if (c.horizontal) c.group.position.set(pos, 0, c.lane);
      else c.group.position.set(c.lane, 0, pos);
    });
  }
}
