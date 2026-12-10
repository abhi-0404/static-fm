# STATIC FM research findings (2026-12-11)

Compiled by the research pass. Items marked UNVERIFIED come from secondary sources or memory. Re-check before relying on them.

## 1. Prior art
- RoadCaster (Devpost): a 3D driving game with live commentary on collisions and near-misses, voiced by local TTS. It is the closest match to our idea. https://devpost.com/software/roadcaster
- RAIDIO (itch.io): AI host banter plus TTS between music tracks. https://elushis.itch.io/raidio
- Microsoft, "Adding AI personality to browser games": https://techcommunity.microsoft.com/blog/azuredevcommunityblog/adding-ai-personality-to-browser-games/4490892
  - The game must work without AI, and the game loop never waits on it.
  - Use one fixed persona and one prompt per event type.
  - Keep lines to 1-2 sentences and call the AI only on significant events.
  - Have template fallbacks.
- Gemini boombox AI DJ: https://dev.to/googleai/i-built-an-infinite-90s-boombox-with-gemini-lyria-and-it-has-an-ai-dj-3jh8
- IJCAI 2026 low-latency commentary demo: generate the next line while the current one plays. https://www.ijcai.org/proceedings/2026/972
- Vaudeville reviewed poorly because of execution and the limits of its AI. Suck Up! was praised for its witty NPC reactions.
- Schema-governed generation with repair and engine admission gives reliable playable content (MDPI Systems 14(2):175, 2026). This supports our Zod-validated gigs.

What made the good ones good:
1. The output is short and stays in the fiction (barks, DJ lines, headlines), not an open text box.
2. Lines react to specific, real state, for example "third bus you flipped on Harlow Street".
3. Queued lines and stingers hide latency, so the world never waits.
4. The game is complete without AI.
5. There is one strong persona with catchphrases.
6. NPC memory is stored as structured facts, not chat logs.

Clichés to avoid:
- A generic chatbot NPC behind a free text box.
- Waits of more than 2 s with nothing happening.
- Repetition (use a no-repeat shuffle).
- Hallucinated game facts (narrate only the facts passed in).
- Off-tone output (blocklist plus template fallback).
- Mispronounced names (keep a pronunciation dictionary).

## 2. Cloudflare Workers AI (Tier A)
- The free tier gives 10,000 neurons/day, resetting at 00:00 UTC. The paid plan ($5/month) charges $0.011 per 1k neurons above that.
- On the free plan a spent quota returns error 3036 (HTTP 429). Treat that as "budget spent" and switch clients to Tier C.
- Other errors:
  - 3040 (429): out of capacity, so retry with backoff.
  - 5035 (403): the model needs the paid plan.
  - 5028 (410): the model is deprecated.
- The model catalog is churning: llama-3.2-3b and melotts were deprecated on 20 Nov 2026.
  - Keep the model ID in an env var and keep an ordered fallback list.
  - Probe each model before relying on it.
  - Candidates: `@cf/google/gemma-4-26b-a4b-it` (the recommended general model), granite-4.0-h-micro (very cheap), llama-3.1-8b-instruct-fast.
- Estimated budget:
  - About 1.5-6 neurons per DJ line, so 1,700-7,000 lines/day.
  - About 25 neurons per generated mission.
- Server TTS (aura) costs about 200-400 neurons per line, which is not viable. Generate voices in the browser or pre-bake them.
- Cap design: on the paid plan, a global SQLite Durable Object counter plus a per-session token bucket. Also:
  - Cache responses by event-signature hash.
  - The client sends structured events only.
  - The server owns the prompts and clamps max_tokens.
  - Lock CORS to the game origin.

## 3. In-browser AI
- kokoro-js 1.2.1 (Apache-2.0):
  - Depends on @huggingface/transformers ^3.5.1.
  - Model: onnx-community/Kokoro-82M-v1.0-ONNX. Use q8 on WASM (about 88 MB, UNVERIFIED) or fp32 on WebGPU (about 320 MB).
  - Speed on WASM is roughly real time.
  - Best voices: af_heart (A), af_bella (A-), bf_emma (B-). The male voices are weaker.
  - Caveat: the phonemizer wraps espeak-ng, which is GPL upstream. Note this in the README.
- WebLLM 0.2.89 needs WebGPU. Approximate VRAM:
  - SmolLM2-360M: 376 MB
  - Qwen2.5-0.5B: 945 MB
  - Llama-3.2-1B: 879 MB
  - Qwen2.5-1.5B: 1,630 MB
  - Make it opt-in with a size warning.

## 4. three.js + Rapier
- Versions as of 2026-12-11:

  | Package | Version |
  |---|---|
  | three | 0.187.0 |
  | @dimforge/rapier3d-compat | 0.21.0 |
  | vite | 8.4.2 |
  | typescript | 7.0.2 (a new major, so we use 5.x for stability) |
  | zod | 4.6.7 |
  | @playwright/test | 1.66.0 |

- Rapier's DynamicRayCastVehicleController works but is thinly documented.
  - Time-box tuning to 2-3 days.
  - Fallback: a custom arcade model (one body, forward force, lateral friction cancel, visual suspension).
- Run a fixed 60 Hz step with an accumulator and use a seeded PRNG in the sim.
- City performance:
  - Build in about 64 m chunks, with static geometry merged per chunk and one vertex-colour material.
  - Use InstancedMesh for props.
  - Budget: under 300 draw calls and under 500k triangles.
  - Cap the pixel ratio at 1.5, use fog, and use cheap or blob shadows.

## 5. Asset licences
- ACE-Step 1.5 (MIT) for music: 4 GB VRAM is borderline. Never prompt with artist names, and keep prompts in the repo.
- Images:
  - FLUX.1 schnell is Apache-2.0.
  - FLUX.1 dev is non-commercial, so never use it.
  - Preferred: procedural low-poly art plus canvas-generated signs.
- Kenney and Quaternius packs are CC0.
- Bake fixed voice lines offline with Kokoro and ship them with a manifest.

## 6. Testing
- Headless WebGL in Playwright needs SwiftShader: `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`.
- Expose `window.__game` behind `?test=1&seed=N`, step the sim directly, and assert on state rather than pixels.
- Keep the sim free of three.js so Vitest can run thousands of ticks in Node.
- Seeded bots:
  - A random driver to catch NaNs.
  - A crime-and-flee bot to check heat.
  - A mission bot that completes every gig.
- Fuzz the mission validator with malformed and injection JSON, and check that bad input falls back to templates.

## Recommendations
- Tier C first. It is the default and gets tested first.
- Then Tier A behind a Worker with a cap.
- Live Kokoro is lazy-loaded with subtitles always on.
- Tier B (WebLLM) is optional.

## Top risks
1. Workers AI model churn. Mitigations: model ID in env, a fallback list, a health probe, and auto-fallback to Tier C.
2. The free quota runs out. Mitigations: caching, per-session limits, and no server TTS.
3. Kokoro is too heavy for some machines. Mitigations: baked lines by default and lazy live TTS.
4. Vehicle tuning or iGPU FPS eats the schedule. Mitigations: an arcade fallback and a perf budget.
5. A licence or originality challenge. Mitigations: permissive assets only, AI_LEDGER.md, and original names and fiction.
