import type { Vec2 } from '../sim/types';
import { lerpAngle } from './kinematics';

/** A ground-plane pose: position and heading. */
export interface Pose {
  x: number;
  z: number;
  h: number;
}

interface Entry extends Pose {
  gen: number;
}

/** A jump larger than this (metres) is a teleport/respawn and is not interpolated. */
const TELEPORT_DISTANCE = 8;

/**
 * Remembers the pose of every entity as of the previous simulation step so the renderer can blend
 * between the previous and the current step (the sim mutates its state in place, it keeps no history).
 * Call `begin()`, `put()` per entity, `end()` right before each sim step.
 */
export class PoseBuffer {
  private readonly prev = new Map<number, Entry>();
  private gen = 0;

  /** Start a capture pass. */
  begin(): void {
    this.gen++;
  }

  /** Record one entity's current pose. */
  put(id: number, pos: Vec2, heading: number): void {
    let e = this.prev.get(id);
    if (!e) {
      e = { x: pos.x, z: pos.z, h: heading, gen: this.gen };
      this.prev.set(id, e);
      return;
    }
    e.x = pos.x;
    e.z = pos.z;
    e.h = heading;
    e.gen = this.gen;
  }

  /** Finish a capture pass and forget entities that disappeared. */
  end(): void {
    if (this.prev.size === 0) return;
    for (const [id, e] of this.prev) if (e.gen !== this.gen) this.prev.delete(id);
  }

  /** Blend from the captured pose to the current one. Writes into `out` and returns it. */
  sample(id: number, pos: Vec2, heading: number, alpha: number, out: Pose): Pose {
    const p = this.prev.get(id);
    if (!p || Math.hypot(pos.x - p.x, pos.z - p.z) > TELEPORT_DISTANCE) {
      out.x = pos.x;
      out.z = pos.z;
      out.h = heading;
      return out;
    }
    out.x = p.x + (pos.x - p.x) * alpha;
    out.z = p.z + (pos.z - p.z) * alpha;
    out.h = lerpAngle(p.h, heading, alpha);
    return out;
  }

  clear(): void {
    this.prev.clear();
  }
}
