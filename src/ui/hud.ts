import type { FameSnapshot } from '../game/fame';
import { EXTRA_GOAL_GRACE } from '../sim/gigs';
import { resprayCost, resprayStatus } from '../sim/respray';
import type { ActiveGig, SimState, Vec2 } from '../sim/types';
import { speedOf } from '../render/kinematics';
import type { NpcInfoView, ScreenProjector } from './contracts';
import { h, money, setClass, setText } from './dom';
import { GIG_TYPE_LABEL } from './icons';

/** Per-frame inputs the HUD needs besides SimState. */
export interface HudContext {
  projector: ScreenProjector;
  /** World position of the current gig step, or null. */
  target: Vec2 | null;
  /** Talkable NPC within range, or null. */
  npc: NpcInfoView | null;
  /** The player's fame on STATIC FM (tier name and progress bar under the stars). Omitted in fake mode. */
  fame?: FameSnapshot;
}

const EDGE_MARGIN = 56;
const ENTER_RANGE = 4.5;
const GAUGE_SEGMENTS = 24;
const GAUGE_MAX_KMH = 220;

/**
 * Heads-up display: speedometer, cash with animated delta, heat stars, street and district, the gig objective with
 * distance and timer, an on-screen direction arrow to the target, and contextual key prompts.
 */
export class Hud {
  readonly element: HTMLElement;

  private readonly cash = h('div', { class: 'hud-cash-value', text: '$0' });
  private readonly cashWrap: HTMLElement;
  private readonly stars: HTMLElement[] = [];
  private readonly starsWrap: HTMLElement;
  private readonly street = h('div', { class: 'hud-street-name', text: '' });
  private readonly district = h('div', { class: 'hud-district-name', text: '' });
  private readonly speed = h('div', { class: 'hud-speed-value', text: '0' });
  private readonly gauge: HTMLElement[] = [];
  private readonly speedBox: HTMLElement;
  private readonly gig: HTMLElement;
  private readonly gigType = h('div', { class: 'gig-type' });
  private readonly gigTitle = h('div', { class: 'gig-title' });
  private readonly gigStep = h('div', { class: 'gig-step' });
  private readonly gigDist = h('div', { class: 'gig-dist' });
  private readonly gigTimer = h('div', { class: 'gig-timer' });
  private readonly gigBar = h('div', { class: 'gig-bar-fill' });
  private readonly marker: HTMLElement;
  private readonly markerArrow: HTMLElement;
  private readonly markerLabel = h('div', { class: 'marker-label' });
  private readonly prompt = h('div', { class: 'hud-prompt' });
  private readonly fameName = h('div', { class: 'hud-fame-name', 'data-testid': 'fame-name', text: 'Who?' });
  private readonly fameTier = h('div', { class: 'hud-fame-tier', text: 'FAME 0' });
  private readonly fameFill = h('i', { 'data-testid': 'fame-fill' });
  private readonly fameWrap: HTMLElement;

  private shownCash = 0;
  private lastCash: number | null = null;
  private width = window.innerWidth;
  private height = window.innerHeight;

  constructor() {
    for (let i = 0; i < 5; i++) this.stars.push(h('span', { class: 'star', text: '★' }));
    this.starsWrap = h('div', { class: 'hud-stars' }, ...this.stars);
    this.cashWrap = h('div', { class: 'hud-cash' }, h('div', { class: 'hud-label', text: 'CASH' }), this.cash);
    this.fameWrap = h(
      'div',
      { class: 'hud-fame hidden', 'data-testid': 'hud-fame' },
      h('div', { class: 'hud-fame-row' }, this.fameTier, this.fameName),
      h('div', { class: 'hud-fame-bar' }, this.fameFill),
    );

    for (let i = 0; i < GAUGE_SEGMENTS; i++) this.gauge.push(h('i'));
    this.speedBox = h(
      'div',
      { class: 'hud-speed' },
      this.speed,
      h('div', { class: 'hud-speed-unit', text: 'KM/H' }),
      h('div', { class: 'hud-gauge' }, ...this.gauge),
    );

    this.gig = h(
      'div',
      { class: 'hud-gig hidden' },
      this.gigType,
      this.gigTitle,
      this.gigStep,
      h('div', { class: 'gig-row' }, this.gigDist, this.gigTimer),
      h('div', { class: 'gig-bar' }, this.gigBar),
    );

    this.markerArrow = h('div', { class: 'marker-arrow' });
    this.markerArrow.innerHTML =
      '<svg viewBox="0 0 40 40" width="44" height="44"><path d="M20 3 L35 33 L20 26 L5 33 Z" fill="currentColor" stroke="#0b0720" stroke-width="2" stroke-linejoin="round"/></svg>';
    this.marker = h('div', { class: 'hud-marker hidden' }, this.markerArrow, this.markerLabel);

    this.element = h(
      'div',
      { class: 'hud hidden' },
      h('div', { class: 'hud-top-left' }, this.cashWrap, this.starsWrap, this.fameWrap, h('div', { class: 'hud-street' }, this.street, this.district)),
      h('div', { class: 'hud-top-center' }, this.gig),
      this.speedBox,
      this.marker,
      this.prompt,
    );
    window.addEventListener('resize', () => {
      this.width = window.innerWidth;
      this.height = window.innerHeight;
    });
  }

