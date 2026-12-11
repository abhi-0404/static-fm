# STATIC FM

**A low-poly city sandbox where the radio is talking about you.**

You arrive in Port Halcyon, a fictional neon coastal city at dusk. Take a car, take a gig, cause a little chaos, and lose the cops. STATIC FM 88.8 is on air the whole time. Its late-night host Dusty Velour, a stream of listener call-ins, the news desk and a set of fake sponsors all react to what you actually just did, on the street where you did it. The news desk names the hydrant you flattened on Gullwing Ave. Callers complain about the 2.4 seconds of air you caught off the pier. The host comes back to your earlier antics later in the night. No two runs sound the same.

Built for the Ultimate AI Game Hackathon (Starfield Labs, 2026-2027).

## Play
- Web build: *(link added after deploy)*
- Free, in the browser, no account. The game is fully playable offline: if no AI server is reachable, it switches to the built-in template tier automatically.

### Controls
| Action | Keyboard | Gamepad |
|---|---|---|
| Drive / walk | WASD or arrows | Left stick, triggers |
| Handbrake (drift) | Space | A |
| Enter / exit car | E or F | Y |
| Sprint (on foot) | Shift | A |
| Talk to a nearby character | T | X |
| Contract board (gigs) | G | RB |
| Skip radio segment | R | LB |
| Mute music | M | Back |
| Debug overlay (fps, AI tier stats) | F3 | |
| Pause | Esc | Start |

## How AI is used

### In the game
1. **Reactive radio.** The sim emits factual events: crashes, near misses, big air, smashed props, chases, busts, gigs, landmarks. The radio director scores them for salience, folds bursts together ("4 hydrants in 10 seconds on Gullwing Ave") and keeps callbacks. It then decides when to cut in: big moments interrupt within about a second, and quieter stretches get fillers (callers, traffic, news, ads). A model writes the segment using **only those facts**, and the station voices it.
2. **Characters with memory.** Four original characters sit at landmarks: a fixer, a rival racer, a crooked-but-lovable cop and a conspiracy-minded radio intern. You can talk to them in free text or with quick replies. Each one keeps structured memories of you, such as your busts, the gigs you did and what you said. Their replies can trigger real game verbs: offer a gig, give a discount, tip you off, or quietly lower your heat (rate limited).
3. **Generated gigs.** Missions are written by a model against a typed schema (goal steps, targets, time limits, twists). They are validated against the actual city before the game accepts them, so the text is creative but gameplay is always legal.

### Three tiers, always playable
| Tier | Where | When |
|---|---|---|
| A: remote | Our Cloudflare Worker proxy to Workers AI (server/). It has a daily cap, per-session limits, a response cache and a model fallback list. | Online, within budget |
| B: browser | Small in-browser model (planned, opt-in) | Capable GPU |
| C: template | Our grammar engine: 290+ radio fragments, 19 gig templates, persona NPC lines | Always; this is the fallback |

Every answer from every tier is validated with Zod schemas plus semantic checks. Invalid output falls through to the next tier, and the router never throws. Voices use Kokoro-82M running in the browser inside a Web Worker (lazy-loaded, so frames never hitch), with the browser's speech synthesis as a fallback. Subtitles are always shown.

### In the pipeline
See [AI_LEDGER.md](AI_LEDGER.md) for every tool and model and what each one did.

## Run locally
Requires Node 22+ and pnpm.

```bash
pnpm install
pnpm dev            # http://localhost:5173
pnpm mock-ai        # optional: local mock of the AI server on :8787
                    # then open http://localhost:5173/?ai=http://localhost:8787
```

Useful URL params:
- `?seed=N`: a fixed city and traffic seed.
- `?quality=low|medium|high`
- `?clock=0..1`: time of day.
- `?fake=1`: renderer-only dev city.
- `?test=1`: test hooks on `window.__game`.

## Tests
```bash
pnpm typecheck
pnpm test           # unit tests + seeded bot soak (random driver, chaos/police bot, gig-completion bot)
pnpm test:e2e       # Playwright: boots the real game in Chromium, drives, opens the contract board, starts a gig
```
The simulation is pure TypeScript with no three.js and no DOM. That lets bots play tens of thousands of deterministic ticks in Node and check that nothing goes NaN, out of bounds or soft-locked, and that every gig type can be completed.

## Architecture
```
src/core     seeded RNG, typed event bus (the facts everything else consumes)
src/sim      pure deterministic simulation: city generation, arcade vehicle physics, collision,
             navigation (A*), traffic, pedestrians, police and heat, gigs, autopilot
src/ai       AIProvider tiers (remote, browser, template), router with timeouts, validation, cache
src/radio    director (salience, beats, scheduling), station (queue, ducking), voice engines
src/npc      personas, structured memory, conversation manager with game-verb actions
src/game     gig director (keeps the contract board stocked)
src/render   three.js renderer: chunk-merged city, instanced cars/peds/props, sky, water, camera
src/ui       DOM HUD, minimap with GPS, radio panel, contract board, chat, menus, input
src/audio    procedural music and SFX with Web Audio
src/app      wiring, fixed-step loop, test hooks
server/      Cloudflare Worker AI proxy (budget Durable Object, rate limits, cache) + local mock
```
Data flows one way: input goes to the sim, the sim emits events, and the radio, NPCs and gigs feed back only through validated `SimApi` calls. The renderer reads state and never mutates it.

## Originality and assets
Every name, place, character, car, line of dialogue and piece of music is original. Port Halcyon is inspired by the *vibe* of crime-caper sandboxes and copies nothing from any existing game. City, cars and props are generated in code. Music and SFX are synthesised live. Licences are listed in [AI_LEDGER.md](AI_LEDGER.md).
