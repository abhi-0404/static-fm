# Plan: Ultimate AI Game Hackathon entry

## Context
Hackathon: Ultimate AI Game Hackathon (Starfield Labs, formerly lablab.ai), online, "inspired by GTA VI".
Source: https://starfieldlabs.ai/ai-hackathons/ultimate-ai-game-hackathon (full text recovered from raw HTML; Chrome extension was not connected).

- Today 2026-12-11. **Deadline 31 Jan 2027, 23:59 CET (22:59 UTC)**. About 7 weeks left. Editing allowed until the deadline.
- Brief: build a playable game with AI, any genre/engine/platform. Side quests (not tracks): world design, mechanics, controls, characters.
- **One prize only**: PS5 Pro + GTA VI per winning team member. Winner takes all, so we optimize for a clear #1, not "good enough".
- **Judging (4 criteria, weights revealed at kick-off, date TBA)**: Gameplay (fun, "one more run"), Use of AI (pipeline AND in-game, effective + creative), Technical execution (mechanics, controls, performance, no game-breaking bugs), Architecture and code (structure, quality, how systems fit).
- **Submit**: playable build (web link preferred; judges must play for free), public GitHub repo + README (run steps + every tool/model and what it did), video up to 5 min (trailer/gameplay + how we built it), PDF presentation, team/project name, description.
- **Instant game over**: game judges can't play; any GTA (or other game) characters/art/maps/music/code. Game must be new; reused libs/tools must be declared. Age 18+, team 1-6.
- Hard-learned tips from the page: free plans may forbid commercial use (log tool/plan/date per AI asset); pay-per-call AI must sit behind our own server with a spend cap and a fallback; download assets early.

## Decisions (confirmed by user)
- Concept: STATIC FM. AI runtime: hybrid (capped Cloudflare proxy + template/pre-baked fallback). Team: solo + agent team; user still needs to register on the event page.

## First execution step after approval
Create `docs/ research/ src/ server/ tests/ demo/ assets/`, write `docs/hackathon-brief.md` (from the recovered page text), dispatch Researcher for `research/findings.md` in parallel with scaffolding the Vite + three.js vertical slice (dependencies listed and confirmed before install).

## Concept: "STATIC FM" - a city that talks back
Original, stylized low-poly 3D browser sandbox: one compact coastal district (not a full open world), arcade driving + on-foot, a heat/chaos system, and an **AI radio station that narrates what YOU just did**. GTA vibe (satirical radio, crime-caper energy) without copying anything.

Core loop (5-15 min sessions, replayable): take a gig from the contract board -> drive/run/chase -> cause or avoid chaos -> the live radio host, callers and news ticker react to your actual actions -> heat rises, police dispatch adapts -> cash out, upgrade, next gig.

Wow features (Use of AI in-game, ranked):
1. **Reactive radio**: an event log of player actions (crashes, chases, landmarks, mission results) is summarized into short DJ segments, fake call-ins and news flashes, voiced with TTS. Nobody else's radio talks about your run.
2. **Talkable NPCs with memory**: a handful of named characters (fixer, rival, cop) with persona + memory of past encounters; free-text or quick-reply chat that changes mission terms.
3. **Generated gigs**: LLM writes mission briefs from a typed template (goal, location, constraint, twist) that the game validates and executes, so text is creative but gameplay is always legal.

AI runtime (judges must play free): 3 tiers behind one `AIProvider` interface
- Tier A: our server proxy (Cloudflare Worker -> Workers AI or other) with daily spend cap and rate limit.
- Tier B: in-browser small model (WebLLM / Transformers.js) opt-in for capable GPUs.
- Tier C: deterministic grammar/template generator + pre-baked voice lines. The game is fully playable on Tier C alone.
TTS: Kokoro (open, runs in browser via kokoro-js, or pre-baked offline) for radio voices.

AI in the pipeline (documented in README with an `AI_LEDGER.md`: tool, plan, date, licence, what it made):
Claude Code (code, tests, bots), image model for signage/UI/radio station art, Kokoro/Qwen3-TTS for voice lines, ACE-Step or Web Audio synth for music/jingles, optional Meshy/TRELLIS for hero props. Procedural city geometry is code-generated (keeps asset licence risk low and looks consistent).

Fallback concept if 3D driving feel is not good by end of week 2: same design as top-down 2.5D (three.js orthographic camera, or Phaser), reusing all systems (radio, NPCs, gigs, heat).

