/**
 * Furniture for one room when a building's walls are lowered, built from boxes, plus the
 * spots where people sit, lie or stand. Coordinates are in the building's local space
 * (tiles; y = 0 is the floor surface).
 */
import * as THREE from 'three';

export interface Spot {
  x: number;
  z: number;
  /** Height of the surface they are on (seat, bed, floor). */
  y: number;
  /** Facing, as rotation around y (0 faces +z). */
  rot: number;
}

export interface RoomFurniture {
  group: THREE.Group;
  seats: Spot[];
  beds: Spot[];
  stands: Spot[];
}

export interface RoomRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

const FLOOR_COLOR: Record<string, string> = {
  unit: '#b98a5e', office: '#8d96a3', meeting: '#7f8896', pantry: '#d8d2c4', staffroom: '#8d96a3',
  lobby: '#d9d2c5', stairwell: '#a3a3a3', rooftop: '#9da3a6', salesfloor: '#e6e0d2', storage: '#a59a88',
  dining: '#c9a27a', kitchen: '#d4d8da', emergency: '#dfe7ea', ward: '#dfe7ea', cell: '#8a8a8a',
  classroom: '#c4a273', gymfloor: '#4a4f57', lockers: '#9aa4a8', barroom: '#5a3a2a',
};

const mats = new Map<string, THREE.MeshLambertMaterial>();
function mat(color: string): THREE.MeshLambertMaterial {
  let m = mats.get(color);
  if (!m) mats.set(color, (m = new THREE.MeshLambertMaterial({ color })));
  return m;
}
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);

class Builder {
  group = new THREE.Group();
  seats: Spot[] = [];
  beds: Spot[] = [];
  stands: Spot[] = [];

  /** A box from its centre-bottom. */
  box(x: number, z: number, w: number, h: number, d: number, color: string, y = 0): THREE.Mesh {
    const m = new THREE.Mesh(unitBox, mat(color));
    m.scale.set(w, h, d);
    m.position.set(x, y + h / 2, z);
    m.castShadow = true;
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  cyl(x: number, z: number, r: number, h: number, color: string, y = 0): void {
    const m = new THREE.Mesh(unitCyl, mat(color));
    m.scale.set(r * 2, h, r * 2);
    m.position.set(x, y + h / 2, z);
    m.castShadow = true;
    this.group.add(m);
  }

  chair(x: number, z: number, rot: number, color = '#6b4f3a'): void {
    this.box(x, z, 0.14, 0.09, 0.14, color);
    const back = this.box(x - Math.sin(rot) * 0.06, z - Math.cos(rot) * 0.06, 0.14, 0.14, 0.03, color, 0.09);
    back.rotation.y = rot;
    this.seats.push({ x, z, y: 0.1, rot });
  }

  bed(x: number, z: number, len: number, color: string): void {
    this.box(x, z, 0.32, 0.12, len, '#e9e4dc');
    this.box(x, z - len * 0.12, 0.33, 0.13, len * 0.72, color);
    this.box(x, z + len / 2 - 0.08, 0.24, 0.15, 0.1, '#ffffff');
    // Lying spot: head towards +z (the pillow).
    this.beds.push({ x, z: z - 0.03, y: 0.13, rot: Math.PI });
  }

  plant(x: number, z: number): void {
    this.cyl(x, z, 0.05, 0.08, '#8a5a3c');
    const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 0), mat('#4c9a4a'));
    leaves.position.set(x, 0.17, z);
    leaves.castShadow = true;
    this.group.add(leaves);
  }

  stand(x: number, z: number, rot: number): void {
    this.stands.push({ x, z, y: 0, rot });
  }
}

/** Evenly spaced positions across a span, `n` of them. */
function spread(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a + ((i + 0.5) / n) * (b - a));
}

/**
 * Up to `count` places on a grid with the given pitch, centred in [x0,x1]×[z0,z1]:
 * enough rows and columns for the room's capacity, not wall-to-wall furniture.
 */
function grid(x0: number, x1: number, z0: number, z1: number, px: number, pz: number, count: number): { x: number; z: number }[] {
  const fitC = Math.max(1, Math.floor((x1 - x0) / px));
  const fitR = Math.max(1, Math.floor((z1 - z0) / pz));
  const cols = Math.min(fitC, Math.max(1, Math.ceil(Math.sqrt((count * (x1 - x0)) / (z1 - z0)))));
  const rows = Math.min(fitR, Math.max(1, Math.ceil(count / cols)));
  const cx = (x0 + x1) / 2;
  const out: { x: number; z: number }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (out.length >= count) break;
      out.push({ x: cx + (c - (cols - 1) / 2) * px, z: z0 + pz / 2 + r * pz });
    }
  }
  return out;
}

