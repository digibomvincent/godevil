/** Low-poly residents: a few boxes and spheres that can stand, walk, sit and lie down. */
import * as THREE from 'three';
import { lookOf, sizeOf } from '../render/cutaway/figure';
import type { Resident } from '../sim/world';
import { INTERIOR_SCALE } from './interior';

/** Base poses plus activities: typing and eating sit, cooking, exercising and talking stand. */
export type Pose = 'stand' | 'walk' | 'sit' | 'lie' | 'type' | 'eat' | 'cook' | 'exercise' | 'talk' | 'cheer' | 'punch' | 'sad';

const SEATED = new Set<Pose>(['sit', 'type', 'eat']);

/** Height of an adult figure in world units (a floor is 0.7). */
export const FIGURE_H = 0.42 * INTERIOR_SCALE;

const mats = new Map<string, THREE.MeshLambertMaterial>();
function mat(color: string): THREE.MeshLambertMaterial {
  let m = mats.get(color);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color });
    mats.set(color, m);
  }
  return m;
}

const GEO = {
  leg: new THREE.BoxGeometry(0.055, 0.17, 0.065).translate(0, -0.085, 0),
  torso: new THREE.BoxGeometry(0.15, 0.17, 0.09),
  arm: new THREE.BoxGeometry(0.045, 0.15, 0.05).translate(0, -0.07, 0),
  head: new THREE.SphereGeometry(0.06, 12, 10),
  hair: new THREE.SphereGeometry(0.064, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
  longHair: new THREE.BoxGeometry(0.11, 0.1, 0.03),
  eye: new THREE.BoxGeometry(0.012, 0.016, 0.01),
  hand: new THREE.SphereGeometry(0.026, 6, 5),
};

/** One resident's figure. Pose it each frame with `setPose`. */
export class Figure {
  readonly group = new THREE.Group();
  /** The part that tilts when lying down. */
  private body = new THREE.Group();
  private legs: THREE.Object3D[] = [];
  private arms: THREE.Object3D[] = [];
  private phase: number;

  constructor(r: Resident) {
    const look = lookOf(r);
    const s = sizeOf(r);
    this.phase = (parseInt(r.id.replace(/\D/g, ''), 10) || 0) * 0.7;
    this.group.add(this.body);
    this.body.scale.setScalar(s * INTERIOR_SCALE);
    for (const dx of [-0.04, 0.04]) {
      const hip = new THREE.Group();
      hip.position.set(dx, 0.17, 0);
      const leg = new THREE.Mesh(GEO.leg, mat(look.pants));
      leg.castShadow = true;
      hip.add(leg);
      this.body.add(hip);
      this.legs.push(hip);
    }
    const torso = new THREE.Mesh(GEO.torso, mat(look.shirt));
    torso.position.y = 0.255;
    torso.castShadow = true;
    this.body.add(torso);
    for (const dx of [-0.1, 0.1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(dx, 0.33, 0);
      const arm = new THREE.Mesh(GEO.arm, mat(look.shirt));
      arm.castShadow = true;
      shoulder.add(arm);
      const hand = new THREE.Mesh(GEO.hand, mat(look.skin));
      hand.position.y = -0.15;
      shoulder.add(hand);
      this.body.add(shoulder);
      this.arms.push(shoulder);
    }
    const head = new THREE.Mesh(GEO.head, mat(look.skin));
    head.position.y = 0.4;
    head.castShadow = true;
    this.body.add(head);
    const hair = new THREE.Mesh(GEO.hair, mat(look.hair));
    hair.position.y = 0.405;
    hair.rotation.x = -0.25;
    this.body.add(hair);
    // Eyes, so you can tell which way someone faces.
    for (const dx of [-0.022, 0.022]) {
      const eye = new THREE.Mesh(GEO.eye, mat('#1d1d24'));
      eye.position.set(dx, 0.405, 0.056);
      this.body.add(eye);
    }
    if (look.longHair) {
      const back = new THREE.Mesh(GEO.longHair, mat(look.hair));
      back.position.set(0, 0.37, -0.05);
      this.body.add(back);
    }
    // Every mesh can be clicked back to the resident.
    this.group.traverse((o) => (o.userData.residentId = r.id));
  }

  /** `t` in seconds animates walking and breathing. */
  setPose(pose: Pose, t: number): void {
    const b = this.body;
    b.rotation.set(0, 0, 0);
    b.position.set(0, 0, 0);
    const swing = pose === 'walk' ? Math.sin(t * 9 + this.phase) * 0.6 : 0;
    this.legs[0].rotation.x = swing;
    this.legs[1].rotation.x = -swing;
    this.arms[0].rotation.x = -swing * 0.8;
    this.arms[1].rotation.x = swing * 0.8;
    this.arms[0].rotation.z = this.arms[1].rotation.z = 0;
    if (pose === 'walk') b.position.y = Math.abs(Math.sin(t * 9 + this.phase)) * 0.012;
    if (pose === 'stand') b.position.y = Math.sin(t * 2 + this.phase) * 0.003;
    const ph = t + this.phase;
    if (SEATED.has(pose)) {
      // Thighs forward, hips on the seat.
      this.legs[0].rotation.x = this.legs[1].rotation.x = -Math.PI / 2;
      this.arms[0].rotation.x = this.arms[1].rotation.x = -0.6;
      b.position.y = -0.165 * b.scale.y;
    }
    if (pose === 'type') {
      // Hands on the keyboard, tapping.
      this.arms[0].rotation.x = -1.15 + Math.sin(ph * 16) * 0.08;
      this.arms[1].rotation.x = -1.15 + Math.sin(ph * 16 + 1.7) * 0.08;
    }
    if (pose === 'eat') {
      // Fork to mouth now and then.
      this.arms[0].rotation.x = -0.9;
      this.arms[1].rotation.x = -0.9 - Math.max(0, Math.sin(ph * 2.2)) * 1.3;
    }
    if (pose === 'cook') {
      // Stirring the pot.
      this.arms[0].rotation.x = -1.0;
      this.arms[1].rotation.x = -1.1 + Math.sin(ph * 6) * 0.15;
      this.arms[1].rotation.z = Math.cos(ph * 6) * 0.15;
    }
    if (pose === 'exercise') {
      // Jumping jacks.
      const k = (Math.sin(ph * 7) + 1) / 2;
      this.arms[0].rotation.z = -k * 2.6;
      this.arms[1].rotation.z = k * 2.6;
      this.legs[0].rotation.z = -k * 0.35;
      this.legs[1].rotation.z = k * 0.35;
      b.position.y = k * 0.05;
    } else {
      this.legs[0].rotation.z = this.legs[1].rotation.z = 0;
    }
    if (pose === 'talk') {
      // Gesturing with one hand.
      this.arms[1].rotation.x = -0.5 - Math.max(0, Math.sin(ph * 3)) * 0.6;
      this.arms[1].rotation.z = 0.2;
    }
    if (pose === 'lie') {
      b.rotation.x = -Math.PI / 2;
      b.position.y = 0.05;
      b.position.z = 0.23 * b.scale.z;
    }
  }
}
