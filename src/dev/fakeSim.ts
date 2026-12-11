/**
 * Dev-only stand-ins for the simulation and the radio / NPC / gig services (`?fake=1`).
 * Just enough behaviour to exercise the renderer, HUD, minimap, board, chat and audio.
 */
import type { NpcReply } from '../ai/types';
import { EventBus } from '../core/events';
import { SIM_DT, type GigSpec, type InputState, type SimApi, type Vec2, type WorldMap } from '../sim/types';
import type { AiredLineView, GigBoardView, NpcInfoView, NpcView, RadioView } from '../ui/contracts';
import { createFakeState, createFakeWorld } from './fakeWorld';

function wrap(a: number): number {
  const t = Math.PI * 2;
  return ((((a + Math.PI) % t) + t) % t) - Math.PI;
}

/** Build a fake SimApi with simple arcade driving, moving traffic, prop smashing and a basic gig loop. */
export function createFakeSim(seed: number): SimApi {
  const world = createFakeWorld(seed);
  const state = createFakeState(world, seed);
  const events = new EventBus();
  let gigSeq = 0;

  const resolveTarget = (at: string): Vec2 | null => world.landmarks.find((l) => l.id === at)?.pos ?? null;

  const vehicleOf = (id: number | null) => (id === null ? undefined : state.vehicles.find((v) => v.id === id));

  const stepPlayerVehicle = (input: InputState): void => {
    const v = vehicleOf(state.player.vehicleId);
    if (!v) return;
    const fwd = v.vel.x * Math.cos(v.heading) + v.vel.z * Math.sin(v.heading);
    const accel = input.throttle * v.model.accel - input.brake * (fwd > 1 ? 24 : 9);
    const newFwd = Math.max(-8, Math.min(v.model.maxSpeed, fwd + accel * SIM_DT - fwd * 0.012));
    const speed = Math.abs(newFwd);
    v.steer = input.steer;
    const turn = input.steer * Math.min(1, speed / 6) * 1.7 * (newFwd >= 0 ? 1 : -1) * (input.handbrake ? 1.6 : 1);
    v.angVel = turn;
    v.heading = wrap(v.heading + turn * SIM_DT);
    const grip = input.handbrake ? 0.04 : 0.22;
    const dirX = Math.cos(v.heading) * newFwd;
    const dirZ = Math.sin(v.heading) * newFwd;
    v.vel.x += (dirX - v.vel.x) * grip;
    v.vel.z += (dirZ - v.vel.z) * grip;
    v.pos.x += v.vel.x * SIM_DT;
    v.pos.z += v.vel.z * SIM_DT;

    for (const b of world.buildings) {
      if (v.pos.x > b.rect.minX - 1 && v.pos.x < b.rect.maxX + 1 && v.pos.z > b.rect.minZ - 1 && v.pos.z < b.rect.maxZ + 1) {
        const hit = Math.hypot(v.vel.x, v.vel.z);
        if (hit > 3) events.emit({ type: 'crash', t: state.time, speed: hit, target: 'building', street: state.street, district: state.district });
        v.pos.x -= v.vel.x * SIM_DT * 2;
        v.pos.z -= v.vel.z * SIM_DT * 2;
        v.vel.x *= -0.2;
        v.vel.z *= -0.2;
        v.damage = Math.min(1, v.damage + hit / 120);
      }
    }
    state.player.pos.x = v.pos.x;
    state.player.pos.z = v.pos.z;
    state.player.heading = v.heading;

    for (const p of state.props) {
      if (p.smashed) continue;
      if (Math.hypot(p.pos.x - v.pos.x, p.pos.z - v.pos.z) < 1.8 && speed > 5) {
        p.smashed = true;
        p.vel = { x: v.vel.x * 0.6, z: v.vel.z * 0.6 };
        state.stats.propsSmashed++;
        events.emit({ type: 'prop_smashed', t: state.time, prop: p.kind, street: state.street });
      }
    }
  };

  const stepFoot = (input: InputState): void => {
    const p = state.player;
    const sp = input.sprint ? 8 : 4.6;
    p.pos.x += input.moveX * sp * SIM_DT;
    p.pos.z += input.moveZ * sp * SIM_DT;
    if (input.moveX !== 0 || input.moveZ !== 0) p.heading = Math.atan2(input.moveZ, input.moveX);
  };

  const sim: SimApi = {
    state,
    events,
    step(input) {
      state.tick++;
      state.time += SIM_DT;
      const p = state.player;
      if (input.interact) {
        if (p.mode === 'vehicle') {
          const v = vehicleOf(p.vehicleId);
          if (v) {
            p.pos = { x: v.pos.x + Math.cos(v.heading + Math.PI / 2) * 2.4, z: v.pos.z + Math.sin(v.heading + Math.PI / 2) * 2.4 };
            events.emit({ type: 'car_exited', t: state.time, model: v.model.name, street: state.street });
          }
          p.mode = 'foot';
          p.vehicleId = null;
        } else {
          const near = state.vehicles.find((v) => Math.hypot(v.pos.x - p.pos.x, v.pos.z - p.pos.z) < 5 && v.role !== 'police');
          if (near) {
            p.mode = 'vehicle';
            p.vehicleId = near.id;
            events.emit({ type: 'car_taken', t: state.time, model: near.model.name, color: near.color, street: state.street, stolen: near.role !== 'player' });
          }
        }
      }
      if (p.mode === 'vehicle') stepPlayerVehicle(input);
      else stepFoot(input);

      // ambient traffic: drive straight along the lane, wrap at the world edge
      for (const v of state.vehicles) {
        if (v.id === p.vehicleId || v.role === 'parked') continue;
        const sp = v.role === 'police' ? 0 : 9;
        v.vel.x = Math.cos(v.heading) * sp;
        v.vel.z = Math.sin(v.heading) * sp;
        v.pos.x += v.vel.x * SIM_DT;
        v.pos.z += v.vel.z * SIM_DT;
        if (Math.abs(v.pos.x) > 295) v.pos.x = -Math.sign(v.pos.x) * 290;
        if (Math.abs(v.pos.z) > 295) v.pos.z = -Math.sign(v.pos.z) * 290;
        v.sirenOn = v.role === 'police' && p.heat > 0;
        if (v.role === 'police' && p.heat > 0) {
          const dx = p.pos.x - v.pos.x;
          const dz = p.pos.z - v.pos.z;
          v.heading = Math.atan2(dz, dx);
          v.pos.x += Math.cos(v.heading) * 14 * SIM_DT;
          v.pos.z += Math.sin(v.heading) * 14 * SIM_DT;
          v.vel.x = Math.cos(v.heading) * 14;
          v.vel.z = Math.sin(v.heading) * 14;
        }
      }
      for (const ped of state.peds) {
        ped.pos.x += Math.cos(ped.heading) * ped.speed * SIM_DT;
        ped.pos.z += Math.sin(ped.heading) * ped.speed * SIM_DT;
        if (Math.abs(ped.pos.x) > 295 || Math.abs(ped.pos.z) > 295) ped.heading += Math.PI;
      }
      for (const prop of state.props) {
        if (prop.smashed) {
          prop.pos.x += prop.vel.x * SIM_DT;
          prop.pos.z += prop.vel.z * SIM_DT;
          prop.vel.x *= 0.96;
          prop.vel.z *= 0.96;
        }
      }
      if (p.heat > 0) p.unseenFor = Math.min(99, p.unseenFor + SIM_DT * 0.2);

      // street / district under the player
      let best = Infinity;
      for (const r of world.roads) {
        const d = r.axis === 'x' ? Math.abs(p.pos.z - r.a.z) : Math.abs(p.pos.x - r.a.x);
        if (d < best) {
          best = d;
          state.street = r.name;
        }
      }
      state.district = world.districts.find((d) => p.pos.x >= d.rect.minX && p.pos.x < d.rect.maxX && p.pos.z >= d.rect.minZ && p.pos.z < d.rect.maxZ)?.name ?? '';

      const g = state.gig;
      if (g && g.status === 'active') {
        g.totalTime += SIM_DT;
        g.stepTime += SIM_DT;
        const target = resolveTarget(g.spec.steps[g.stepIndex]!.at);
        if (target && Math.hypot(target.x - p.pos.x, target.z - p.pos.z) < 18) {
          g.stepIndex++;
          g.stepTime = 0;
          if (g.stepIndex >= g.spec.steps.length) {
            g.status = 'done';
            p.cash += g.spec.payout;
            state.stats.gigsDone++;
            events.emit({ type: 'cash_changed', t: state.time, cash: p.cash, delta: g.spec.payout, reason: 'gig' });
            events.emit({ type: 'gig_completed', t: state.time, gigId: g.spec.id, title: g.spec.title, payout: g.spec.payout, bonus: 0, time: g.totalTime });
            state.gig = null;
          } else {
            events.emit({ type: 'gig_step', t: state.time, gigId: g.spec.id, step: g.stepIndex + 1, of: g.spec.steps.length, label: g.spec.steps[g.stepIndex]!.label });
          }
        }
      }
    },
    addOffer(spec) {
      state.offers.push(spec);
    },
    startGig(id) {
      const spec = state.offers.find((o) => o.id === id);
      if (!spec || state.gig) return false;
      state.offers = state.offers.filter((o) => o.id !== id);
      state.gig = { spec, stepIndex: 0, stepTime: 0, totalTime: 0, damageAtStart: 0, smashed: 0, status: 'active', phase: 'steps', extraTime: 0 };
      events.emit({ type: 'gig_started', t: state.time, gigId: id, title: spec.title, giver: spec.giver });
      return true;
    },
    abandonGig() {
      const g = state.gig;
      if (g && g.status === 'active') events.emit({ type: 'gig_failed', t: state.time, gigId: g.spec.id, title: g.spec.title, reason: 'abandoned' });
      state.gig = null;
    },
    resolveTarget,
    teleport(pos) {
      const v = vehicleOf(state.player.vehicleId);
      if (v) v.pos = { ...pos };
      state.player.pos = { ...pos };
    },
    setHeat(h) {
      const from = state.player.heat;
      state.player.heat = h;
      state.player.unseenFor = 0;
      events.emit({ type: 'heat_changed', t: state.time, from, to: h, reason: 'debug' });
    },
  };

  const mk = (title: string, giver: string, type: GigSpec['type'], stops: string[], payout: number): GigSpec => ({
    id: `fake-${++gigSeq}`,
    type,
    title,
    giver,
    brief: `Get it done before the sun goes down on ${world.landmarks[0]?.name ?? 'the coast'}. No questions, just good driving.`,
    steps: stops.map((at, i) => ({ label: i === 0 ? 'Go to the pickup' : 'Deliver it', at, timeLimit: i === 0 ? 0 : 90 })),
    payout,
    rules: {},
    source: gigSeq % 3 === 0 ? 'remote' : gigSeq % 3 === 1 ? 'template' : 'browser',
  });
  const ids = world.landmarks.map((l) => l.id);
  sim.addOffer(mk('Noodles, Fast', 'Marlo Vance', 'delivery', [ids[0]!, ids[1]!], 450));
  sim.addOffer(mk('The Quiet Exit', 'Juno Reyes', 'getaway', [ids[2]!, ids[3]!], 900));
  return sim;
}

