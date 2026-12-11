# AI ledger

Every AI tool or model used to make STATIC FM: what it did, its licence or plan, and when it was used. This is required by the hackathon ("which tools and models you used, and what each one did").

## Pipeline (making the game)

| Tool / model | What it did | Licence / plan | Date |
|---|---|---|---|
| Claude Code (Anthropic) | Coding agent: architecture, simulation, renderer, UI, tests, bots, docs. It worked as a lead agent plus parallel builder, tester and reviewer subagents. | Anthropic subscription | Dec 2026 - Jan 2027 |
| Claude (research subagent) | Researched prior art, Workers AI limits, in-browser TTS/LLM options and licences (research/findings.md). | Anthropic subscription | 2026-12-11 |

## In the game (running live)

| Tier | Tool / model | What it does | Licence / cost |
|---|---|---|---|
| A (remote) | Cloudflare Workers AI through our own Worker (server/worker.ts). Models are tried in order: gemma-4-26b-a4b-it, granite-4.0-h-micro, llama-3.1-8b-instruct-fast. | Writes radio segments about the player's real actions (including the respray garage visit, the fame tier-up shout-out and the closing monologue of the night, written from the night's recap facts), generates gigs (harder and better paying as the player's fame tier rises), voices NPC replies. There is a hard daily cap and per-session limits. | Workers AI free allocation (10k neurons/day) |
| B (browser) | Planned: WebLLM small model, opt-in | Same jobs as Tier A, on the player's GPU | Apache-2.0 |
| C (template) | Our own grammar and template engine (src/ai/templates) | Always-on fallback, so the game is fully playable offline and free. It also writes the respray, fame tier-up and closing-monologue segments, and scales gig difficulty and pay by fame tier. | Ours |
| Voice | Kokoro-82M (onnx-community/Kokoro-82M-v1.0-ONNX) through kokoro-js, in the browser. The fallback is the browser's speechSynthesis. | Radio host, callers, news and ad voices | Apache-2.0. Note: the phonemizer uses espeak-ng (GPL upstream). |

## Assets
- City geometry, cars, props and textures are generated procedurally in code. There are no third-party art assets.
- Music and SFX are synthesised live with the Web Audio API in code. There are no sampled tracks.

## Progression (fame, respray, the night recap)
- Fame, the respray rules and the recap card data are plain deterministic code (src/game/fame.ts, src/sim/respray.ts, src/game/recap.ts). No model decides a number: the models only write words from facts the game hands them.
- Every new AI output is validated like the rest: the closing monologue must be 2-4 lines and a tier-up shout-out at most 3 (src/ai/validate.ts), both go through the same schema and content filter, and the template tier always has an answer.
- The recap card quotes are lines that really went on air, picked by salience. The PNG is drawn by our own canvas code (src/ui/recapCanvas.ts); there is no screenshot library.
