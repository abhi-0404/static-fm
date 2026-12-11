/**
 * Draws the night recap card to a canvas by hand (no html2canvas) so "Save card" can download a PNG that looks
 * like the on-screen card, at a fixed 1600x900 whatever the window size.
 */
import { FAME_TIERS } from '../game/fame';
import type { RecapData } from '../game/recap';
import { clip, formatStats } from './recapFormat';

export const CARD_W = 1600;
export const CARD_H = 900;

const DISPLAY = "'Arial Black', Impact, 'Segoe UI Black', sans-serif";
const BODY = "'Trebuchet MS', 'Segoe UI', system-ui, sans-serif";
const COL = { bg: '#0b0720', panel: '#150b3d', pink: '#ff2bd6', cyan: '#19f0ff', yellow: '#ffe34d', green: '#7dff6a', text: '#f4f0ff', dim: '#a79fd0' };

function neonText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, glow: string, shadow?: string): void {
  ctx.save();
  if (shadow) {
    ctx.fillStyle = shadow;
    ctx.fillText(text, x + 5, y + 5);
  }
  ctx.shadowColor = glow;
  ctx.shadowBlur = 22;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Word-wrap `text` into lines no wider than `maxW`, at most `maxLines` (the last one is clipped with an ellipsis). */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !cur) {
      cur = next;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1]!;
    while (last.length > 1 && ctx.measureText(`${last}...`).width > maxW) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last.trimEnd()}...`;
    return kept;
  }
  return lines;
}

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, edge: string): void {
  const cut = 18;
  ctx.beginPath();
  ctx.moveTo(x, y + cut);
  ctx.lineTo(x + cut, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fillStyle = 'rgba(22, 12, 66, 0.9)';
  ctx.fill();
  ctx.save();
  ctx.shadowColor = edge;
  ctx.shadowBlur = 14;
  ctx.strokeStyle = edge;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
}

/** Render the recap to a new canvas. */
export function drawRecapCanvas(data: RecapData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Background: night gradient, a sunrise glow along the bottom, scanlines and a few stars.
  const bg = ctx.createLinearGradient(0, 0, 0, CARD_H);
  bg.addColorStop(0, '#05031a');
  bg.addColorStop(0.65, '#1b0c52');
  bg.addColorStop(1, '#7a2a7a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const glow = ctx.createRadialGradient(CARD_W / 2, CARD_H + 80, 20, CARD_W / 2, CARD_H + 80, 700);
  glow.addColorStop(0, 'rgba(255, 150, 90, 0.55)');
  glow.addColorStop(1, 'rgba(255, 150, 90, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 60; i++) {
    const sx = (i * 977) % CARD_W;
    const sy = (i * 389) % 330;
    ctx.fillRect(sx, sy, i % 5 === 0 ? 3 : 2, i % 5 === 0 ? 3 : 2);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 0; y < CARD_H; y += 4) ctx.fillRect(0, y, CARD_W, 1);

  // Frame
  ctx.strokeStyle = COL.cyan;
  ctx.lineWidth = 4;
  ctx.shadowColor = COL.cyan;
  ctx.shadowBlur = 18;
  ctx.strokeRect(20, 20, CARD_W - 40, CARD_H - 40);
  ctx.shadowBlur = 0;

  // Header
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = `700 22px ${BODY}`;
  ctx.fillStyle = COL.cyan;
  ctx.fillText('STATIC FM 88.8   |   PORT HALCYON', 70, 78);
  ctx.font = `italic 900 78px ${DISPLAY}`;
  neonText(ctx, data.title, 66, 162, COL.yellow, 'rgba(255,227,77,0.7)', COL.pink);

  // Alias and fame
  ctx.font = `700 22px ${BODY}`;
  ctx.fillStyle = COL.dim;
  ctx.fillText('THE STATION CALLED YOU', 70, 212);
  ctx.font = `italic 900 40px ${DISPLAY}`;
  neonText(ctx, data.alias, 70, 258, COL.cyan, 'rgba(25,240,255,0.6)');
  ctx.textAlign = 'right';
  ctx.font = `700 22px ${BODY}`;
  ctx.fillStyle = COL.dim;
  ctx.fillText(`FAME TIER ${data.fameTier} OF ${FAME_TIERS.length - 1}`, CARD_W - 70, 212);
  ctx.font = `italic 900 40px ${DISPLAY}`;
  neonText(ctx, data.fameTierName.toUpperCase(), CARD_W - 70, 258, COL.pink, 'rgba(255,43,214,0.7)');
  ctx.textAlign = 'left';
  // Fame pips
  const pipW = 54;
  for (let i = 0; i < FAME_TIERS.length; i++) {
    ctx.fillStyle = i <= data.fameTier ? COL.pink : 'rgba(255,255,255,0.15)';
    ctx.fillRect(CARD_W - 70 - (FAME_TIERS.length - i) * (pipW + 6) + 6, 272, pipW, 8);
  }

  // Stats panel
  const sx = 60;
  const sy = 296;
  const sw = 700;
  const sh = 520;
  panel(ctx, sx, sy, sw, sh, COL.cyan);
  const tiles = formatStats(data);
  const cols = 2;
  const tw = (sw - 60) / cols;
  const th = (sh - 40) / 4;
  tiles.forEach((t, i) => {
    const tx = sx + 30 + (i % cols) * tw;
    const ty = sy + 24 + Math.floor(i / cols) * th;
    ctx.font = `700 19px ${BODY}`;
    ctx.fillStyle = COL.dim;
    ctx.fillText(t.label, tx, ty + 30);
    ctx.font = `italic 900 52px ${DISPLAY}`;
    neonText(ctx, t.value, tx, ty + 88, t.accent === 'bad' ? '#ff6b7a' : t.accent === 'good' ? COL.green : COL.text, 'rgba(25,240,255,0.35)');
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(tx, ty + th - 14, tw - 36, 2);
  });

  // Quotes panel
  const qx = 800;
  const qw = CARD_W - qx - 60;
  panel(ctx, qx, sy, qw, sh, COL.pink);
  ctx.font = `700 20px ${BODY}`;
  ctx.fillStyle = COL.pink;
  ctx.fillText('BEST OF THE BROADCAST', qx + 30, sy + 44);
  // Quotes: at most two lines each, so three quotes and the sign-off always fit (the sign-off block is pinned to the bottom).
  const signH = data.signOff ? 132 : 0;
  const limit = sy + sh - signH - 10;
  let qy = sy + 82;
  if (data.quotes.length === 0) {
    ctx.font = `italic 28px ${BODY}`;
    ctx.fillStyle = COL.dim;
    ctx.fillText('The station kept quiet about you. Suspicious.', qx + 30, qy + 20);
  }
  for (const q of data.quotes) {
    ctx.font = `italic 23px ${BODY}`;
    const lines = wrap(ctx, `"${clip(q.text, 150)}"`, qw - 60, 2);
    if (qy + lines.length * 28 + 28 > limit) break;
    ctx.fillStyle = COL.text;
    lines.forEach((l, i) => ctx.fillText(l, qx + 30, qy + i * 28));
    // The speaker sits tight under its own quote (26 px), with a wider gap (44 px) before the next quote,
    // so each name clearly belongs to the line above it.
    qy += lines.length * 28 - 2;
    ctx.font = `700 18px ${BODY}`;
    ctx.fillStyle = COL.cyan;
    ctx.fillText(`- ${q.speaker.toUpperCase()}`, qx + 30, qy);
    qy += 44;
  }
  // Sign-off
  if (data.signOff) {
    const by = sy + sh - signH + 20;
    ctx.fillStyle = 'rgba(255,227,77,0.35)';
    ctx.fillRect(qx + 30, by - 18, qw - 60, 2);
    ctx.font = `700 18px ${BODY}`;
    ctx.fillStyle = COL.yellow;
    ctx.fillText(`${data.signOff.speaker.toUpperCase()} SIGNS OFF`, qx + 30, by + 8);
    ctx.font = `italic 23px ${BODY}`;
    ctx.fillStyle = COL.text;
    wrap(ctx, `"${clip(data.signOff.text, 150)}"`, qw - 60, 3).forEach((l, i) => ctx.fillText(l, qx + 30, by + 40 + i * 28));
  }

  // Footer
  ctx.font = `700 20px ${BODY}`;
  ctx.fillStyle = COL.dim;
  ctx.textAlign = 'center';
  ctx.fillText('STATIC FM  |  THE RADIO THAT IS TALKING ABOUT YOU', CARD_W / 2, CARD_H - 44);
  ctx.textAlign = 'left';
  return canvas;
}

/** Download the card as a PNG. Resolves false when the browser could not make a file. */
export async function saveRecapPng(data: RecapData, fileName = 'static-fm-night.png'): Promise<boolean> {
  const canvas = drawRecapCanvas(data);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}
