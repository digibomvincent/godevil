/**
 * The city in low-poly 3D (Three.js). Reads the World only. Buildings are stacked floors
 * with window facades; opening a building "lowers its walls" on one floor to show the
 * furnished rooms and the people inside, the way life-sim games do.
 *
 * Coordinates: tile (x, y) on the map is world (x, ·, y); one floor is FLOOR_H high.
 */
import * as THREE from 'three';
import { MATERIAL, skyAt } from '../render/cutaway/exterior';
import { Effects, SIDE_COLOR, TextStack, drawAura, drawBurst, drawFloatText, drawWave } from '../render/fx';
import { apparitionAlpha, hazardTag } from '../render/hazards';
import type { ResidentMark } from '../render/mapView';
import { mapPosition } from '../render/positions';
import { ACTION_ICON, MOMENT_ICON, SEASON_GROUND, darkness, hash } from '../render/style';
import roomData from '../data/rooms.json';
import { incidentAt, typhoonNow } from '../sim/systems/incidents';
import { seasonOf, solarHour } from '../sim/time';
import type { Building, Floor, Location, Resident, Room, World } from '../sim/world';
import { type RoomFurniture, type RoomRect, type Spot, furnishRoom } from './interior';
import { FIGURE_H, Figure, type Pose } from './people';
import { ModelFigure, type PeopleKit, loadPeople } from './models';
import { expressionOf } from './expression';
import { ATLAS, facadeTextures, groundTexture } from './textures';
import { ApparitionView } from './apparition';
import { Street } from './street';
import { Weather } from './weather';

export const FLOOR_H = 0.7;
const SLAB = 0.06;
const WALL = 0.06;
const LOW_WALL = 0.16;
const ROOM_NAMES = roomData as Record<string, { name: string }>;

type Ctx = CanvasRenderingContext2D;

export interface View3DOptions {
  alpha: number;
  selectedId: string | null;
  targetIds: string[];
  fx: Effects;
  now: number;
  /** Whether the clock is running (cars and weather stand still while paused). */
  running: boolean;
  /** Game speed (ticks per second), so people animate faster when the game does. */
  speed?: number;
}

