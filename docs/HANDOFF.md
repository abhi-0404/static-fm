# Handoff: STATIC FM

Last updated 2026-12-11. Submissions close 31 Jan 2027, 23:59 CET (see docs/hackathon-brief.md).

## What changed in the latest session
- Progression loop, tied to the AI radio:
  - **Fame** (`src/game/fame.ts`): aired segments about the player add fame, across 5 tiers from "Who?" to "Port Halcyon Legend". A tier-up gets a toast plus an urgent DJ reaction. A higher tier unlocks harder, better-paid gigs. The HUD shows a fame bar under the stars.
  - **Spritz & Shine respray garage** (`src/sim/respray.ts`, landmark `respray` on Tumbleweed Street):
    - Rules: drive in slowly with heat above 0 and at least $150 x stars, and no cop within 25 m.
    - Effect: a new paint colour, heat cleared, damage repaired, and any chase counted as escaped.
    - The radio reacts, and the minimap shows the garage icon while heat is above 0.
  - **Night recap** (`src/game/night.ts`, `src/game/recap.ts`, `src/ui/recapCard.ts`, `src/ui/recapCanvas.ts`, `src/ui/recapFormat.ts`):
    - The night lasts `?night=seconds` (default 720), or ends early via "Sign off for the night" in the pause menu.
    - The DJ airs a closing monologue, then the card shows stats, the 3 best quotes and the sign-off.
    - Card buttons: Another night, Copy recap, and Save card (a hand-drawn 1600x900 PNG).
- Review fixes:
  - The cache key now includes the recap facts.
  - The recap model call is capped at 4 s and goes to the front of the queue.
  - The card no longer auto-focuses ANOTHER NIGHT.
- Test hooks on `window.__game` in test mode: `fame()`, `endNight()`, `night()`, `recap()`.

## Verified
- `pnpm lint`: clean.
- `pnpm test`: 28 files, 301 passed.
- `pnpm build`: ok.
- `pnpm test:e2e`: 4 passed.
- Details are in tests/audit-log.md.

## How to run
```
pnpm install
pnpm dev            # http://localhost:5173
pnpm mock-ai        # optional local mock AI server
pnpm lint && pnpm test && pnpm build && pnpm test:e2e
```
Useful URL params: `?night=60` (short night), `?fake=1` (fake world), `?test=1` (test hooks).

## What is left
- **Tuning:**
  - The fame thresholds (15/60/140/280) and points (salience^2/4) are guesses. Playtest a full 12-minute night and tune them.
  - The radio's clock string (from 10:30 PM, 15 game minutes per real minute) does not line up with the sunrise at night end.
- **Known flake:** one unit run on a machine at 100% CPU had 1 failure that was not captured (probably a timing-sensitive bot test). Every run since has been clean.
- **Not yet verified by eye:** the 1920x1080 saved-card PNG after its layout fix. To check it, run `node scripts/shots-recap.mjs` against a dev server on port 5180.
- **Submission items:**
  - deploy the playable web build and the Worker;
  - record the demo video;
  - make the PDF deck (`/hackathon-pitch`);
  - fill in the submission form fields from docs/hackathon-brief.md.