  show(on: boolean): void {
    setClass(this.element, 'hidden', !on);
  }

  update(state: SimState, ctx: HudContext, dt: number): void {
    this.updateCash(state.player.cash, dt);
    this.updateHeat(state);
    this.updateFame(ctx.fame);
    setText(this.street, state.street || '');
    setText(this.district, state.district ? state.district.toUpperCase() : '');
    this.updateSpeed(state);
    this.updateGig(state, ctx);
    this.updatePrompt(state, ctx);
  }

  private updateCash(cash: number, dt: number): void {
    if (this.lastCash === null) {
      this.lastCash = cash;
      this.shownCash = cash;
    }
    if (cash !== this.lastCash) {
      const delta = cash - this.lastCash;
      this.lastCash = cash;
      const pop = h('span', { class: `cash-delta ${delta >= 0 ? 'up' : 'down'}`, text: `${delta >= 0 ? '+' : '-'}${money(Math.abs(delta))}` });
      pop.addEventListener('animationend', () => pop.remove());
      this.cashWrap.append(pop);
    }
    const diff = cash - this.shownCash;
    if (diff !== 0) {
      this.shownCash += Math.abs(diff) < 1 ? diff : diff * Math.min(1, dt * 6);
      if (Math.abs(cash - this.shownCash) < 1) this.shownCash = cash;
    }
    setText(this.cash, money(this.shownCash));
  }

  private updateHeat(state: SimState): void {
    const p = state.player;
    const level = Math.ceil(p.heat - 1e-6);
    const hot = p.heat > 0 && p.unseenFor < 3;
    for (let i = 0; i < 5; i++) setClass(this.stars[i]!, 'on', i < level);
    setClass(this.starsWrap, 'chase', hot);
    setClass(this.starsWrap, 'cooling', p.heat > 0 && !hot);
  }

  private updateFame(fame: FameSnapshot | undefined): void {
    setClass(this.fameWrap, 'hidden', !fame);
    if (!fame) return;
    setText(this.fameName, fame.tierName);
    setText(this.fameTier, `FAME ${fame.tier}`);
    this.fameFill.style.width = `${Math.round(fame.progress * 100)}%`;
    this.fameWrap.dataset.tier = String(fame.tier);
  }

  private updateSpeed(state: SimState): void {
    const v = state.player.vehicleId !== null ? state.vehicles.find((c) => c.id === state.player.vehicleId) : undefined;
    setClass(this.speedBox, 'hidden', !v);
    if (!v) return;
    const kmh = Math.round(speedOf(v) * 3.6);
    setText(this.speed, String(kmh));
    const lit = Math.round(Math.min(1, kmh / GAUGE_MAX_KMH) * GAUGE_SEGMENTS);
    for (let i = 0; i < GAUGE_SEGMENTS; i++) setClass(this.gauge[i]!, 'on', i < lit);
    setClass(this.speedBox, 'fast', kmh > 140);
  }

