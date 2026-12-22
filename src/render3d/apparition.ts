/** The player shown in 3D: a column of light (god) or shadow (demon) with their avatar inside. */
import * as THREE from 'three';
import { drawAvatar } from '../render/avatar';
import type { Side } from '../sim/world';

const avatarMats = new Map<string, THREE.SpriteMaterial>();

function avatarMaterial(side: Side, rank: number): THREE.SpriteMaterial {
  const key = `${side}${rank}`;
  let m = avatarMats.get(key);
  if (!m) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    drawAvatar(c.getContext('2d')!, side, rank, 128, 132, 200, 0.4);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    avatarMats.set(key, m);
  }
  return m;
}

const COLUMN = new THREE.CylinderGeometry(0.35, 0.9, 7, 24, 1, true).translate(0, 3.5, 0);

export class ApparitionView {
  readonly group = new THREE.Group();
  private column: THREE.Mesh;
  private avatar: THREE.Sprite;
  private ring: THREE.Mesh;

  constructor(side: Side, rank: number) {
    const god = side === 'god';
    this.column = new THREE.Mesh(
      COLUMN,
      new THREE.MeshBasicMaterial({
        color: god ? '#ffe9a0' : '#5a0a3c',
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: god ? THREE.AdditiveBlending : THREE.NormalBlending,
      }),
    );
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 1.0, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: god ? '#ffd75e' : '#b04dff', transparent: true, opacity: 0.6, depthWrite: false }),
    );
    this.ring.position.y = 0.03;
    this.avatar = new THREE.Sprite(avatarMaterial(side, rank).clone());
    this.avatar.scale.set(1.8, 1.8, 1);
    this.group.add(this.column, this.ring, this.avatar);
  }

  update(alpha: number, t: number): void {
    (this.column.material as THREE.MeshBasicMaterial).opacity = 0.35 * alpha;
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.6 * alpha;
    this.ring.scale.setScalar(1 + Math.sin(t * 3) * 0.1);
    this.avatar.material.opacity = alpha;
    this.avatar.position.y = 1.3 + Math.sin(t * 1.6) * 0.12;
    this.column.rotation.y = t * 0.3;
  }
}