/** An orbiting camera with the same pan/zoom/fit interface as the 2D map camera (x, y in tiles). */
export class OrbitCamera {
  x = 25;
  y = 25;
  yaw = Math.PI / 4;
  pitch = 0.9;
  dist = 60;
  viewW = 1;
  viewH = 1;
  /** Ground point under a screen point, supplied by the view. */
  pick: (sx: number, sy: number) => { x: number; y: number } | null = () => null;

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  resize(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  /** Height the camera looks at (the open floor of a tall building). */
  lift = 0;
  /** Where the zoom and height are gliding to, if anywhere. */
  goal: { dist?: number; lift: number } | null = null;

  apply(): void {
    if (this.goal) {
      if (this.goal.dist !== undefined) this.dist += (this.goal.dist - this.dist) * 0.12;
      this.lift += (this.goal.lift - this.lift) * 0.12;
      if (Math.abs(this.goal.lift - this.lift) < 0.01 && (this.goal.dist === undefined || Math.abs(this.goal.dist - this.dist) < 0.05)) this.goal = null;
    }
    const h = Math.cos(this.pitch) * this.dist;
    this.camera.position.set(this.x + Math.sin(this.yaw) * h, this.lift + Math.sin(this.pitch) * this.dist, this.y + Math.cos(this.yaw) * h);
    this.camera.lookAt(this.x, this.lift, this.y);
  }

  /** Glide to look at height `lift`, zoomed to `dist` (keep the zoom if omitted). */
  glide(lift: number, dist?: number): void {
    this.goal = { lift, dist };
  }

  /** World units per screen pixel at the target. */
  private unitsPerPx(): number {
    return (2 * this.dist * Math.tan((this.camera.fov * Math.PI) / 360)) / this.viewH;
  }

  panBy(dxPx: number, dyPx: number): void {
    const k = this.unitsPerPx();
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    // The ground is foreshortened along the view direction.
    const fore = 1 / Math.max(0.35, Math.sin(this.pitch));
    // The ground follows the pointer: dragging down brings farther places into view.
    this.x += -dxPx * k * rx + dyPx * k * fore * fx;
    this.y += -dxPx * k * rz + dyPx * k * fore * fz;
  }

  zoomAt(factor: number, sx: number, sy: number): void {
    this.apply();
    const before = this.pick(sx, sy);
    if (this.goal) this.goal.dist = undefined;
    this.dist = Math.min(110, Math.max(3, this.dist / factor));
    this.apply();
    const after = this.pick(sx, sy);
    if (before && after) {
      this.x += before.x - after.x;
      this.y += before.y - after.y;
    }
  }

  fit(w: number, h: number): void {
    this.x = w / 2;
    this.y = h / 2;
    this.pitch = 0.9;
    this.dist = Math.max(w, h) * 1.25 * Math.max(1, this.viewH / this.viewW);
  }

  clampTo(w: number, h: number): void {
    this.x = Math.min(w, Math.max(0, this.x));
    this.y = Math.min(h, Math.max(0, this.y));
  }

  rotateBy(dYaw: number, dPitch: number): void {
    this.yaw += dYaw;
    this.pitch = Math.min(1.45, Math.max(0.22, this.pitch + dPitch));
  }
}

interface Interior {
  group: THREE.Group;
  /** Outer walls: lowered on the sides facing the camera. */
  walls: { mesh: THREE.Mesh; nx: number; nz: number; full: number }[];
  rooms: { room: Room; rect: RoomRect; furniture: RoomFurniture }[];
}

interface BuildingView {
  b: Building;
  group: THREE.Group;
  mat: THREE.MeshLambertMaterial;
  /** Exterior shell per floor index. */
  shells: THREE.Object3D[];
  roof: THREE.Object3D;
  /** Floors that are open to the sky (roof gardens): their furniture is always shown. */
  open: Set<number>;
  interiors: Map<number, Interior>;
  height: number;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const mats = new Map<string, THREE.MeshLambertMaterial>();
function mat(color: string): THREE.MeshLambertMaterial {
  let m = mats.get(color);
  if (!m) mats.set(color, (m = new THREE.MeshLambertMaterial({ color })));
  return m;
}
function box(parent: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number, m: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(unitBox, m);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

const SHELL: Record<string, string> = {
  apartment: '#c97f50', office: '#5f7fae', shop: '#d3b54d', restaurant: '#b5584f', hospital: '#e4e4e4',
  police: '#3e4c78', school: '#d39a4d', gym: '#43918b', bar: '#5d3569', park: '#6fae5f',
};
const ROOF_COLOR: Record<string, string> = {
  apartment: '#8a5a3c', office: '#4c5a6e', shop: '#9a8a5a', restaurant: '#7a3a34', hospital: '#b9c4cc',
  police: '#2e3858', school: '#a0502f', gym: '#2f6660', bar: '#3a2244', park: '#6fae5f',
};

/** Four walls of a floor as one mesh, with facade UVs: one atlas cell per tile and floor. */
function facadeGeometry(w: number, d: number, row: number, col: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const v0 = 1 - (row + 1) / ATLAS;
  const v1 = 1 - row / ATLAS;
  // [start x, start z, end x, end z, normal x, normal z] going round with the outside on the left.
  const sides: [number, number, number, number, number, number][] = [
    [0, d, w, d, 0, 1],
    [w, d, w, 0, 1, 0],
    [w, 0, 0, 0, 0, -1],
    [0, 0, 0, d, -1, 0],
  ];
  let c = col;
  for (const [ax, az, bx, bz, nx, nz] of sides) {
    const len = Math.hypot(bx - ax, bz - az);
    const n = pos.length / 3;
    pos.push(ax, 0, az, bx, 0, bz, bx, FLOOR_H, bz, ax, FLOOR_H, az);
    const u0 = c / ATLAS;
    const u1 = (c + len) / ATLAS;
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    for (let i = 0; i < 4; i++) nor.push(nx, 0, nz);
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    c += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/**
 * Rooms of a floor side by side along the longer side of the footprint; floors with
 * many rooms (apartments) get two rows, front and back.
 */
function layoutRooms(f: Floor, w: number, d: number): RoomRect[] {
  const weights = f.rooms.map((r) => Math.sqrt(r.capacity));
  const total = weights.reduce((a, c) => a + c, 0);
  const alongX = w >= d;
  const long = alongX ? w : d;
  const short = alongX ? d : w;
  const twoRows = f.rooms.length >= 4 && short >= 5;
  // Which row each room goes in: fill the front row up to half the total weight.
  const row = f.rooms.map(() => 0);
  if (twoRows) {
    let acc = 0;
    f.rooms.forEach((_, i) => {
      row[i] = acc + weights[i] / 2 > total / 2 ? 1 : 0;
      acc += weights[i];
    });
  }
  const rows = twoRows ? 2 : 1;
  const depth = (short - WALL * 2) / rows;
  const out: RoomRect[] = [];
  for (let k = 0; k < rows; k++) {
    const members = f.rooms.map((_, i) => i).filter((i) => row[i] === k);
    const sum = members.reduce((a, i) => a + weights[i], 0);
    let at = WALL;
    for (const i of members) {
      const len = ((long - WALL * 2) * weights[i]) / sum;
      const s0 = WALL + k * depth;
      out[i] = alongX ? { x0: at, x1: at + len, z0: s0, z1: s0 + depth } : { x0: s0, x1: s0 + depth, z0: at, z1: at + len };
      at += len;
    }
  }
  return out;
}

/** Actions done sitting down when there is a seat for it. */
const SITTING = new Set(['work', 'eat', 'relax', 'socialize', 'heal']);
/** Rooms where work means a desk and a keyboard, or a stove. */
const DESKS = new Set(['office', 'staffroom', 'meeting']);
const COOKING = new Set(['kitchen', 'pantry']);

export class CityView3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
  readonly cam = new OrbitCamera(this.camera);
  private sun = new THREE.DirectionalLight(0xffffff, 2);
  private hemi = new THREE.HemisphereLight(0xcfe6ff, 0x5a5040, 1);
  private roomLights: THREE.PointLight[] = [];
  private fireLights: THREE.PointLight[] = [];
  private ground!: THREE.Mesh;
  private groundSeason = '';
  private skyCanvas = document.createElement('canvas');
  private skyTex: THREE.CanvasTexture;
  private skyKey = '';
  private world: World | null = null;
  private buildings = new Map<string, BuildingView>();
  private figures = new Map<string, Figure | ModelFigure>();
  /** Character models, once loaded (box figures stand in until then, or if loading fails). */
  private kit: PeopleKit | null = null;
  private lastPos = new Map<string, { x: number; z: number; rot: number }>();
  private cityGroup = new THREE.Group();
  private figureGroup = new THREE.Group();
  private fireGroup = new THREE.Group();
  private foliage = new THREE.MeshLambertMaterial({ color: '#2f6f30' });
  private street = new Street();
  private weather = new Weather();
  private apparitionViews = new Map<string, ApparitionView>();
  private lastNow = 0;
  /** The building under the pointer. */
  hoverId: string | null = null;
  private rings: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private facades = new Map<string, ReturnType<typeof facadeTextures>>();
  /** Where people stand this frame, for the overlay. */
  private visible: { r: Resident; pos: THREE.Vector3; indoors: boolean }[] = [];

  /** The building whose walls are lowered, and which floor we look at. */
  cutId: string | null = null;
  cutLevel = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.skyCanvas.width = 2;
    this.skyCanvas.height = 256;
    this.skyTex = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTex.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = this.skyTex;
    this.scene.fog = new THREE.Fog(0xbfd8ef, 80, 220);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -40;
    s.right = s.top = 40;
    s.near = 1;
    s.far = 200;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target, this.hemi, this.cityGroup, this.figureGroup, this.fireGroup, this.street.group, this.weather.group);
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffd9a0, 0, 4, 1.5);
      this.roomLights.push(l);
      this.scene.add(l);
    }
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(0xff7a2a, 0, 14, 1.2);
      this.fireLights.push(l);
      this.scene.add(l);
    }
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.13, 0.17, 24).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false }),
      );
      ring.visible = false;
      ring.renderOrder = 2;
      this.rings.push(ring);
      this.scene.add(ring);
    }
    this.cam.pick = (sx, sy) => this.groundAt(sx, sy);
    void loadPeople().then((kit) => (this.kit = kit));
  }

  resize(w: number, h: number, dpr: number): void {
    this.renderer.setPixelRatio(Math.min(2, dpr));
    this.renderer.setSize(w, h, false);
    this.cam.resize(w, h);
  }

  // --- Building the static city ---

  private build(world: World): void {
    this.world = world;
    this.cityGroup.clear();
    this.figureGroup.clear();
    this.buildings.clear();
    this.figures.clear();
    this.lastPos.clear();
    this.cutId = null;
    const { width, height } = world.map;
    this.groundSeason = seasonOf(world.time);
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height).rotateX(-Math.PI / 2).translate(width / 2, 0, height / 2),
      new THREE.MeshLambertMaterial({ map: groundTexture(world.map, seasonOf(world.time)) }),
    );
    this.ground.receiveShadow = true;
    this.cityGroup.add(this.ground);
    // A wider apron of grass so the city does not end in a void.
    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 5, height * 5).rotateX(-Math.PI / 2).translate(width / 2, -0.02, height / 2),
      new THREE.MeshLambertMaterial({ color: '#8fa86a' }),
    );
    apron.receiveShadow = true;
    this.cityGroup.add(apron);
    for (const b of Object.values(world.buildings)) {
      if (b.type === 'park') this.buildPark(b);
      else this.buildBuilding(b);
    }
    this.street.build(world);
    for (const a of this.apparitionViews.values()) this.scene.remove(a.group);
    this.apparitionViews.clear();
    this.buildLotTrees(world);
  }

  /** Trees and bushes dotted over empty lot tiles (instanced: one draw call each). */
  private buildLotTrees(world: World): void {
    const { width, tiles } = world.map;
    const spots: { x: number; z: number; s: number }[] = [];
    tiles.forEach((t, i) => {
      if (t !== 'empty') return;
      const x = i % width;
      const y = Math.floor(i / width);
      const h = hash(world.seed, x, y, 'tree');
      if (h % 100 >= 14) return;
      spots.push({ x: x + 0.3 + ((h >>> 8) % 40) / 100, z: y + 0.3 + ((h >>> 16) % 40) / 100, s: 0.7 + ((h >>> 4) % 50) / 100 });
    });
    const trunks = new THREE.InstancedMesh(unitBox, mat('#7a5232'), spots.length);
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.34, 0), this.foliage, spots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    spots.forEach((p, i) => {
      m.compose(new THREE.Vector3(p.x, 0.2 * p.s, p.z), q, new THREE.Vector3(0.08 * p.s, 0.4 * p.s, 0.08 * p.s));
      trunks.setMatrixAt(i, m);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i);
      m.compose(new THREE.Vector3(p.x, 0.55 * p.s, p.z), q, new THREE.Vector3(p.s, p.s * 1.1, p.s));
      crowns.setMatrixAt(i, m);
      q.identity();
    });
    trunks.castShadow = crowns.castShadow = true;
    this.cityGroup.add(trunks, crowns);
  }

  private facade(type: string): ReturnType<typeof facadeTextures> {
    let f = this.facades.get(type);
    if (!f) this.facades.set(type, (f = facadeTextures(type as Building['type'], type)));
    return f;
  }

  private buildBuilding(b: Building): void {
    const { x, y, w, h: d } = b.footprint;
    const group = new THREE.Group();
    group.position.set(x, 0, y);
    const tex = this.facade(b.type);
    const material = new THREE.MeshLambertMaterial({
      map: tex.map,
      emissiveMap: tex.emissive,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0,
    });
    const view: BuildingView = { b, group, mat: material, shells: [], roof: new THREE.Group(), open: new Set(), interiors: new Map(), height: 0 };
    b.floors.forEach((f, i) => {
      const base = i * FLOOR_H;
      const shell = new THREE.Group();
      shell.position.y = base;
      const openTop = f.rooms.every((r) => r.purpose === 'rooftop');
      if (openTop) {
        // A roof garden: parapet only, its furniture always on show.
        view.open.add(i);
        const parapet = mat(SHELL[b.type]);
        box(shell, w / 2, 0, WALL / 2, w, LOW_WALL, WALL, parapet);
        box(shell, w / 2, 0, d - WALL / 2, w, LOW_WALL, WALL, parapet);
        box(shell, WALL / 2, 0, d / 2, WALL, LOW_WALL, d, parapet);
        box(shell, w - WALL / 2, 0, d / 2, WALL, LOW_WALL, d, parapet);
        const inside = this.interior(view, i);
        inside.group.visible = true;
        group.add(inside.group);
      } else {
        const walls = new THREE.Mesh(facadeGeometry(w, d, hash(b.id, i) % ATLAS, hash(b.id, 'c') % ATLAS), material);
        walls.castShadow = true;
        walls.receiveShadow = true;
        shell.add(walls);
        // Slab lid (seen from above when the floor above is hidden) and a trim band.
        box(shell, w / 2, FLOOR_H - SLAB, d / 2, w - 0.01, SLAB, d - 0.01, mat(ROOF_COLOR[b.type]));
        if (i === 0) this.buildEntrance(b, shell);
      }
      shell.traverse((o) => (o.userData.buildingId = b.id));
      view.shells.push(shell);
      group.add(shell);
    });
    view.height = b.floors.length * FLOOR_H;
    // Roof: parapet and a few machines, unless the top floor is a roof garden.
    const roof = view.roof;
    roof.position.y = view.height;
    if (!view.open.has(b.floors.length - 1)) {
      const rc = mat(ROOF_COLOR[b.type]);
      box(roof, w / 2, 0, d / 2, w, 0.04, d, rc);
      const trim = mat(SHELL[b.type]);
      box(roof, w / 2, 0, 0.04, w, 0.1, 0.08, trim);
      box(roof, w / 2, 0, d - 0.04, w, 0.1, 0.08, trim);
      box(roof, 0.04, 0, d / 2, 0.08, 0.1, d, trim);
      box(roof, w - 0.04, 0, d / 2, 0.08, 0.1, d, trim);
      const n = 1 + (hash(b.id, 'ac') % 3);
      for (let k = 0; k < n; k++) {
        const hx = 0.6 + ((hash(b.id, k, 'x') % 100) / 100) * (w - 1.2);
        const hz = 0.6 + ((hash(b.id, k, 'z') % 100) / 100) * (d - 1.2);
        box(roof, hx, 0.04, hz, 0.45, 0.25, 0.35, mat('#b9bec2'));
      }
      if (b.floors.length >= 4 && hash(b.id, 'tank') % 2 === 0) {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 12), mat('#9fb3c0'));
        tank.position.set(w - 0.8, 0.45, 0.8);
        tank.castShadow = true;
        roof.add(tank);
        box(roof, w - 0.8, 0.04, 0.8, 0.5, 0.18, 0.5, mat('#6c6c6c'));
      }
      if (b.type === 'hospital') {
        const red = mat('#d8323a');
        box(roof, w / 2, 0.04, d / 2, 1.2, 0.03, 0.35, red);
        box(roof, w / 2, 0.04, d / 2, 0.35, 0.03, 1.2, red);
      }
    }
    roof.traverse((o) => (o.userData.buildingId = b.id));
    group.add(roof);
    this.buildings.set(b.id, view);
    this.cityGroup.add(group);
  }

  /** Door, and an awning for shops and eateries, on the side facing the entrance tile. */
  private buildEntrance(b: Building, shell: THREE.Group): void {
    const { x, y, w, h: d } = b.footprint;
    const e = b.entrance;
    const along = (v: number, lo: number, hi: number) => Math.min(hi - 0.5, Math.max(lo + 0.5, v + 0.5));
    let px: number, pz: number, rot: number;
    if (e.y >= y + d) [px, pz, rot] = [along(e.x - x, 0, w), d, 0];
    else if (e.y < y) [px, pz, rot] = [along(e.x - x, 0, w), 0, Math.PI];
    else if (e.x >= x + w) [px, pz, rot] = [w, along(e.y - y, 0, d), Math.PI / 2];
    else [px, pz, rot] = [0, along(e.y - y, 0, d), -Math.PI / 2];
    const door = new THREE.Group();
    door.position.set(px, 0, pz);
    door.rotation.y = rot;
    box(door, 0, 0, 0.01, 0.5, 0.5, 0.04, mat('#3a2a22'));
    box(door, 0, 0, 0.02, 0.4, 0.44, 0.04, mat('#7fa4bf'));
    if (['shop', 'restaurant', 'bar', 'gym'].includes(b.type)) {
      const colors: Record<string, string> = { shop: '#d8614e', restaurant: '#2f8f5a', bar: '#c9a6d6', gym: '#f0b429' };
      const awning = box(door, 0, 0.55, 0.18, 1.4, 0.05, 0.36, mat(colors[b.type]));
      awning.rotation.x = 0.25;
    }
    shell.add(door);
  }

  private buildPark(b: Building): void {
    const { x, y, w, h } = b.footprint;
    const g = new THREE.Group();
    g.position.set(x, 0, y);
    // Paths in a cross.
    box(g, w / 2, 0, h / 2, w * 0.9, 0.015, 0.5, mat('#d8c9a3'));
    box(g, w / 2, 0, h / 2, 0.5, 0.015, h * 0.9, mat('#d8c9a3'));
    // Fountain.
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.75, 0.15, 20), mat('#b9b4aa'));
    basin.position.set(w / 2, 0.075, h / 2);
    g.add(basin);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.02, 20), mat('#6fb3d9'));
    water.position.set(w / 2, 0.15, h / 2);
    g.add(water);
    const trunk = mat('#7a5232');
    const n = Math.round(w * h * 0.18);
    for (let i = 0; i < n; i++) {
      const tx = 0.5 + ((hash(b.id, i, 'tx') % 1000) / 1000) * (w - 1);
      const tz = 0.5 + ((hash(b.id, i, 'tz') % 1000) / 1000) * (h - 1);
      if (Math.abs(tx - w / 2) < 0.55 || Math.abs(tz - h / 2) < 0.55) continue;
      const s = 0.8 + (hash(b.id, i, 's') % 40) / 100;
      box(g, tx, 0, tz, 0.08 * s, 0.35 * s, 0.08 * s, trunk);
      const top = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32 * s, 0), this.foliage);
      top.position.set(tx, 0.5 * s, tz);
      top.rotation.y = i;
      top.castShadow = true;
      g.add(top);
    }
    // Benches along the path.
    for (const [bx, bz, r] of [[w / 2 - 1.2, h / 2 - 0.45, 0], [w / 2 + 1.2, h / 2 + 0.45, Math.PI]] as const) {
      const bench = box(g, bx, 0, bz, 0.6, 0.1, 0.18, mat('#8b5a35'));
      bench.rotation.y = r;
    }
    g.traverse((o) => (o.userData.buildingId = b.id));
    this.cityGroup.add(g);
  }

  /** Furnished rooms for one floor, made on first use. */
  private interior(view: BuildingView, index: number): Interior {
    let inside = view.interiors.get(index);
    if (inside) return inside;
    const b = view.b;
    const f = b.floors[index];
    const { w, h: d } = b.footprint;
    const group = new THREE.Group();
    group.position.y = index * FLOOR_H;
    group.visible = false;
    const open = f.rooms.every((r) => r.purpose === 'rooftop');
    const walls: Interior['walls'] = [];
    if (!open) {
      box(group, w / 2, 0, d / 2, w, SLAB, d, mat('#6d655c'));
      // Outer walls: the full height is restored on the far sides each frame.
      const wallMat = new THREE.MeshLambertMaterial({ color: MATERIAL[b.type].wall });
      const full = FLOOR_H - 0.02;
      const mk = (cx: number, cz: number, ww: number, dd: number, nx: number, nz: number) => {
        const m = box(group, cx, 0, cz, ww, 1, dd, wallMat);
        m.position.y = SLAB;
        walls.push({ mesh: m, nx, nz, full });
      };
      mk(w / 2, WALL / 2, w, WALL, 0, -1);
      mk(w / 2, d - WALL / 2, w, WALL, 0, 1);
      mk(WALL / 2, d / 2, WALL, d, -1, 0);
      mk(w - WALL / 2, d / 2, WALL, d, 1, 0);
    }
    const rects = layoutRooms(f, w, d);
    const rooms = f.rooms.map((room, i) => {
      const rect = rects[i];
      const furniture = furnishRoom(room.purpose, rect, room.capacity);
      furniture.group.position.y = open ? 0.0 : SLAB;
      group.add(furniture.group);
      // Low partitions on each room's inner edges.
      if (!open) {
        const pm = mat('#e8e0d2');
        if (rect.x1 < w - WALL * 2) box(group, rect.x1, SLAB, (rect.z0 + rect.z1) / 2, WALL * 0.7, LOW_WALL, rect.z1 - rect.z0, pm);
        if (rect.z1 < d - WALL * 2) box(group, (rect.x0 + rect.x1) / 2, SLAB, rect.z1, rect.x1 - rect.x0, LOW_WALL, WALL * 0.7, pm);
      }
      return { room, rect, furniture };
    });
    group.traverse((o) => (o.userData.buildingId = b.id));
    inside = { group, walls, rooms };
    view.interiors.set(index, inside);
    view.group.add(group);
    return inside;
  }

  // --- Opening buildings ---

  /** Lower the walls of a building, on the given floor (default: where most people are, else the ground). */
  open(world: World, buildingId: string, level?: number): void {
    if (world !== this.world) this.build(world);
    if (world.buildings[buildingId]?.type === 'park') return this.close();
    this.cutId = buildingId;
    const b = world.buildings[buildingId];
    if (level === undefined) {
      const count = new Map<number, number>();
      for (const r of Object.values(world.residents)) {
        if (r.location.kind === 'building' && r.location.buildingId === b.id) {
          count.set(r.location.floor, (count.get(r.location.floor) ?? 0) + 1);
        }
      }
      level = [...count.entries()].sort((a, c) => c[1] - a[1])[0]?.[0] ?? b.floors[0].level;
    }
    this.cutLevel = level;
    this.cam.glide(this.cutIndex() * FLOOR_H, Math.max(b.footprint.w, b.footprint.h) * 2);
  }

  /** Put the walls back up. */
  close(): void {
    if (this.cutId) this.cam.glide(0);
    this.cutId = null;
  }

  showFloor(level: number): void {
    if (!this.world || !this.cutId) return;
    const b = this.world.buildings[this.cutId];
    if (b.floors.some((f) => f.level === level)) this.cutLevel = level;
    this.cam.glide(this.cutIndex() * FLOOR_H);
  }

  /** Step the viewed floor up (+1) or down (−1). */
  floorBy(delta: number): void {
    if (!this.world || !this.cutId) return;
    const b = this.world.buildings[this.cutId];
    const i = b.floors.findIndex((f) => f.level === this.cutLevel);
    const next = b.floors[Math.min(b.floors.length - 1, Math.max(0, i + delta))];
    this.cutLevel = next.level;
    this.cam.glide(this.cutIndex() * FLOOR_H);
  }

  /** Building under a screen point (topmost hit). */
  buildingAt(sx: number, sy: number): string | null {
    this.raycaster.setFromCamera(this.ndc(sx, sy), this.camera);
    const hits = this.raycaster.intersectObject(this.cityGroup, true);
    for (const h of hits) {
      if (!h.object.visible || !isShown(h.object)) continue;
      const id = h.object.userData.buildingId as string | undefined;
      if (id) return id;
      if (h.object === this.ground) return null;
    }
    return null;
  }

  groundAt(sx: number, sy: number): { x: number; y: number } | null {
    this.raycaster.setFromCamera(this.ndc(sx, sy), this.camera);
    const p = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.cam.lift), p);
    return hit ? { x: p.x, y: p.z } : null;
  }

  /** Screen point to map tiles, like the 2D camera. */
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return this.groundAt(sx, sy) ?? { x: this.cam.x, y: this.cam.y };
  }

  private ndc(sx: number, sy: number): THREE.Vector2 {
    return new THREE.Vector2((sx / this.cam.viewW) * 2 - 1, -(sy / this.cam.viewH) * 2 + 1);
  }

  /** Floor index of a level in the open building. */
  private cutIndex(): number {
    if (!this.world || !this.cutId) return -1;
    return this.world.buildings[this.cutId].floors.findIndex((f) => f.level === this.cutLevel);
  }

  // --- Per frame ---

  render(world: World, ctx: Ctx, opts: View3DOptions): ResidentMark[] {
    if (world !== this.world) this.build(world);
    const minute = world.time + opts.alpha;
    const hour = solarHour(minute);
    const dark = darkness(hour) / 0.62;
    const season = seasonOf(world.time);
    if (season !== this.groundSeason) {
      this.groundSeason = season;
      (this.ground.material as THREE.MeshLambertMaterial).map = groundTexture(world.map, season);
    }
    this.foliage.color.set(SEASON_GROUND[season].tree);
    const storm = typhoonNow(world);
    this.updateSky(hour, storm);
    this.cam.apply();
    this.updateLights(world, hour, dark, storm);
    this.updateBuildings(world, dark);
    const dt = opts.running ? Math.min(0.25, Math.max(0, opts.now - this.lastNow)) : 0;
    this.lastNow = opts.now;
    this.updatePeople(world, opts, dt * Math.min(3, Math.max(1, Math.sqrt(opts.speed ?? 1))));
    this.updateFires(world, opts.now);
    this.street.update(dt, hour, dark);
    // Snow on some winter days (the same days every time for a given city).
    const day = Math.floor(world.time / 1440);
    const snowing = season === 'winter' && hash(world.seed, day, 'snow') % 2 === 0;
    const radius = Math.min(40, Math.max(8, this.cam.dist * 0.7));
    this.weather.update(storm, snowing, this.cam.x, this.cam.lift, this.cam.y, radius, dt);
    this.updateApparitions(world, opts);
    this.renderer.render(this.scene, this.camera);
    return this.drawOverlay(ctx, world, opts, dark, storm);
  }

  private updateSky(hour: number, storm: boolean): void {
    const sky = skyAt(hour);
    const key = `${sky.top}${sky.bottom}${storm}`;
    if (key === this.skyKey) return;
    this.skyKey = key;
    const ctx = this.skyCanvas.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, storm ? '#3a4250' : sky.top);
    g.addColorStop(1, storm ? '#6b7480' : sky.bottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 2, 256);
    this.skyTex.needsUpdate = true;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.set(storm ? '#6b7480' : sky.bottom);
    fog.near = storm ? 20 : 80;
    fog.far = storm ? 120 : 220;
  }

  private updateLights(world: World, hour: number, dark: number, storm: boolean): void {
    const { width, height } = world.map;
    // The sun rises in the east (+x) at 6:00 and sets in the west at 18:00.
    const day = Math.max(0, Math.min(1, (hour - 6) / 12));
    const up = hour >= 6 && hour <= 18;
    const ang = day * Math.PI;
    const elev = up ? Math.max(0.15, Math.sin(ang)) : 0.6;
    const cx = width / 2;
    const cz = height / 2;
    const r = 60;
    if (up) this.sun.position.set(cx + Math.cos(ang) * r, elev * r, cz + 25);
    else this.sun.position.set(cx - 20, 50, cz - 30);
    // Shadows cover what the camera looks at, sharper when zoomed in.
    const half = Math.min(40, Math.max(10, this.cam.dist * 0.9));
    const sc = this.sun.shadow.camera;
    if (sc.right !== half) {
      sc.left = sc.bottom = -half;
      sc.right = sc.top = half;
      sc.updateProjectionMatrix();
    }
    const dir = this.sun.position.clone().sub(new THREE.Vector3(cx, 0, cz)).normalize();
    this.sun.target.position.set(this.cam.x, this.cam.lift, this.cam.y);
    this.sun.position.copy(this.sun.target.position).addScaledVector(dir, 60);
    const warm = up ? Math.max(0, 1 - Math.sin(ang) * 1.6) : 0;
    this.sun.color.set(up ? new THREE.Color('#fff6e6').lerp(new THREE.Color('#ffb070'), warm) : new THREE.Color('#8fa6ff'));
    const sunI = up ? 2.4 * (1 - dark * 0.7) : 0.35;
    this.sun.intensity = storm ? sunI * 0.3 : sunI;
    this.hemi.intensity = (storm ? 0.7 : 1.1) * (1 - dark * 0.6) + 0.15;
    this.hemi.color.set(dark > 0.5 ? '#6f7fb0' : '#cfe6ff');
  }

  private updateBuildings(world: World, dark: number): void {
    const camPos = this.camera.position;
    let lightIdx = 0;
    for (const v of this.buildings.values()) {
      const out = !!incidentAt(world, v.b.id, 'blackout') && v.b.type !== 'hospital';
      v.mat.emissiveIntensity = out ? 0 : dark * 1.1;
      v.mat.color.setScalar(v.b.id === this.hoverId && v.b.id !== this.cutId ? 1.25 : 1);
      const cut = v.b.id === this.cutId ? this.cutIndex() : -1;
      v.shells.forEach((s, i) => (s.visible = cut < 0 || i < cut || (v.open.has(i) && i < cut)));
      v.roof.visible = cut < 0;
      for (const [i, inside] of v.interiors) {
        inside.group.visible = v.open.has(i) ? cut < 0 || i < cut || i === cut : i === cut;
      }
      if (cut < 0) continue;
      const inside = this.interior(v, cut);
      inside.group.visible = true;
      // Walls facing the camera drop to knee height so you can see in.
      const { x, y, w, h } = v.b.footprint;
      const mx = x + w / 2;
      const mz = y + h / 2;
      for (const wall of inside.walls) {
        const facing = (camPos.x - mx) * wall.nx + (camPos.z - mz) * wall.nz > 0;
        const hgt = facing ? LOW_WALL : wall.full;
        wall.mesh.scale.y = hgt;
        wall.mesh.position.y = SLAB + hgt / 2;
      }
      // Ceiling lights in rooms where someone is awake (none in a blackout).
      if (!out && dark > 0.15) {
        for (const room of inside.rooms) {
          if (lightIdx >= this.roomLights.length) break;
          const awake = Object.values(world.residents).some(
            (r) => r.location.kind === 'building' && r.location.roomId === room.room.id && !(r.action?.type === 'sleep' && r.action.startedAt >= 0),
          );
          if (!awake) continue;
          const l = this.roomLights[lightIdx++];
          l.position.set(x + (room.rect.x0 + room.rect.x1) / 2, cut * FLOOR_H + FLOOR_H * 0.8, y + (room.rect.z0 + room.rect.z1) / 2);
          l.intensity = 1.6 * dark;
          l.distance = Math.max(room.rect.x1 - room.rect.x0, room.rect.z1 - room.rect.z0) * 1.2 + 1;
        }
      }
    }
    for (let i = lightIdx; i < this.roomLights.length; i++) this.roomLights[i].intensity = 0;
  }

  /** Where someone inside the open floor (or a roof garden) stands, and how. */
  private placeIndoors(world: World, v: BuildingView, index: number): Map<string, { spot: Spot; pose: Pose }> {
    const inside = this.interior(v, index);
    const out = new Map<string, { spot: Spot; pose: Pose }>();
    for (const room of inside.rooms) {
      const people = Object.values(world.residents)
        .filter((r) => r.location.kind === 'building' && r.location.roomId === room.room.id)
        .sort((a, c) => (a.id < c.id ? -1 : 1));
      const free = { seats: [...room.furniture.seats], beds: [...room.furniture.beds], stands: [...room.furniture.stands] };
      for (const r of people) {
        const a = r.action;
        const started = !!a && a.startedAt >= 0;
        let spot: Spot | undefined;
        let pose: Pose = 'stand';
        const type = started ? a!.type : null;
        if (type === 'sleep' && free.beds.length) {
          spot = free.beds.shift();
          pose = 'lie';
        } else if (type && SITTING.has(type) && free.seats.length && !COOKING.has(room.room.purpose)) {
          spot = free.seats.shift();
          pose = type === 'work' && DESKS.has(room.room.purpose) ? 'type' : type === 'eat' ? 'eat' : 'sit';
        } else if (free.stands.length) {
          spot = free.stands.shift();
          pose = type === 'work' && COOKING.has(room.room.purpose) ? 'cook' : type === 'exercise' ? 'exercise' : type === 'socialize' ? 'talk' : 'stand';
        } else if (type === 'exercise') {
          pose = 'exercise';
        }
        if (!spot) {
          const h = hash(r.id, room.room.id);
          const rr = room.rect;
          spot = {
            x: rr.x0 + 0.15 + ((h % 1000) / 1000) * (rr.x1 - rr.x0 - 0.3),
            z: rr.z0 + 0.15 + (((h >>> 10) % 1000) / 1000) * (rr.z1 - rr.z0 - 0.3),
            y: 0,
            rot: (h % 628) / 100,
          };
        }
        out.set(r.id, { spot, pose });
      }
    }
    return out;
  }

  private updatePeople(world: World, opts: View3DOptions, animDt: number): void {
    const t = opts.now;
    this.visible = [];
    const indoor = new Map<string, { spot: Spot; pose: Pose; v: BuildingView; index: number }>();
    for (const v of this.buildings.values()) {
      const cut = v.b.id === this.cutId ? this.cutIndex() : -1;
      for (let i = 0; i < v.b.floors.length; i++) {
        const shown = i === cut || (v.open.has(i) && (cut < 0 || i <= cut));
        if (!shown) continue;
        const hasPeople = Object.values(world.residents).some(
          (r) => r.location.kind === 'building' && r.location.buildingId === v.b.id && r.location.floor === v.b.floors[i].level,
        );
        if (!hasPeople) continue;
        for (const [id, p] of this.placeIndoors(world, v, i)) indoor.set(id, { ...p, v, index: i });
      }
    }
    const seen = new Set<string>();
    for (const r of Object.values(world.residents)) {
      let fig = this.figures.get(r.id);
      let pos: THREE.Vector3 | null = null;
      let rot = this.lastPos.get(r.id)?.rot ?? 0;
      let pose: Pose = 'stand';
      let isIndoors = false;
      const p2 = mapPosition(world, r, opts.alpha);
      if (p2) {
        pos = new THREE.Vector3(p2.x, 0.015, p2.y);
        const last = this.lastPos.get(r.id);
        const walking = r.location.kind === 'street' && r.action?.steps[0]?.kind === 'walk';
        if (last) {
          const dx = pos.x - last.x;
          const dz = pos.z - last.z;
          if (Math.hypot(dx, dz) > 0.002) rot = Math.atan2(dx, dz);
        }
        pose = walking ? 'walk' : 'stand';
      } else {
        const p = indoor.get(r.id);
        if (p) {
          const { x, y } = p.v.b.footprint;
          const lift = p.v.open.has(p.index) ? 0 : SLAB;
          pos = new THREE.Vector3(x + p.spot.x, p.index * FLOOR_H + lift + p.spot.y, y + p.spot.z);
          rot = p.spot.rot;
          pose = p.pose;
          isIndoors = true;
        }
      }
      if (!pos) {
        if (fig) fig.group.visible = false;
        continue;
      }
      // Big feelings show on people who are standing about.
      const m = r.moment && r.moment.until > world.time ? r.moment.kind : null;
      if (m && (pose === 'stand' || pose === 'talk')) pose = m === 'fight' ? 'punch' : m === 'sad' ? 'sad' : m === 'chat' ? 'talk' : 'cheer';
      if (fig && this.kit && fig instanceof Figure) {
        // The models have arrived: swap out the stand-in.
        this.figureGroup.remove(fig.group);
        fig = undefined;
      }
      if (!fig) {
        fig = this.kit ? new ModelFigure(r, this.kit) : new Figure(r);
        this.figures.set(r.id, fig);
        this.figureGroup.add(fig.group);
      }
      seen.add(r.id);
      fig.group.visible = true;
      fig.group.position.copy(pos);
      fig.group.rotation.y = rot;
      fig.setPose(pose, t);
      if (fig instanceof ModelFigure) {
        fig.setFace(expressionOf(r, world.time), opts.now, pose === 'talk' || m === 'chat');
        fig.update(animDt, true);
      }
      this.lastPos.set(r.id, { x: pos.x, z: pos.z, rot });
      this.visible.push({ r, pos, indoors: isIndoors });
    }
    // People who left the city.
    for (const [id, fig] of this.figures) {
      if (!world.residents[id]) {
        this.figureGroup.remove(fig.group);
        this.figures.delete(id);
        this.lastPos.delete(id);
      } else if (!seen.has(id)) {
        fig.group.visible = false;
        if (fig instanceof ModelFigure) fig.update(0, false);
      }
    }
    // Rings under the followed person and spell targets.
    const ringed = [
      ...(opts.selectedId ? [{ id: opts.selectedId, color: '#ffffff' }] : []),
      ...opts.targetIds.map((id) => ({ id, color: SIDE_COLOR[world.player.side].main })),
    ];
    this.rings.forEach((ring, i) => {
      const want = ringed[i];
      const fig = want && this.figures.get(want.id);
      ring.visible = !!fig && fig.group.visible;
      if (ring.visible) {
        ring.position.set(fig!.group.position.x, fig!.group.position.y + 0.01, fig!.group.position.z);
        (ring.material as THREE.MeshBasicMaterial).color.set(want.color);
        ring.scale.setScalar(1 + Math.sin(opts.now * 4) * 0.08);
      }
    });
  }

  private updateFires(world: World, t: number): void {
    this.fireGroup.clear();
    let li = 0;
    for (const v of this.buildings.values()) {
      if (!incidentAt(world, v.b.id, 'fire')) continue;
      const { x, y, w, h } = v.b.footprint;
      const floors = Math.min(v.b.floors.length, 3);
      const n = Math.round((w + h) * 1.2);
      for (let i = 0; i < n; i++) {
        const side = hash(v.b.id, i, 'side') % 4;
        const along = (hash(v.b.id, i, 'a') % 1000) / 1000;
        const fl = hash(v.b.id, i, 'f') % floors;
        const [fx, fz] = side === 0 ? [x + along * w, y + h + 0.05] : side === 1 ? [x + along * w, y - 0.05] : side === 2 ? [x - 0.05, y + along * h] : [x + w + 0.05, y + along * h];
        const flick = 0.75 + 0.35 * Math.sin(t * 9 + i) + 0.15 * Math.sin(t * 23 + i * 2);
        this.flame(fx, fl * FLOOR_H + 0.1, fz, 0.5 * flick);
      }
      // Flames licking over the roof edge.
      for (let i = 0; i < 4; i++) {
        const flick = 0.8 + 0.3 * Math.sin(t * 8 + i * 3);
        this.flame(x + w * (0.2 + (hash(v.b.id, i, 'roof') % 60) / 100), v.height, y + h * (0.2 + (hash(v.b.id, i, 'rz') % 60) / 100), 0.8 * flick);
      }
      // Smoke rising off the roof.
      for (let i = 0; i < 10; i++) {
        const life = (t * 0.15 + i / 10) % 1;
        const puff = new THREE.Mesh(PUFF, smokeMat(0.55 * (1 - life)));
        puff.scale.setScalar(0.5 + life * 1.6);
        puff.position.set(x + w / 2 + Math.sin(i * 2.1 + t * 0.4) * 0.8 + life * 2, v.height + 0.3 + life * 5, y + h / 2 + Math.cos(i * 1.7) * 0.6);
        this.fireGroup.add(puff);
      }
      if (li < this.fireLights.length) {
        const l = this.fireLights[li++];
        l.position.set(x + w / 2, 1.2, y + h + 0.8);
        l.intensity = 6 + Math.sin(t * 13) * 1.5;
      }
    }
    for (let i = li; i < this.fireLights.length; i++) this.fireLights[i].intensity = 0;
  }

  /** One flickering flame: a red cone with a yellow core, `size` tall. */
  private flame(x: number, y: number, z: number, size: number): void {
    for (const [s, color] of [[1, '#e8421c'], [0.6, '#ffb020']] as const) {
      const cone = new THREE.Mesh(FLAME, flameMat(color));
      cone.scale.set(0.5 * size * s, size * s * 1.4, 0.5 * size * s);
      cone.position.set(x, y + size * s * 0.7, z);
      this.fireGroup.add(cone);
    }
  }

  /** Keep a light (or shadow) column for each apparition that is still showing. */
  private updateApparitions(world: World, opts: View3DOptions): void {
    const live = new Set<string>();
    for (const a of world.apparitions) {
      const alpha = apparitionAlpha(a, world.time, opts.alpha);
      if (alpha <= 0) continue;
      live.add(a.id);
      let v = this.apparitionViews.get(a.id);
      if (!v) {
        v = new ApparitionView(a.side, a.rank);
        this.apparitionViews.set(a.id, v);
        this.scene.add(v.group);
      }
      const shown = this.visible.find((p) => p.r.id === a.residentId);
      const at = shown ? shown.pos.clone().add(new THREE.Vector3(0.6, 0, 0.6)) : this.pointOf(world, a.where);
      v.group.position.copy(at);
      v.update(alpha, opts.now);
    }
    for (const [id, v] of this.apparitionViews) {
      if (live.has(id)) continue;
      this.scene.remove(v.group);
      this.apparitionViews.delete(id);
    }
  }

  /** Track the building under the pointer (it brightens and shows its name). */
  hover(sx: number | null, sy = 0): string | null {
    this.hoverId = sx === null ? null : this.buildingAt(sx, sy);
    return this.hoverId;
  }

  // --- 2D overlay: icons, names, spell effects ---

  private project(p: THREE.Vector3): { x: number; y: number; ok: boolean; scale: number } {
    const v = p.clone().project(this.camera);
    const ok = v.z < 1 && v.z > -1;
    const d = this.camera.position.distanceTo(p);
    // Screen pixels per world unit at that depth.
    const scale = this.cam.viewH / (2 * d * Math.tan((this.camera.fov * Math.PI) / 360));
    return { x: ((v.x + 1) / 2) * this.cam.viewW, y: ((1 - v.y) / 2) * this.cam.viewH, ok, scale };
  }

  /** A screen point for a resident even when their figure is hidden (top of their building). */
  private anchorOf(world: World, id: string | null): { x: number; y: number; ok: boolean; scale: number } {
    const shown = id ? this.visible.find((v) => v.r.id === id) : undefined;
    if (shown) return this.project(shown.pos.clone().setY(shown.pos.y + FIGURE_H));
    const r = id ? world.residents[id] : undefined;
    return this.project(this.pointOf(world, r?.location));
  }

  private pointOf(world: World, loc: Location | undefined): THREE.Vector3 {
    if (!loc) return new THREE.Vector3(this.cam.x, 0, this.cam.y);
    if (loc.kind === 'street') return new THREE.Vector3(loc.x + 0.5, 0, loc.y + 0.5);
    const b = world.buildings[loc.buildingId];
    const v = this.buildings.get(b.id);
    const f = b.footprint;
    return new THREE.Vector3(f.x + f.w / 2, v ? v.height + 0.2 : 0.3, f.y + f.h / 2);
  }

  private drawOverlay(ctx: Ctx, world: World, opts: View3DOptions, dark: number, storm: boolean): ResidentMark[] {
    const { viewW: w, viewH: h } = this.cam;
    ctx.clearRect(0, 0, w, h);
    const marks: ResidentMark[] = [];
    const t = opts.now;
    // Room names on the open floor, and the building's name.
    if (this.cutId) {
      const v = this.buildings.get(this.cutId)!;
      const index = this.cutIndex();
      const inside = this.interior(v, index);
      const { x, y } = v.b.footprint;
      ctx.font = '600 11px system-ui, "PingFang TC", "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const room of inside.rooms) {
        const p = this.project(new THREE.Vector3(x + (room.rect.x0 + room.rect.x1) / 2, index * FLOOR_H + 0.05, y + room.rect.z0 + 0.25));
        if (!p.ok || p.scale < 14) continue;
        const text = ROOM_NAMES[room.room.purpose]?.name ?? room.room.purpose;
        ctx.fillStyle = 'rgba(15,20,30,0.6)';
        const tw = ctx.measureText(text).width + 10;
        ctx.fillRect(p.x - tw / 2, p.y - 8, tw, 16);
        ctx.fillStyle = '#f3efe6';
        ctx.fillText(text, p.x, p.y);
      }
    }
    // The hovered building's name and how many are inside; shop signs when close.
    for (const v of this.buildings.values()) {
      const { x, y, w: bw, h: bh } = v.b.footprint;
      if (v.b.id === this.hoverId && v.b.id !== this.cutId) {
        const p = this.project(new THREE.Vector3(x + bw / 2, v.height + 0.4, y + bh / 2));
        const n = Object.values(world.residents).filter((r) => r.location.kind === 'building' && r.location.buildingId === v.b.id).length;
        if (p.ok) hazardTag(ctx, `${v.b.name}　${n} 人`, p.x, p.y - 18, 'rgba(20,28,44,0.88)', 13);
      } else if (v.b.type !== 'apartment' && v.b.type !== 'office') {
        const e = v.b.entrance;
        const p = this.project(new THREE.Vector3(e.x + 0.5, FLOOR_H + 0.15, e.y + 0.5));
        if (p.ok && p.scale > 32) hazardTag(ctx, v.b.name, p.x, p.y, 'rgba(40,30,20,0.78)', 11);
      }
    }
    // Incident tags over buildings.
    for (const v of this.buildings.values()) {
      const { x, y, w: bw, h: bh } = v.b.footprint;
      const fire = incidentAt(world, v.b.id, 'fire');
      const out = incidentAt(world, v.b.id, 'blackout') && v.b.type !== 'hospital';
      if (!fire && !out) continue;
      const p = this.project(new THREE.Vector3(x + bw / 2, v.height + 0.5, y + bh / 2));
      if (!p.ok) continue;
      if (fire) hazardTag(ctx, '🔥 火災', p.x, p.y, 'rgba(190,40,20,0.92)', 12);
      else hazardTag(ctx, '⚡ 停電', p.x, p.y, 'rgba(60,60,90,0.9)', 12);
    }
    // People: auras, icons, the followed person's name, click marks.
    for (const { r, pos, indoors } of this.visible) {
      const body = this.project(pos.clone().setY(pos.y + FIGURE_H * 0.55));
      if (!body.ok) continue;
      const px = Math.max(4, FIGURE_H * body.scale * 0.5);
      marks.push({ id: r.id, x: body.x, y: body.y, r: px });
      const spell = r.modifiers.find((m) => m.side);
      if (spell?.side) drawAura(ctx, body.x, body.y, px * 2.6, spell.side, t + body.x);
      const head = this.project(pos.clone().setY(pos.y + FIGURE_H + 0.12));
      const icon = r.moment && r.moment.until > world.time ? MOMENT_ICON[r.moment.kind] : indoors && r.action && r.action.startedAt >= 0 && hash(r.id, Math.floor(t / 4)) % 3 === 0 ? ACTION_ICON[r.action.type] : null;
      if (icon && head.scale > 10) {
        ctx.font = `${Math.min(22, Math.max(12, head.scale * 0.28))}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(icon, head.x, head.y);
      }
      if (r.id === opts.selectedId) hazardTag(ctx, r.name, head.x, head.y - 22, 'rgba(20,28,44,0.85)', 12);
    }
    // Spell feedback.
    const stack = new TextStack();
    for (const f of opts.fx.list) {
      if (!Effects.started(f, t)) continue;
      const p = Effects.progress(f, t);
      if (f.kind === 'wave') {
        drawWave(ctx, w, h, f.side, p);
        continue;
      }
      const at = this.anchorOf(world, f.residentId);
      if (!at.ok) continue;
      if (f.kind === 'burst') drawBurst(ctx, at.x, at.y, f.side, p, 1.2);
      else if (f.text) drawFloatText(ctx, at.x, stack.place(at.x, at.y), f.text, f.side, p);
    }
    void dark;
    void storm;
    return marks;
  }
}

const FLAME = new THREE.ConeGeometry(0.5, 1, 7);
const PUFF = new THREE.IcosahedronGeometry(0.5, 1);
const flameMats = new Map<string, THREE.MeshBasicMaterial>();
function flameMat(color: string): THREE.MeshBasicMaterial {
  let m = flameMats.get(color);
  if (!m) flameMats.set(color, (m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })));
  return m;
}
const smokeMats: THREE.MeshLambertMaterial[] = [];
function smokeMat(opacity: number): THREE.MeshLambertMaterial {
  const i = Math.max(0, Math.min(9, Math.round(opacity * 18)));
  if (!smokeMats[i]) smokeMats[i] = new THREE.MeshLambertMaterial({ color: '#3a373b', transparent: true, opacity: i / 18, depthWrite: false });
  return smokeMats[i];
}

function isShown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}