  private updateGig(state: SimState, ctx: HudContext): void {
    const g = state.gig;
    const active = g !== null && g.status === 'active';
    setClass(this.gig, 'hidden', !active);
    if (!active || !g) {
      setClass(this.marker, 'hidden', true);
      return;
    }
    const step = g.spec.steps[g.stepIndex];
    setText(this.gigType, `${GIG_TYPE_LABEL[g.spec.type]}  •  ${g.spec.giver.toUpperCase()}`);
    setText(this.gigTitle, g.spec.title);
    const extra = !step && g.phase === 'extra';
    setText(this.gigStep, step ? `${g.stepIndex + 1}/${g.spec.steps.length}  ${step.label}` : extra ? extraGoalText(g, state.player.heat) : 'Done');

    // Time left on the current limit: the step limit, or the extra-goal countdown after the last step.
    let remaining = -1;
    let limit = 0;
    if (step && step.timeLimit > 0) {
      limit = step.timeLimit;
      remaining = Math.max(0, step.timeLimit - g.stepTime);
    } else if (extra) {
      limit = EXTRA_GOAL_GRACE;
      remaining = Math.max(0, g.extraTime);
    }
    setText(this.gigTimer, remaining >= 0 ? formatTime(remaining) : formatTime(g.totalTime));
    setClass(this.gigTimer, 'urgent', remaining >= 0 && remaining < 10);
    this.gigBar.style.width = `${limit > 0 ? Math.max(0, Math.min(100, (remaining / limit) * 100)) : 100}%`;

    const t = ctx.target;
    if (!t) {
      setClass(this.marker, 'hidden', true);
      setText(this.gigDist, '');
      return;
    }
    const dist = Math.hypot(t.x - state.player.pos.x, t.z - state.player.pos.z);
    setText(this.gigDist, dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`);
    this.placeMarker(t, dist, ctx.projector);
  }

  private placeMarker(t: Vec2, dist: number, projector: ScreenProjector): void {
    const p = projector.worldToScreen(t.x, 6, t.z);
    const cx = this.width / 2;
    const cy = this.height / 2;
    const onScreen = !p.behind && p.x > EDGE_MARGIN && p.x < this.width - EDGE_MARGIN && p.y > EDGE_MARGIN && p.y < this.height - EDGE_MARGIN;
    setClass(this.marker, 'hidden', false);
    setClass(this.marker, 'onscreen', onScreen);
    setText(this.markerLabel, dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`);
    let x = p.x;
    let y = p.y;
    let angle = 180;
    if (!onScreen) {
      let dx = p.x - cx;
      let dy = p.y - cy;
      if (dx === 0 && dy === 0) dy = -1;
      const scale = Math.min((cx - EDGE_MARGIN) / Math.abs(dx || 1e-6), (cy - EDGE_MARGIN) / Math.abs(dy || 1e-6));
      dx *= scale;
      dy *= scale;
      x = cx + dx;
      y = cy + dy;
      angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    }
    this.marker.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    this.markerArrow.style.transform = `rotate(${angle.toFixed(1)}deg)`;
  }

  private updatePrompt(state: SimState, ctx: HudContext): void {
    const p = state.player;
    const parts: string[] = [];
    if (p.mode === 'foot') {
      const nearCar = state.vehicles.some((v) => Math.hypot(v.pos.x - p.pos.x, v.pos.z - p.pos.z) < ENTER_RANGE);
      if (nearCar) parts.push('E  Take the wheel');
    }
    if (ctx.npc) parts.push(`T  Talk to ${ctx.npc.name}`);
    const spray = respraySay(state);
    if (spray) parts.push(spray);
    const text = parts.join('     ');
    setText(this.prompt, text);
    setClass(this.prompt, 'hidden', text === '');
  }
}

/** A hint while the player is at the Spritz & Shine door but the paint job cannot start yet. */
export function respraySay(state: SimState): string {
  const status = resprayStatus(state);
  const cost = money(resprayCost(state.player.heat));
  if (status === 'too_fast') return `Slow down to roll into Spritz & Shine (${cost})`;
  if (status === 'no_cash') return `Spritz & Shine needs ${cost}`;
  if (status === 'cop_near') return 'Spritz & Shine: a cop is watching, shake them first';
  return '';
}

/** What is still missing once the last step is reached: the smash quota or shaking the cops. */
export function extraGoalText(g: ActiveGig, heat: number): string {
  const { smashTarget, loseHeatFrom } = g.spec.rules;
  if (smashTarget && g.smashed < smashTarget.count) return `Smash ${g.smashed}/${smashTarget.count} ${smashTarget.kind.replace(/_/g, ' ')}`;
  if (loseHeatFrom !== undefined && heat > 0) {
    const stars = Math.max(1, Math.ceil(heat - 1e-6));
    return `Lose the heat (${stars} star${stars === 1 ? '' : 's'})`;
  }
  return 'Wrapping up';
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
