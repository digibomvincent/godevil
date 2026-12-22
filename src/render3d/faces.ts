/**
 * Faces drawn on a canvas and stuck on the front of each model's (flat, square) head:
 * eyes, brows, mouth, blush and tears per expression, plus blinking and a talking mouth.
 */
import * as THREE from 'three';
import type { Expression } from './expression';

/** The face sticker in model units: the head's flat front spans y 2.2–2.8 at z 0.49. */
export const FACE_W = 0.84;
export const FACE_H = 0.7;
export const FACE_Y = 2.5;
export const FACE_Z = 0.505;
/** The model's own eyes, which anchor the sticker: width, centre height, front. */
export const EYES_W = 0.74;
export const EYES_Y = 2.615;
export const EYES_Z = 0.5;

const W = 128;
const H = Math.round((W * FACE_H) / FACE_W);
const S = 2; // canvas pixels per unit, for crisp lines
const INK = '#2b2320';
const LIP = '#8a3c34';
const EYE_Y = 38;
const EYE_DX = 29;
const MOUTH_Y = 80;

export interface FaceState {
  expr: Expression;
  blink: boolean;
  /** Mouth open (talking). */
  open: boolean;
}

function eyes(g: CanvasRenderingContext2D, e: Expression, blink: boolean): void {
  for (const side of [-1, 1]) {
    const x = W / 2 + side * EYE_DX;
    g.strokeStyle = INK;
    g.fillStyle = INK;
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    if (e === 'sleep' || (blink && e !== 'joy' && e !== 'love')) {
      // Closed: a gentle downward curve.
      g.moveTo(x - 9, EYE_Y);
      g.quadraticCurveTo(x, EYE_Y + 6, x + 9, EYE_Y);
      g.stroke();
    } else if (e === 'joy' || e === 'love') {
      // Smiling eyes: ^ ^
      g.moveTo(x - 9, EYE_Y + 4);
      g.quadraticCurveTo(x, EYE_Y - 9, x + 9, EYE_Y + 4);
      g.stroke();
    } else if (e === 'tired' || e === 'sick') {
      // Heavy lids: the lower half of an eye under a flat line.
      g.ellipse(x, EYE_Y + 2, 7, 6, 0, 0, Math.PI);
      g.fill();
      g.beginPath();
      g.moveTo(x - 9, EYE_Y + 1);
      g.lineTo(x + 9, EYE_Y + 1);
      g.stroke();
    } else {
      const big = e === 'worried' ? 1.15 : 1;
      g.ellipse(x, EYE_Y, 6.5 * big, 9 * big, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(x + 2, EYE_Y - 3.5, 2.4, 0, Math.PI * 2);
      g.fill();
    }
  }
}

function brows(g: CanvasRenderingContext2D, e: Expression): void {
  // Inner end lower when angry, higher when sad or worried.
  const tilt = e === 'angry' ? 7 : e === 'sad' || e === 'worried' || e === 'sick' ? -6 : 0;
  if (tilt === 0 && e !== 'happy' && e !== 'neutral') return;
  g.strokeStyle = INK;
  g.lineWidth = 3.5;
  g.lineCap = 'round';
  for (const side of [-1, 1]) {
    const x = W / 2 + side * EYE_DX;
    const y = EYE_Y - 17;
    g.beginPath();
    g.moveTo(x - side * 10, y + tilt * 0.5); // inner end
    g.lineTo(x + side * 9, y - tilt * 0.5); // outer end
    g.stroke();
  }
}

function mouth(g: CanvasRenderingContext2D, e: Expression, open: boolean): void {
  const x = W / 2;
  const y = MOUTH_Y;
  g.strokeStyle = LIP;
  g.fillStyle = LIP;
  g.lineWidth = 3.5;
  g.lineCap = 'round';
  g.beginPath();
  if (open && e !== 'sleep') {
    g.ellipse(x, y + 1, 7, e === 'angry' || e === 'joy' ? 7 : 5, 0, 0, Math.PI * 2);
    g.fill();
    return;
  }
  switch (e) {
    case 'joy':
    case 'love':
      // Open grin.
      g.moveTo(x - 12, y - 3);
      g.quadraticCurveTo(x, y - 3, x + 12, y - 3);
      g.quadraticCurveTo(x, y + 16, x - 12, y - 3);
      g.fill();
      break;
    case 'happy':
      g.moveTo(x - 11, y - 3);
      g.quadraticCurveTo(x, y + 9, x + 11, y - 3);
      g.stroke();
      break;
    case 'sad':
    case 'tired':
      g.moveTo(x - 10, y + 4);
      g.quadraticCurveTo(x, y - 6, x + 10, y + 4);
      g.stroke();
      break;
    case 'angry':
      g.moveTo(x - 11, y + 3);
      g.lineTo(x - 4, y - 1);
      g.lineTo(x + 4, y - 1);
      g.lineTo(x + 11, y + 3);
      g.stroke();
      break;
    case 'worried':
      g.ellipse(x, y, 4.5, 5.5, 0, 0, Math.PI * 2);
      g.stroke();
      break;
    case 'sick':
      // Wavy.
      g.moveTo(x - 11, y);
      g.quadraticCurveTo(x - 5.5, y - 5, x, y);
      g.quadraticCurveTo(x + 5.5, y + 5, x + 11, y);
      g.stroke();
      break;
    case 'sleep':
      g.ellipse(x, y, 3.5, 3, 0, 0, Math.PI * 2);
      g.stroke();
      break;
    default:
      g.moveTo(x - 7, y);
      g.quadraticCurveTo(x, y + 3, x + 7, y);
      g.stroke();
  }
}

function extras(g: CanvasRenderingContext2D, e: Expression): void {
  if (e === 'love' || e === 'joy' || e === 'happy') {
    g.fillStyle = e === 'love' ? 'rgba(255,95,120,0.6)' : 'rgba(255,120,120,0.35)';
    for (const side of [-1, 1]) {
      g.beginPath();
      g.ellipse(W / 2 + side * (EYE_DX + 8), EYE_Y + 21, 9, 5, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (e === 'sad') {
    g.fillStyle = 'rgba(90,170,255,0.9)';
    g.beginPath();
    const x = W / 2 + EYE_DX + 4;
    const y = EYE_Y + 14;
    g.moveTo(x, y - 6);
    g.quadraticCurveTo(x + 5, y + 2, x, y + 5);
    g.quadraticCurveTo(x - 5, y + 2, x, y - 6);
    g.fill();
  }
  if (e === 'worried') {
    g.fillStyle = 'rgba(120,190,255,0.85)';
    g.beginPath();
    g.ellipse(W / 2 + EYE_DX + 20, EYE_Y - 14, 3.5, 6, -0.3, 0, Math.PI * 2);
    g.fill();
  }
  if (e === 'sick') {
    g.fillStyle = 'rgba(120,170,90,0.3)';
    g.fillRect(14, 4, W - 28, 30);
  }
}

const cache = new Map<string, THREE.Material>();

/** One shared material per distinct face. */
export function faceMaterial(f: FaceState): THREE.Material {
  const key = `${f.expr}|${f.blink ? 1 : 0}|${f.open ? 1 : 0}`;
  let m = cache.get(key);
  if (m) return m;
  const canvas = document.createElement('canvas');
  canvas.width = W * S;
  canvas.height = H * S;
  const g = canvas.getContext('2d')!;
  g.scale(S, S);
  extras(g, f.expr);
  brows(g, f.expr);
  eyes(g, f.expr, f.blink);
  mouth(g, f.expr, f.open);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  m = new THREE.MeshLambertMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.05,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  cache.set(key, m);
  return m;
}

export const faceGeometry = new THREE.PlaneGeometry(FACE_W, FACE_H);