## Stack
- TypeScript + Vite + three.js (Route 1 "fast lane" from the brief), Rapier (WASM physics) for vehicles, a small ECS or clear system modules.
- pnpm only; check `find-dep.ps1` before each new package and ask before adding dependencies.
- Tests: Vitest (systems, generators, AI schema validation), Playwright (boot, play, screenshot), seeded scripted bots that run thousands of headless sim ticks (catches stuck/soft-lock bugs, a direct "Technical execution" proof).
- Hosting: static site (Cloudflare Pages or GitHub Pages) + one Cloudflare Worker for the AI proxy. Needs user's accounts: ask before deploying.

## Workspace layout (create in current dir)
`docs/` (hackathon-brief.md, plan.md, architecture.md, HANDOFF.md), `research/findings.md`, `src/` (game), `server/` (AI proxy worker), `tests/` (unit, e2e, bots, audit-log.md), `demo/` (video script, PDF deck source, screenshots), `assets/` + `AI_LEDGER.md`.

Architecture modules (scored criterion, so keep boundaries clean):
`core/` (loop, ECS, events bus, seeded RNG) - `world/` (procedural district) - `vehicles/` - `player/` - `npc/` - `heat/` - `missions/` - `ai/` (provider interface, tiers, prompt templates, schema validators, cache) - `radio/` (event summarizer, segment scheduler, TTS queue) - `ui/` - `audio/`.

## Timeline (anchored to 31 Jan 2027)
- **W1 (Dec 11-17)**: write docs/hackathon-brief.md, research/findings.md (prior art: AI radio/NPC games, WebLLM/Kokoro perf on low-end GPU, Workers AI limits), scaffold repo, thin vertical slice: drive a car in a blockout district, one event triggers one template radio line. Register on Starfield (user).
- **W2 (Dec 18-24)**: driving + on-foot feel, procedural district v1, heat + police v1, AIProvider with Tier C + Tier A, radio v1 with TTS. Go/no-go on 3D vs 2.5D fallback.
- **W3 (Dec 25-31)**: missions/gig generator with schema validation, 2 NPCs with memory, bots + Playwright in CI. First full playtest + audit.
- **W4 (Jan 1-7)**: art pass, music/jingles, UI, onboarding (first 60 seconds must hook). Tier B in-browser model (stretch). Watch for kick-off weights; rebalance scope.
- **W5 (Jan 8-14)**: content (5+ gig archetypes, landmarks), performance pass (60 fps on integrated GPU), deploy public build + capped proxy.
- **W6 (Jan 15-24)**: build-test-audit-rebuild loops, external playtesters, bug bash, README + AI_LEDGER + architecture doc.
- **W7 (Jan 25-31)**: feature freeze 25 Jan; video, PDF deck, submission form draft; submit by **30 Jan** (one day buffer).

## Team / agent workflow (per CLAUDE.md)
The `team` skill and D:\Claude\.claude-home\agents are not present in this session, so use built-in agent types with the CLAUDE.md model mapping (never Fable):
- Lead (me, Opus): strategy, task table, integration, final calls.
- Researcher (general-purpose, Sonnet): findings.md.
- Builders (general-purpose, Sonnet), parallel on separate modules.
- Tester (general-purpose, Sonnet): Vitest/Playwright/bots, tests/audit-log.md.
- Reviewer / debugger (Plan or general-purpose, Opus): root cause + rubric score per loop.
Each M/L change: reviewer pass + real build/test run before "done". HANDOFF.md updated each session.

## Permissions needed (ask at the time)
- Registering / submitting on Starfield Labs (user does it).
- Creating GitHub repo and pushing (only when user asks).
- Cloudflare (or other) account for hosting + AI proxy; any paid API keys; spend cap value.
- Each new dependency; any model/asset download (name, source, size).

## Verification
- `pnpm build` and `pnpm test` (Vitest) green; Playwright e2e boots game, drives, completes a gig, hears a radio segment (headless audio stub), screenshot diff.
- Bot soak: N seeded runs x M ticks with zero soft-locks/NaNs, results logged in tests/audit-log.md.
- AI tiers: kill the proxy and confirm the game is fully playable on Tier C; confirm spend cap rejects over-budget calls.
- Perf: 60 fps target on Intel integrated GPU at 1080p (this laptop has Intel + RTX 3050, test both).
- Submission checklist vs "What to submit" list, run on a clean machine/browser.
