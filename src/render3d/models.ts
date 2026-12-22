/**
 * Residents as animated character models (Quaternius "Ultimate Animated Character Pack", CC0;
 * see public/models/people/LICENSE.txt). All models share one skeleton, so the clips live in
 * one animations.glb. Until the files arrive (or if they fail) the box figures stand in.
 */
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { lookOf, sizeOf } from '../render/cutaway/figure';
import { hash } from '../render/style';
import type { Resident } from '../sim/world';
import { FIGURE_H, type Pose } from './people';
import type { Expression } from './expression';
import { EYES_W, EYES_Y, EYES_Z, FACE_Y, FACE_Z, faceGeometry, faceMaterial } from './faces';

/** Outfits by job; each comes as a male and a female model where the pack has both. */
const OUTFITS: Record<string, string[]> = {
  suit: ['Suit_Male', 'Suit_Female'],
  doctor: ['Doctor_Male_Young', 'Doctor_Female_Young'],
  worker: ['Worker_Male', 'Worker_Female'],
  casual: ['Casual_Male', 'Casual_Female', 'Casual2_Male', 'Casual2_Female', 'Casual3_Male', 'Casual_Bald'],
  young: ['Casual_Male', 'Casual_Female', 'Casual2_Male', 'Casual2_Female', 'Casual3_Male'],
  old: ['OldClassy_Male', 'OldClassy_Female'],
};
const JOB_OUTFIT: Record<string, keyof typeof OUTFITS> = {
  office_worker: 'suit',
  doctor: 'doctor',
  police: 'worker',
  clerk: 'worker',
  chef: 'worker',
  bartender: 'suit',
  coach: 'casual',
  teacher: 'old',
  freelancer: 'casual',
  unemployed: 'casual',
  student: 'young',
  child: 'young',
  retired: 'old',
};
const MODELS = [...new Set(Object.values(OUTFITS).flat())];

/** Model height in its own units (feet at 0). */
const MODEL_H = 3.3;

export function modelFor(r: Resident): string {
  const outfit = r.age >= 65 ? 'old' : (JOB_OUTFIT[r.jobId] ?? 'casual');
  const list = OUTFITS[outfit];
  return list[hash(r.id, 'model') % list.length];
}

export interface PeopleKit {
  models: Map<string, GLTF>;
  clips: Map<string, THREE.AnimationClip>;
}

/** Load every model and the shared clips; resolves null if anything fails. */
export async function loadPeople(base = 'models/people/'): Promise<PeopleKit | null> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  try {
    const [anim, ...models] = await Promise.all([
      loader.loadAsync(`${base}animations.glb`),
      ...MODELS.map((m) => loader.loadAsync(`${base}${m}.glb`)),
    ]);
    return {
      models: new Map(MODELS.map((m, i) => [m, models[i]])),
      clips: new Map(anim.animations.map((c) => [c.name, c])),
    };
  } catch (e) {
    console.warn('Resident models could not be loaded; using simple figures.', e);
    return null;
  }
}

/** Which clip a pose plays, and how. */
const CLIP: Record<Pose, { clip: string; once?: boolean; speed?: number }> = {
  stand: { clip: 'Idle' },
  talk: { clip: 'Idle', speed: 1.3 },
  walk: { clip: 'Walk' },
  sit: { clip: 'SitDown', once: true },
  type: { clip: 'SitDown', once: true },
  eat: { clip: 'SitDown', once: true },
  lie: { clip: 'Idle', speed: 0.4 },
  cook: { clip: 'PickUp', speed: 0.7 },
  exercise: { clip: 'Jump', speed: 0.9 },
  cheer: { clip: 'Victory' },
  punch: { clip: 'Punch' },
  sad: { clip: 'Defeat', once: true },
};

/**
 * The pack's own colours are lost in this conversion (skin is near black), so every resident
 * is recoloured by material name: their skin and hair, their job's colour on casual and work
 * shirts (as on the 2D map), and fixed colours for suits, coats and the rest.
 */
function paint(r: Resident, name: string, model: string): string | null {
  const look = lookOf(r);
  switch (name) {
    case 'Skin': return look.skin;
    case 'Face': return '#2b2320'; // the eyes
    case 'Hair': return look.hair;
    case 'Shirt': return model.startsWith('Suit') ? '#f2f2ee' : model.startsWith('OldClassy') ? '#e9e4d6' : look.shirt;
    case 'Pants': return look.pants;
    case 'Black': return model.startsWith('Suit') ? '#2b3242' : '#3d6f63';
    case 'Main': return '#f4f6f7';
    case 'Brown': return '#35506a';
    case 'Vest': return model.startsWith('Worker') && r.jobId === 'police' ? '#2c3e91' : '#7a5a3e';
    case 'Hat': return r.jobId === 'police' ? '#1f2c6b' : model.startsWith('OldClassy') ? '#3b3a35' : '#c9b25a';
    case 'Belt': return '#3b2a20';
    case 'Detail': case 'Details': return '#6b4a33';
    default: return null;
  }
}

/** How far the hips sink below the seat surface once the sit-down clip has finished. */
const SIT_DROP = 0.02;