/**
 * Furniture is drawn chunkier than life (like the people), so a room is furnished at
 * 1/SCALE of its size and then scaled up.
 */
export const INTERIOR_SCALE = 1.35;

export function furnishRoom(purpose: string, room: RoomRect, capacity: number): RoomFurniture {
  const k = INTERIOR_SCALE;
  const scaled = { x0: room.x0 / k, x1: room.x1 / k, z0: room.z0 / k, z1: room.z1 / k };
  const f = furnish(purpose, scaled, capacity);
  f.group.scale.setScalar(k);
  for (const list of [f.seats, f.beds, f.stands]) {
    for (const s of list) {
      s.x *= k;
      s.z *= k;
      s.y *= k;
    }
  }
  return f;
}

function furnish(purpose: string, r: RoomRect, capacity: number): RoomFurniture {
  const f = new Builder();
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  // Floor finish.
  f.box(cx, cz, w - 0.02, 0.02, d - 0.02, FLOOR_COLOR[purpose] ?? '#bdb5a6');

  switch (purpose) {
    case 'unit': {
      // Bedroom at the back, living room in the middle, kitchen and table at the front.
      const back = r.z1 - 0.45;
      f.bed(r.x0 + Math.min(0.35, w * 0.3), back, 0.8, '#6f8fbf');
      if (capacity > 1 && w > 1) f.bed(r.x0 + 0.75, back, 0.8, '#bf6f8f');
      f.box(r.x1 - 0.16, r.z1 - 0.2, 0.26, 0.45, 0.16, '#8b6a4f');
      f.box(cx, cz + 0.05, Math.min(0.9, w * 0.7), 0.012, 0.6, '#c9b48a');
      f.box(cx, cz + 0.2, Math.min(0.55, w * 0.7), 0.09, 0.16, '#a0524a');
      f.box(cx, cz + 0.29, Math.min(0.55, w * 0.7), 0.17, 0.05, '#a0524a');
      for (const x of spread(cx - 0.18, cx + 0.18, 2)) f.seats.push({ x, z: cz + 0.19, y: 0.1, rot: Math.PI });
      f.box(cx, cz - 0.2, 0.25, 0.08, 0.14, '#7a5a40');
      f.box(cx, cz - 0.45, Math.min(0.4, w * 0.6), 0.12, 0.12, '#5b4636');
      f.box(cx, cz - 0.45, Math.min(0.34, w * 0.55), 0.2, 0.03, '#222831', 0.12);
      // Kitchen counter and a small table.
      f.box(cx, r.z0 + 0.12, Math.min(0.8, w - 0.1), 0.2, 0.2, '#e8e8e8');
      f.box(cx - Math.min(0.3, w * 0.3), r.z0 + 0.12, 0.12, 0.02, 0.1, '#9aa3a8', 0.2);
      f.stand(cx, r.z0 + 0.32, Math.PI);
      if (r.z1 - r.z0 > 2.2) {
        f.box(cx, r.z0 + 0.65, 0.3, 0.14, 0.22, '#b08a5a');
        f.chair(cx - 0.24, r.z0 + 0.65, Math.PI / 2);
        f.chair(cx + 0.24, r.z0 + 0.65, -Math.PI / 2);
      }
      f.plant(r.x0 + 0.12, cz - 0.1);
      f.stand(cx + 0.2, cz - 0.05, 0);
      break;
    }
    case 'office':
    case 'staffroom': {
      for (const { x, z } of grid(r.x0 + 0.1, r.x1 - 0.1, r.z0 + 0.3, r.z1 - 0.2, 0.6, 0.7, capacity)) {
        f.box(x, z - 0.12, 0.42, 0.15, 0.22, '#d9d4c8');
        f.box(x, z - 0.17, 0.16, 0.12, 0.02, '#1d2330', 0.15);
        f.chair(x, z + 0.1, Math.PI, '#2f3a4a');
      }
      f.box(r.x1 - 0.15, r.z1 - 0.15, 0.2, 0.4, 0.2, '#9aa4a8');
      f.plant(r.x1 - 0.1, r.z0 + 0.1);
      f.stand(cx, r.z0 + 0.15, 0);
      break;
    }
    case 'meeting': {
      f.box(cx, cz, Math.min(w * 0.5, 0.4), 0.15, d * 0.6, '#5c4636');
      for (const z of spread(cz - d * 0.28, cz + d * 0.28, 4)) {
        f.chair(cx - Math.min(w * 0.25, 0.2) - 0.1, z, Math.PI / 2);
        f.chair(cx + Math.min(w * 0.25, 0.2) + 0.1, z, -Math.PI / 2);
      }
      break;
    }
    case 'pantry':
    case 'kitchen': {
      f.box(cx, r.z0 + 0.15, w - 0.1, 0.2, 0.22, '#e8e8e8');
      f.box(r.x1 - 0.15, r.z1 - 0.15, 0.2, 0.36, 0.2, '#cfd6dc');
      for (const x of spread(r.x0, r.x1, Math.max(1, Math.floor(w / 0.35)))) f.stand(x, r.z0 + 0.42, Math.PI);
      f.stand(cx, cz + 0.3, 0);
      break;
    }
    case 'lobby': {
      f.box(cx, r.z0 + 0.4, Math.min(0.8, w * 0.6), 0.2, 0.18, '#8b6a4f');
      f.stand(cx, r.z0 + 0.62, Math.PI);
      f.box(cx, r.z1 - 0.3, Math.min(0.6, w * 0.5), 0.09, 0.16, '#3f5f7f');
      for (const x of spread(cx - 0.2, cx + 0.2, 3)) f.seats.push({ x, z: r.z1 - 0.32, y: 0.1, rot: Math.PI });
      f.plant(r.x0 + 0.12, r.z1 - 0.12);
      f.plant(r.x1 - 0.12, r.z0 + 0.12);
      for (const z of spread(r.z0 + 0.8, r.z1 - 0.6, 3)) f.stand(cx + 0.2, z, 0);
      break;
    }
    case 'stairwell': {
      const steps = 7;
      for (let i = 0; i < steps; i++) {
        f.box(cx, r.z0 + 0.3 + i * ((d - 0.6) / steps), Math.min(0.45, w * 0.8), 0.04 + i * 0.09, (d - 0.6) / steps, '#c2c2c2');
      }
      f.stand(cx, r.z0 + 0.15, 0);
      f.stand(cx, r.z1 - 0.15, Math.PI);
      break;
    }
    case 'rooftop': {
      f.cyl(r.x0 + 0.35, r.z1 - 0.35, 0.22, 0.4, '#9fb3c0', 0.1);
      f.box(r.x0 + 0.35, r.z1 - 0.35, 0.4, 0.1, 0.4, '#6c6c6c');
      f.box(r.x1 - 0.3, r.z0 + 0.3, 0.3, 0.18, 0.25, '#b9bec2');
      f.plant(cx, r.z0 + 0.2);
      for (const x of spread(r.x0 + 0.5, r.x1 - 0.5, 3)) f.stand(x, cz, (x * 7) % 6);
      break;
    }
    case 'salesfloor': {
      const rows = Math.max(1, Math.min(3, Math.floor((d - 0.9) / 0.6)));
      for (const z of spread(r.z0 + 0.7, r.z1, rows)) {
        f.box(cx, z, w * 0.7, 0.32, 0.14, '#e9e2cf');
        for (const [i, c] of ['#d8614e', '#5b9bd5', '#f0c04a', '#6cbf6a'].entries()) {
          f.box(cx - w * 0.3 + i * w * 0.2, z, w * 0.15, 0.08, 0.12, c, 0.33);
        }
        for (const x of spread(r.x0, r.x1, Math.max(1, Math.floor(w / 0.5)))) f.stand(x, z - 0.25, 0);
      }
      f.box(r.x0 + 0.35, r.z0 + 0.25, 0.5, 0.2, 0.18, '#8b6a4f');
      f.stand(r.x0 + 0.35, r.z0 + 0.06, 0);
      break;
    }
    case 'storage': {
      for (const { x, z } of grid(r.x0 + 0.1, r.x1 - 0.1, r.z0 + 0.1, r.z1 - 0.1, 0.35, 0.4, 10)) {
        f.box(x, z, 0.18, 0.12 + (Math.abs(Math.sin(x * 9 + z)) * 0.12), 0.18, '#c49a62');
      }
      f.stand(cx, cz, 0);
      break;
    }
    case 'dining': {
      for (const { x, z } of grid(r.x0 + 0.1, r.x1 - 0.1, r.z0 + 0.2, r.z1 - 0.1, 0.6, 0.7, Math.ceil(capacity / 2))) {
        f.cyl(x, z, 0.14, 0.15, '#f4efe6');
        f.chair(x, z - 0.2, 0);
        f.chair(x, z + 0.2, Math.PI);
      }
      f.stand(r.x1 - 0.15, r.z0 + 0.15, -Math.PI / 2);
      break;
    }
    case 'emergency':
    case 'ward': {
      const beds = Math.max(1, Math.min(capacity, Math.floor(w / 0.45)));
      for (const x of spread(r.x0, r.x1, beds)) {
        f.bed(x, r.z1 - 0.5, 0.75, '#9fc6d9');
        f.box(x + 0.21, r.z1 - 0.5, 0.02, 0.3, 0.7, '#cfe1ea');
        f.chair(x, r.z1 - 1.1, 0, '#7f8c99');
      }
      for (const x of spread(r.x0, r.x1, 2)) f.stand(x, cz - 0.4, 0);
      break;
    }
    case 'cell': {
      for (const x of spread(r.x0, r.x1, Math.max(3, Math.floor(w / 0.08)))) f.cyl(x, r.z0 + 0.1, 0.008, 0.6, '#3a3a3a');
      f.box(cx, r.z1 - 0.15, w * 0.8, 0.1, 0.18, '#6d6d6d');
      for (const x of spread(r.x0 + 0.1, r.x1 - 0.1, 2)) f.seats.push({ x, z: r.z1 - 0.18, y: 0.11, rot: Math.PI });
      f.stand(cx, cz, Math.PI);
      break;
    }
    case 'classroom': {
      f.box(cx, r.z0 + 0.04, w * 0.7, 0.28, 0.02, '#2f5a45', 0.2);
      f.box(cx, r.z0 + 0.35, 0.4, 0.15, 0.2, '#8b6a4f');
      f.stand(cx, r.z0 + 0.15, Math.PI * 0);
      for (const { x, z } of grid(r.x0 + 0.1, r.x1 - 0.1, r.z0 + 0.7, r.z1 - 0.1, 0.45, 0.5, capacity)) {
        f.box(x, z - 0.1, 0.28, 0.13, 0.16, '#d6b98a');
        f.chair(x, z + 0.08, Math.PI, '#4d7cc0');
      }
      f.box(r.x1 - 0.15, r.z1 - 0.12, 0.25, 0.4, 0.14, '#8b6a4f');
      break;
    }
    case 'gymfloor': {
      for (const x of spread(r.x0, r.x1, Math.max(1, Math.min(Math.ceil(capacity / 2), Math.floor(w / 0.45))))) {
        f.box(x, r.z0 + 0.4, 0.22, 0.06, 0.5, '#2b2b2b');
        f.box(x, r.z0 + 0.2, 0.22, 0.3, 0.04, '#5a6670');
        f.stand(x, r.z0 + 0.45, Math.PI);
        f.box(x, r.z1 - 0.35, 0.12, 0.1, 0.45, '#7a3030');
        f.seats.push({ x, z: r.z1 - 0.35, y: 0.1, rot: Math.PI / 2 });
      }
      f.stand(cx, cz, 0);
      break;
    }
    case 'lockers': {
      for (const x of spread(r.x0, r.x1, Math.max(2, Math.floor(w / 0.16)))) f.box(x, r.z1 - 0.1, 0.14, 0.5, 0.16, '#6d8fa6');
      f.box(cx, cz, w * 0.6, 0.08, 0.14, '#b08a5a');
      for (const x of spread(cx - w * 0.25, cx + w * 0.25, 2)) f.seats.push({ x, z: cz, y: 0.09, rot: Math.PI });
      f.stand(cx, r.z0 + 0.3, 0);
      break;
    }
    case 'barroom': {
      f.box(cx, r.z1 - 0.45, w * 0.8, 0.22, 0.16, '#6b3a22');
      f.box(cx, r.z1 - 0.1, w * 0.8, 0.45, 0.1, '#3a2418');
      for (const x of spread(r.x0 + 0.2, r.x1 - 0.2, Math.max(2, Math.floor(w / 0.12)))) {
        f.box(x, r.z1 - 0.12, 0.04, 0.09, 0.04, ['#7fd08a', '#e0b84a', '#c45a5a', '#7aa7e0'][Math.floor(x * 31) % 4], 0.46);
      }
      for (const x of spread(r.x0, r.x1, Math.max(1, Math.floor(w / 0.35)))) {
        f.cyl(x, r.z1 - 0.72, 0.06, 0.14, '#c49a62');
        f.seats.push({ x, z: r.z1 - 0.72, y: 0.15, rot: 0 });
      }
      f.stand(cx, r.z1 - 0.25, Math.PI);
      for (const x of spread(r.x0, r.x1, Math.max(1, Math.min(4, Math.floor(w / 0.8))))) {
        f.cyl(x, r.z0 + 0.45, 0.13, 0.2, '#4a2e1e');
        f.seats.push({ x: x - 0.2, z: r.z0 + 0.45, y: 0.1, rot: Math.PI / 2 });
        f.seats.push({ x: x + 0.2, z: r.z0 + 0.45, y: 0.1, rot: -Math.PI / 2 });
      }
      break;
    }
    default: {
      f.box(cx, cz, 0.3, 0.15, 0.3, '#8b6a4f');
      f.chair(cx, cz + 0.25, Math.PI);
      f.stand(cx, cz - 0.3, 0);
    }
  }
  if (f.stands.length === 0) f.stand(cx, cz, 0);
  return { group: f.group, seats: f.seats, beds: f.beds, stands: f.stands };
}
