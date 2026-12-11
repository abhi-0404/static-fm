# Handoff: STATIC FM

Last updated 2026-12-11. Submissions close 31 Jan 2027, 23:59 CET (see docs/hackathon-brief.md).

## What changed in the latest session (polish and demo media)
- **Smoke** (`src/render/effects.ts`): damaged cars now trail soft billboard puffs from their own pool (96 max). Puffs grow, fade, and are hidden within 3 m of the camera, so they no longer fill the screen with grey cubes.
- **Radio clock** (`src/game/night.ts` `skyClockString`, `NightClock.timeString`): the time the DJ announces now follows the sky. Golden hour is 7:30 PM and sunrise at the end of the night is 6:00 AM. It honours `?night` and `?clock`.
- **Fewer repeated lines** (`src/ai/templates/grammar.ts` `Picker`): each pool uses every line before any comes back, and no line repeats within the last 20 aired lines across all pools and AI tiers.
- **Saved recap card** (`src/ui/recapCanvas.ts`): each speaker name now sits right under its own quote. Checked by eye in demo/screenshots/14-recap-saved-card.png.
- **Demo media** (`demo/`): 14 screenshots, 9 silent clips (in `demo/footage/`, git-ignored), the video script in `demo/video-script.md`, and the 12-slide deck `demo/STATIC-FM-deck.pdf`, built from `demo/deck/deck.html` by `node scripts/render-deck.mjs [--preview]`.
- To recapture media, run `node scripts/capture-demo.mjs --mode shots|footage|all [--only night,...]` against `pnpm vite --port 5180 --strictPort`. It needs headed Chromium on the real GPU.

## Earlier session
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
- Latest session: `pnpm lint` clean, `vitest run tests/unit` 25 files, 291 passed, `pnpm build` ok.
- Earlier session:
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
- **Known flake:** one unit run on a machine at 100% CPU had 1 failure that was not captured (probably a timing-sensitive bot test). Every run since has been clean.
- **Submission items:**
  - Deploy the playable web build and the Worker (wrangler is logged in). See the go-live checklist in docs/submission.md.
  - Record and upload the demo video using demo/video-script.md and the clips in demo/footage/.
  - Make the repo public, then fill in the 3 TODO links in docs/submission.md and the README.
  - Done: the PDF deck (demo/STATIC-FM-deck.pdf) and the form text (docs/submission.md).