/** Fake radio: turns sim events into canned lines, one at a time, with a "speaking" ducking value. */
export class FakeRadio implements RadioView {
  ducking = 0;
  private readonly listeners = new Set<(l: AiredLineView) => void>();
  private queue: AiredLineView[] = [];
  private speakingLeft = 0;
  private idle = 6;
  private n = 0;

  constructor(sim: SimApi) {
    sim.events.onAny((e) => {
      const lines: Partial<Record<string, string>> = {
        crash: 'Folks, that was a loud one on the east side. Somebody owes a lamp post an apology.',
        prop_smashed: 'We have reports of a fire hydrant making a break for freedom.',
        chase_started: 'Sirens everywhere, the whole coast is lit up. Stay off the roads, or do not.',
        gig_completed: 'Another job done, cash in hand. That is how we do it at STATIC FM.',
        big_air: 'Did that car just fly? Airline coming soon to Halcyon Pier.',
      };
      const text = lines[e.type];
      if (text) this.enqueue('dj', text);
    });
  }

  private enqueue(segment: AiredLineView['segment'], text: string): void {
    const sources = ['remote', 'browser', 'template'] as const;
    this.queue.push({
      speaker: segment === 'news' ? 'Tilly Park' : 'DJ Voltage',
      voice: segment === 'news' ? 'news' : 'host',
      text,
      segment,
      source: sources[this.n++ % 3]!,
      at: performance.now(),
    });
  }