export class ModelFigure {
  readonly group = new THREE.Group();
  /** Tilted when lying down. */
  private body = new THREE.Group();
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private pose: Pose | null = null;
  private size: number;
  /** The face sticker on the head (null if the model has no head bone). */
  private face: THREE.Mesh | null = null;
  private faceKey = '';
  private blinkPhase: number;
  /** Whether the figure was drawn last frame (a seated person seen for the first time is already seated). */
  private shown = false;

  constructor(r: Resident, kit: PeopleKit) {
    const gltf = kit.models.get(modelFor(r))!;
    const model = cloneSkinned(gltf.scene);
    this.size = sizeOf(r);
    this.blinkPhase = (hash(r.id, 'blink') % 1000) / 1000;
    this.face = attachFace(model);
    model.scale.setScalar((FIGURE_H / MODEL_H) * this.size);
    const name = modelFor(r);
    const recoloured = new Map<THREE.Material, THREE.Material>();
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        const swap = (m: THREE.Material) => {
          let c = recoloured.get(m);
          if (!c) {
            const colour = paint(r, m.name, name);
            c = new THREE.MeshLambertMaterial({ color: colour ?? (m as THREE.MeshStandardMaterial).color, name: m.name });
            recoloured.set(m, c);
          }
          return c;
        };
        if (mesh === this.face) return;
        // The drawn face replaces the model's own eyes.
        if (!Array.isArray(mesh.material) && mesh.material.name === 'Face' && this.face) mesh.visible = false;
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
        o.castShadow = true;
        // Skinned bounds don't follow the animation; never cull a person by them.
        o.frustumCulled = false;
      }
    });
    this.body.add(model);
    this.group.add(this.body);
    this.mixer = new THREE.AnimationMixer(model);
    for (const [name, clip] of kit.clips) this.actions.set(name, this.mixer.clipAction(clip));
    // Not everyone moves in step.
    this.mixer.setTime((hash(r.id, 'phase') % 1000) / 100);
  }

  setPose(pose: Pose, _t: number): void {
    const want = CLIP[pose];
    const next = this.actions.get(want.clip) ?? this.actions.get('Idle')!;
    if (this.pose !== pose || !this.current) {
      const sameClip = next === this.current;
      next.setLoop(want.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = !!want.once;
      next.timeScale = want.speed ?? 1;
      if (!sameClip) {
        next.reset();
        // Someone already seated when they come into view doesn't sit down again.
        if (want.once && !this.shown) next.time = next.getClip().duration;
        next.play();
        if (this.current && this.shown) this.current.crossFadeTo(next, 0.25, false);
        else this.current?.stop();
        this.current = next;
      }
      this.pose = pose;
    }
    const b = this.body;
    b.rotation.set(0, 0, 0);
    b.position.set(0, 0, 0);
    if (pose === 'sit' || pose === 'type' || pose === 'eat') b.position.y = -SIT_DROP * this.size;
    if (pose === 'lie') {
      b.rotation.x = -Math.PI / 2;
      b.position.y = 0.06 * this.size;
      b.position.z = FIGURE_H * 0.5 * this.size;
    }
  }

  /** Show an expression; `now` (seconds) drives blinking and a talking mouth. */
  setFace(expr: Expression, now: number, talking: boolean): void {
    if (!this.face) return;
    const blink = (now / 3.7 + this.blinkPhase) % 1 < 0.04;
    const open = talking && Math.floor(now * 6 + this.blinkPhase * 7) % 2 === 0;
    const key = `${expr}|${blink}|${open}`;
    if (key === this.faceKey) return;
    this.faceKey = key;
    this.face.material = faceMaterial({ expr, blink, open });
  }

  /** Advance the animation by `dt` seconds. */
  update(dt: number, visible: boolean): void {
    if (visible) this.mixer.update(dt);
    this.shown = visible;
  }
}

/**
 * Stick a face plane on the head bone, over the model's own eyes (which it replaces). The
 * compressed meshes are stored in a normalised space, so the eyes' box is the anchor: the
 * sticker goes where the head's flat front is relative to them, mapped through the skin's bind
 * matrices (a skinned vertex lands at boneWorld · boneInverse · bindMatrix · v).
 */
function attachFace(model: THREE.Object3D): THREE.Mesh | null {
  let eyes: THREE.SkinnedMesh | null = null;
  model.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh && !Array.isArray(m.material) && m.material.name === 'Face') eyes = m;
  });
  if (!eyes) return null;
  const mesh = eyes as THREE.SkinnedMesh;
  const i = mesh.skeleton.bones.findIndex((b) => b.name === 'Head');
  if (i < 0) return null;
  const bone = mesh.skeleton.bones[i];
  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox!;
  // Model units per stored unit, from the eyes' width.
  const s = EYES_W / (box.max.x - box.min.x);
  const m = new THREE.Matrix4()
    .copy(mesh.skeleton.boneInverses[i])
    .multiply(mesh.bindMatrix)
    .multiply(
      new THREE.Matrix4().makeTranslation(
        (box.min.x + box.max.x) / 2,
        (box.min.y + box.max.y) / 2 + (FACE_Y - EYES_Y) / s,
        box.max.z + (FACE_Z - EYES_Z) / s,
      ),
    )
    .multiply(new THREE.Matrix4().makeScale(1 / s, 1 / s, 1 / s));
  const face = new THREE.Mesh(faceGeometry);
  m.decompose(face.position, face.quaternion, face.scale);
  face.frustumCulled = false;
  face.renderOrder = 1;
  bone.add(face);
  return face;
}
