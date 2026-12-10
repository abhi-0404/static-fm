import * as THREE from 'three';

const CELL_W = 256;
const CELL_H = 64;
const COLS = 8;
const ROWS = 16;

const NEON = ['#ff2bd6', '#19f0ff', '#ffe34d', '#ff7a2b', '#7dff6a', '#b06bff'];

/** Cell UV rectangle in 0..1 texture space (v up). */
export interface SignUv {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

/**
 * One canvas texture holding every neon sign (text rendered once per unique string).
 * All signs in the city share this texture, so they merge into one draw call per chunk.
 */
export class SignAtlas {
  readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cells = new Map<string, SignUv>();

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = CELL_W * COLS;
    canvas.height = CELL_H * ROWS;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.fillStyle = '#05030f';
    this.ctx.fillRect(0, 0, canvas.width, canvas.height);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
  }

  /** UV rect for a sign text, drawing it on first use. Past capacity, cells are reused. */
  cell(text: string): SignUv {
    const hit = this.cells.get(text);
    if (hit) return hit;
    const index = this.cells.size % (COLS * ROWS);
    const col = index % COLS;
    const row = Math.floor(index / COLS);
    this.draw(text, col * CELL_W, row * CELL_H, NEON[this.cells.size % NEON.length]!);
    const uv: SignUv = {
      u0: (col * CELL_W) / (CELL_W * COLS),
      u1: ((col + 1) * CELL_W) / (CELL_W * COLS),
      v1: 1 - (row * CELL_H) / (CELL_H * ROWS),
      v0: 1 - ((row + 1) * CELL_H) / (CELL_H * ROWS),
    };
    this.cells.set(text, uv);
    this.texture.needsUpdate = true;
    return uv;
  }

  private draw(text: string, x: number, y: number, color: string): void {
    const g = this.ctx;
    g.save();
    g.beginPath();
    g.rect(x, y, CELL_W, CELL_H);
    g.clip();
    g.fillStyle = '#0a0620';
    g.fillRect(x, y, CELL_W, CELL_H);
    g.strokeStyle = color;
    g.lineWidth = 4;
    g.shadowColor = color;
    g.shadowBlur = 8;
    g.strokeRect(x + 5, y + 5, CELL_W - 10, CELL_H - 10);
    const label = text.toUpperCase();
    let size = 38;
    g.font = `italic 900 ${size}px "Arial Black", Impact, sans-serif`;
    const maxW = CELL_W - 30;
    const w = g.measureText(label).width;
    if (w > maxW) {
      size = Math.max(14, Math.floor((size * maxW) / w));
      g.font = `italic 900 ${size}px "Arial Black", Impact, sans-serif`;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowBlur = 14;
    g.fillStyle = '#ffffff';
    g.fillText(label, x + CELL_W / 2, y + CELL_H / 2 + 2);
    g.restore();
  }

  dispose(): void {
    this.texture.dispose();
  }
}
