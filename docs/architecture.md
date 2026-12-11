# STATIC FM architecture

## Principles
1. **The sim is pure and deterministic.** `src/sim` has no three.js and no DOM, and all randomness goes through a seeded `Rng`. The same seed and inputs always produce the same run. That is what lets bots play tens of thousands of ticks in Node.
2. **Facts flow one way.** The sim emits typed `GameEvent`s (`src/core/events.ts`). The radio, NPCs and gig director consume them. They act back only through `SimApi` calls (`addOffer`, `startGig`, `setHeat`) that the sim validates.
3. **AI is grounded and replaceable.** Models only see facts we hand them, and they answer in JSON. Every answer is checked with Zod schemas plus semantic checks, for example "does this landmark exist?". A bad answer falls through to the next tier. The template tier always answers.
4. **The renderer reads state and never mutates it.**

## Data flow
```mermaid
flowchart LR
  Input[Keyboard / Gamepad] --> Sim
  subgraph Sim[src/sim pure TS, fixed 60 Hz]
    World[cityGen + nav A*] --- Vehicles[arcade physics + collision]
    Vehicles --- Police[heat + police AI]
    Police --- Gigs[gig runtime]
  end
  Sim -- SimState --> Render[src/render three.js]
  Sim -- SimState --> UI[src/ui HUD, minimap, board, chat]
  Sim -- GameEvents --> Director[radio director: salience, beats, callbacks]
  Director -- RadioFacts --> Router
  NPC[npc manager + memory] -- NpcRequest --> Router
  GigDir[gig director] -- GigRequest --> Router
  subgraph Router[src/ai AIRouter: timeout, validate, cache]
    A[Tier A remote Worker] --> B[Tier B browser LLM] --> C[Tier C templates]
  end
  Router -- RadioSegment --> Station[radio station queue] --> Voice[Kokoro in a Web Worker or speechSynthesis] --> Audio[Web Audio radio chain]
  Router -- GigSpec --> GigDir -- addOffer --> Sim
  Router -- NpcReply action --> NPC -- setHeat / requestGig --> Sim
  A -.-> Worker[server/worker.ts Cloudflare: budget DO, rate limits, cache, model fallback]
```

## Key modules
| Module | Responsibility |
|---|---|
| `src/core/rng.ts`, `events.ts` | Seeded PRNG and the typed event bus with history |
| `src/sim/sim.ts` | `createSim(seed)`: wires the world, agents, heat and gigs, plus `step(input)` |
| `src/sim/vehicle.ts`, `collision.ts` | Arcade car model (grip, drift, air) and swept collision against an AABB spatial hash |
| `src/sim/nav.ts`, `autopilot.ts` | A* over the road graph, used by police, traffic, bots and attract mode |
| `src/ai/router.ts` | Tier order, per-tier timeouts, validation, LRU cache and stats. It never throws. |
| `src/ai/templates/` | Grammar engine with a no-repeat shuffle. It fills slots from structured beat data. |
| `src/radio/director.ts` | Turns raw events into salient beats, decides when to interrupt and picks the segment kind |
| `src/radio/station.ts` | Queue, prefetch, music ducking, skip/pause, stale-segment dropping |
| `src/game/fame.ts` | Pure fame tiers: every aired segment about the player earns fame by salience; tier-ups trigger a `fame_up` DJ segment and feed the gig director |
| `src/sim/respray.ts` | The Spritz & Shine garage rules (slow, wanted, cash, no cop within 25 m): repaint, repair, clear heat, emit `respray` |
| `src/game/recap.ts`, `night.ts` | The night (a sim-time clock the sky follows) and the pure assembly of the recap card from events, aired lines and stats |
| `src/npc/manager.ts` | Personas, structured memory, and maps model "actions" to rate-limited game verbs |
| `server/worker.ts` | Cloudflare Worker: server-side prompts and personas, Zod request validation, a global daily cap in a Durable Object, per-session and per-IP limits, model fallback on deprecation, response cache |
| `src/render/` | Static city merged per 64 m chunk; instanced cars, peds and props; quality governor |

## Testing pyramid
- **Unit (Vitest):** RNG, world determinism and reachability, vehicle and collision, heat and busts, gig flows, router fallback for every failure mode, template variety (1000 seeds), director salience, NPC action rules, Worker validation and budget logic.
- **Bots (Vitest, Node):**
  - Random driver: 8 seeds x 15k ticks.
  - Chaos bot: rams cops, every chase must end.
  - Gig bot: completes every gig type with the autopilot.
- **E2E (Playwright):** boots the real game in Chromium, drives, opens the contract board and starts a gig. Fails on any console error.
