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
| Pause (and "Sign off for the night") | Esc | Start |

## How AI is used

### In the game
1. **Reactive radio.** The sim emits factual events: crashes, near misses, big air, smashed props, chases, busts, gigs, landmarks. The radio director scores them for salience, folds bursts together ("4 hydrants in 10 seconds on Gullwing Ave") and keeps callbacks. It then decides when to cut in: big moments interrupt within about a second, and quieter stretches get fillers (callers, traffic, news, ads). A model writes the segment using **only those facts**, and the station voices it.
2. **Characters with memory.** Four original characters sit at landmarks: a fixer, a rival racer, a crooked-but-lovable cop and a conspiracy-minded radio intern. You can talk to them in free text or with quick replies. Each one keeps structured memories of you, such as your busts, the gigs you did and what you said. Their replies can trigger real game verbs: offer a gig, give a discount, tip you off, or quietly lower your heat (rate limited).
3. **Generated gigs.** Missions are written by a model against a typed schema (goal steps, targets, time limits, twists). They are validated against the actual city before the game accepts them, so the text is creative but gameplay is always legal.

## Progression
A session is one in-game night (12 minutes, from golden hour to sunrise). Three systems tie the game to the radio.

- **Fame.** Every segment STATIC FM airs about you (it has beats from real events, not the intro or a filler) earns fame, scaled by how big the moment was: a bust is worth far more than a hydrant. Five tiers, shown under the stars with a thin progress bar: Who?, Local Rumour, Caller Favourite, Front Page, Port Halcyon Legend. Each tier-up shows a toast and makes Dusty Velour cut in with an urgent shout-out (a `dj` segment with a `fame_up` beat; remote prompt and template variants for each tier). Fame gates the contract board: the gig director passes your tier to the generators, so famous players are offered harder, better paying gigs (the template tier scales both, and the validator will not let a model underpay a famous player).
- **Spritz & Shine Respray.** A garage on Tumbleweed Street, marked on the minimap while you have heat. Roll in slowly (under 5 m/s) while wanted with enough cash (150 per star) and the car is repainted a new colour, fully repaired, and your heat drops to zero (the chase ends as an escape). It will not work if a cop is within 25 m ("they saw you go in"). The radio reacts at salience 7, and the HUD tells you why when it will not start. It emits a `respray` event.
- **The night recap.** When the night runs out (or you choose "Sign off for the night" in the pause menu), the sim stops and the host airs a 2-4 line closing monologue written from your night's facts (press R, Enter or Esc to skip it). Then a full-screen card, "YOUR NIGHT ON STATIC FM", shows the alias the station gave you, the fame tier you reached, your stats (gigs, cash earned, top speed, longest air, props smashed, chases escaped and busts), the three best lines that really aired (highest salience, with who said them) and the host's sign-off. **Another night** starts a fresh city with a new seed and keeps nothing, **Copy recap** puts a short text version on the clipboard, and **Save card** downloads a 1600x900 PNG that the game draws itself.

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
- `?clock=0..1`: where the sky starts (the night runs from there towards sunrise).
- `?night=seconds`: length of one night in sim seconds (default 720, so 12 minutes; use a small value to see the recap quickly).
- `?fake=1`: renderer-only dev city.
- `?test=1`: test hooks on `window.__game` (`step`, `state`, `events`, `radioLines`, `fame()`, `night()`, `recap()` and `endNight()`).

## Tests
```bash
pnpm typecheck
pnpm test           # unit tests + seeded bot soak (random driver, chaos/police bot, gig-completion bot)
pnpm test:e2e       # Playwright: boots the real game in Chromium, drives, opens the contract board, starts a gig,
                    # then respray, fame and the night recap card (Copy, Save, Another night)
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
src/game     gig director (keeps the contract board stocked), fame tiers, the night clock and the recap assembly
src/render   three.js renderer: chunk-merged city, instanced cars/peds/props, sky, water, camera
src/ui       DOM HUD, minimap with GPS, radio panel, contract board, chat, menus, input
src/audio    procedural music and SFX with Web Audio
src/app      wiring, fixed-step loop, test hooks
server/      Cloudflare Worker AI proxy (budget Durable Object, rate limits, cache) + local mock
```
Data flows one way: input goes to the sim, the sim emits events, and the radio, NPCs and gigs feed back only through validated `SimApi` calls. The renderer reads state and never mutates it.

## Originality and assets
Every name, place, character, car, line of dialogue and piece of music is original. Port Halcyon is inspired by the *vibe* of crime-caper sandboxes and copies nothing from any existing game. City, cars and props are generated in code. Music and SFX are synthesised live. Licences are listed in [AI_LEDGER.md](AI_LEDGER.md).
