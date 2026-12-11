import type { GameEvent } from '../core/events';
import { lateralSlip, speedOf } from '../render/kinematics';
import type { SimState } from '../sim/types';
import { MusicGenerator } from './music';
import { Sfx } from './sfx';

const SIREN_RANGE_M = 130;
/** How strongly a talking radio host pushes the music down (1 = silent). */
const DUCK_DEPTH = 0.72;

/** Per-frame values that are not in SimState. */
export interface AudioFrame {
  throttle: number;
  /** 0..1: how much the radio voice is talking (RadioStation.ducking). */
  ducking: number;
}

/**
 * Owns the single AudioContext (created on the first user gesture) and the audio graph:
 * music (radio-style filtered, ducked while the host talks) and sound effects.
 * Share `context` with the voice engine so everything goes through one context.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private music: MusicGenerator | null = null;
  private sfx: Sfx | null = null;
  private musicGain: GainNode | null = null;
  private master: GainNode | null = null;
  private volume = 0.7;
  private muted = false;
  private cashCooldown = 0;

  /** The shared AudioContext, or null before `start()`. */
  get context(): AudioContext | null {
    return this.ctx;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** The mood the music is playing right now ('calm' or 'chase'), or null before the music starts. */
  get musicMood(): 'calm' | 'chase' | null {
    return this.music?.currentMood ?? null;
  }

  /** Create the context and start the music. Must be called from a user gesture (key press or click). Idempotent. */
  start(): AudioContext | null {
    if (this.ctx) {
      void this.ctx.resume();
      return this.ctx;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    const ctx = new Ctor();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);

    // Music passes through a "car radio" chain: band-limited, a little bump in the mids, mild saturation.
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 170;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 5600;
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.value = 1700;
    mid.gain.value = 3.5;
    mid.Q.value = 0.9;
    const shaper = ctx.createWaveShaper();
    shaper.curve = softClipCurve();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 4;
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.muted ? 0 : this.volume * 0.55;
    const musicIn = ctx.createGain();
    musicIn.connect(hp).connect(mid).connect(shaper).connect(lp).connect(comp).connect(this.musicGain).connect(this.master);

    this.music = new MusicGenerator(ctx, musicIn);
    this.sfx = new Sfx(ctx, this.master);
    this.music.start();
    void ctx.resume();
    return ctx;
  }

  /** Music volume 0..1. */
  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    this.applyMusicGain(0);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyMusicGain(0);
  }

  /** Toggle music mute; returns the new state. */
  toggleMute(): boolean {
    this.setMuted(!this.muted);
    this.sfx?.blip(this.muted ? 'back' : 'confirm');
    return this.muted;
  }

  /** React to a sim event with a sound. */
  handleEvent(e: GameEvent): void {
    const sfx = this.sfx;
    if (!sfx) return;
    switch (e.type) {
      case 'crash':
        sfx.crash(e.speed);
        break;
      case 'prop_smashed':
        sfx.smash();
        break;
      case 'cash_changed':
        if (e.delta > 0 && this.cashCooldown <= 0) {
          sfx.cash();
          this.cashCooldown = 0.25;
        }
        break;
      case 'gig_started':
        sfx.blip('confirm');
        break;
      case 'gig_step':
        sfx.blip('alert');
        break;
      case 'gig_completed':
        sfx.fanfare();
        break;
      case 'gig_failed':
        sfx.sting();
        break;
      case 'chase_started':
        sfx.blip('alert');
        break;
      case 'chase_ended':
        if (e.outcome === 'busted') sfx.sting();
        else sfx.fanfare();
        break;
      case 'big_air':
        sfx.crash(10 + e.airTime * 8);
        break;
      default:
        break;
    }
  }

  /** Per-frame update: engine pitch, skid, siren, music mood and radio ducking. */
  update(dt: number, state: SimState, frame: AudioFrame): void {
    if (!this.ctx || !this.sfx || !this.music) return;
    this.cashCooldown -= dt;
    const p = state.player;
    const v = p.vehicleId !== null ? state.vehicles.find((c) => c.id === p.vehicleId) : undefined;
    this.sfx.setEngine(v ? speedOf(v) : 0, frame.throttle, !!v && v.airY < 0.2);
    const slip = v && v.airY < 0.2 ? Math.abs(lateralSlip(v)) : 0;
    this.sfx.setSkid(slip > 3 && speedOf(v!) > 5 ? Math.min(1, (slip - 3) / 6) : 0);

    let siren = 0;
    for (const c of state.vehicles) {
      if (c.role !== 'police' || !c.sirenOn) continue;
      const d = Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z);
      siren = Math.max(siren, 1 - d / SIREN_RANGE_M);
    }
    this.sfx.setSiren(Math.max(0, siren));

    this.music.setMood(p.heat > 0 && p.unseenFor < 8 ? 'chase' : 'calm');
    this.applyMusicGain(frame.ducking);
  }

  dispose(): void {
    this.music?.dispose();
    this.sfx?.dispose();
    void this.ctx?.close();
    this.ctx = null;
  }

  private applyMusicGain(ducking: number): void {
    if (!this.ctx || !this.musicGain) return;
    const level = this.muted ? 0 : this.volume * 0.55 * (1 - DUCK_DEPTH * Math.min(1, Math.max(0, ducking)));
    this.musicGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.12);
  }
}

function softClipCurve(): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 1.6) / Math.tanh(1.6);
  }
  return curve;
}
