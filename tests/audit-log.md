# Test and audit log

Each entry lists the date, what was run, the result, the root cause of any failure, and the fix.

## 2026-12-11: setup
- Toolchain: Node 22.23.5, pnpm 12.6.0, Vite 8.3.8, TypeScript 5.9.3, Vitest 5.1.0, Playwright 1.65.2.
- Every package was reused from the local pnpm store. Nothing new was downloaded except kokoro-js and its dependencies.

## 2026-12-12: first integration (loop 1)
- `pnpm typecheck`: clean.
- `pnpm test`: 19 files, 204 tests passed (32 s), including the bot soak. The 8 random-driver seeds ran 15k ticks each with no NaN and 1.7-2.5 km driven per seed. The chaos/police bot ends every chase. The gig bot completed all 6 gig types. The sim costs 0.12-0.71 ms per tick.
- `pnpm build`: ok. Kokoro is split into a lazy 2.2 MB chunk.
- `pnpm test:e2e`: 1 passed (2.0 min under SwiftShader). Boot, drive, contract board and gig start all work with no console errors.

### Reviewer audit (Opus): rubric Gameplay 6, Use of AI 6, Tech 5, Architecture 8
Root causes and the planned fix for each:
- P0: Kokoro synthesis runs on the main thread, which hitches the frame for 0.5-3 s per line. Move it to a Web Worker.
- P0: Kokoro synthesis has no timeout, so the radio can stall forever. Race it against a timeout and fall back to the browser voice.
- P0: judges only ever hear template AI. Deploy the Worker (blocked: needs the user's Cloudflare account). Make the live/offline tier visible meanwhile.
- P0: README missing. Fixed (README.md).
- P1: `gig_step` semantics differ between the real and fake sims. The toast shows "STEP 3/2".
- P1: there is no abandon-gig control.
- P1: the HUD says "Done" while the smash/getaway extra goal is still pending.
- P1: changing the voice setting leaks a whole Kokoro model.
- P1: the radio keeps talking while paused.
- P1: lines from a skipped segment can still play.
- P1: literal em/en dashes appear in the validator regex and tests.
- P1: the Worker accepts a client-supplied persona. Look personas up on the server.
- P1: the rate limit of 8/min is too tight.
- P1: requests with no Origin header pass CORS.