  onLine(cb: (l: AiredLineView) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  skip(): void {
    this.speakingLeft = 0;
  }

  private paused = false;

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  /** Advance by `dt` seconds. */
  update(dt: number): void {
    if (this.paused) return;
    this.idle -= dt;
    if (this.idle <= 0 && this.queue.length === 0 && this.speakingLeft <= 0) {
      this.enqueue('news', 'And now the traffic: it is dusk, the neon is on, and nobody is obeying the speed limit.');
      this.idle = 25;
    }
    if (this.speakingLeft > 0) {
      this.speakingLeft -= dt;
    } else if (this.queue.length > 0) {
      const line = this.queue.shift()!;
      this.speakingLeft = line.text.length * 0.06;
      for (const l of this.listeners) l(line);
    }
    this.ducking += ((this.speakingLeft > 0 ? 1 : 0) - this.ducking) * Math.min(1, dt * 6);
  }
}

/** Fake NPC manager: one fixer who answers after a short delay. */
export class FakeNpcs implements NpcView {
  private readonly npc: NpcInfoView = { id: 'marlo', name: 'Marlo Vance', role: 'Fixer', landmarkId: '', quickReplies: ['Got any work?', 'How is business?', 'Who are you?'] };
  private readonly world: WorldMap;

  constructor(private readonly sim: SimApi) {
    this.world = sim.state.world;
  }

