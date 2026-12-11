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

## 2026-12-12: fix loop 1 verification
- Fixes landed for every P0 and P1 item except the Worker deploy, which is blocked on a Cloudflare account. See the commits 18f14a0 and adbb2af.
- `pnpm lint` (tsc + dash check): clean.
- `pnpm test`: 23 files, 264 tests passed.
- `pnpm build`: ok. The Kokoro worker is a separate 2.2 MB chunk.
- `pnpm test:e2e`: 2 passed (34 s). The checks cover:
  - Gig step toasts never exceed the step total.
  - Abandoning a gig works from both the board and the pause menu.
  - The camera is never inside a building after a teleport.
  - Test mode never persists settings.
- Real-GPU perf (scripts/perf.mjs, headed Chromium, Intel integrated graphics, 1920x1080, about 17 s of driving):

  | Quality | Avg fps | p95 frame | Max frame |
  |---|---|---|---|
  | high | 59.3 | 16.8 ms | 67 ms |
  | medium | 52.9 | 16.9 ms | one 788 ms hitch (probably a first-use shader compile) |
  | low | 59.7 | 16.8 ms | 33 ms |

- Note: rAF is throttled when the window is occluded. perf.mjs disables backgrounding so the numbers stay valid with the screen off.