  nearby(maxDist = 14): NpcInfoView | null {
    const pos = this.world.landmarks[1]?.pos;
    if (!pos) return null;
    const p = this.sim.state.player.pos;
    return Math.hypot(p.x - pos.x, p.z - pos.z) < maxDist + 20 ? this.npc : null;
  }

  talk(_id: string, says: string): Promise<NpcReply> {
    return new Promise((resolve) =>
      window.setTimeout(
        () =>
          resolve({
            text: says.toLowerCase().includes('work') ? 'There is always work for someone who drives like you. Check the board.' : `"${says}", huh. Keep the engine running and the radio on.`,
            mood: says.length % 2 ? 'amused' : 'friendly',
            action: says.toLowerCase().includes('work') ? 'offer_gig' : 'none',
            source: 'template',
          }),
        900,
      ),
    );
  }
}

/** Fake gig director: `requestGig` posts one more offer. */
export class FakeGigs implements GigBoardView {
  private n = 0;
  constructor(private readonly sim: SimApi) {}

  requestGig(): Promise<void> {
    const ls = this.sim.state.world.landmarks;
    const a = ls[this.n % ls.length]!;
    const b = ls[(this.n + 2) % ls.length]!;
    this.sim.addOffer({
      id: `fake-extra-${this.n++}`,
      type: 'tour',
      title: 'Scenic Route',
      giver: 'Juno Reyes',
      brief: 'Visit two places and tell nobody. The pay is better than it sounds.',
      steps: [
        { label: `Visit ${a.name}`, at: a.id, timeLimit: 0 },
        { label: `Then ${b.name}`, at: b.id, timeLimit: 120 },
      ],
      payout: 300 + this.n * 50,
      rules: {},
      source: 'template',
    });
    return new Promise((r) => window.setTimeout(r, 600));
  }
}
