# STATIC FM: video script (4:30)

Target: one video, 4:30, 1920x1080. Section A (0:00-2:30) is the trailer and gameplay. Section B (2:30-4:30) is how it was built. The judges score Gameplay, Use of AI, Technical execution and Architecture/code, so each section is written to hit those four.

Assets: clips are in `demo/footage/` (silent, 17-30 s each), stills in `demo/screenshots/`. The clips are a guide and b-roll. For the final cut, re-record the key scenes with sound (see "How to record" at the end).

## Rules for the voiceover (honesty)

Say only what is in the code today.

- Two tiers are live: Tier C (our template and grammar engine, always on) and Tier A (a Cloudflare Worker that calls Workers AI). The Worker code and its tests exist and run against `pnpm mock-ai`, but it is not deployed yet. Unless you deploy it before recording, do not say "the Worker is live". Say "the Worker is built and tested; the game runs fully on the template tier without it".
- Tier B (an in-browser LLM) is reserved and not implemented. Say "planned", or leave it out. Do not show it as working.
- Every radio badge in the stills and clips says TEMPLATE. That is correct. A CLOUD AI badge appears only when the Worker or the mock answers. If you record against the mock, do not call it Workers AI.
- Kokoro voices are real (Kokoro-82M in a Web Worker, with the browser's speech synthesis as fallback). The stills and clips are silent, so the voice is only in your own recording.
- Numbers you may quote (from `tests/audit-log.md`, `docs/HANDOFF.md`): 301 unit tests in 28 files, 4 end-to-end tests, bot soak runs (random driver 8 seeds x 15k ticks, chaos bot, gig bot for every gig type); real-GPU run on Intel integrated graphics at 1080p: high 59.3 fps average (p95 frame 16.8 ms), low 59.7 fps, medium 52.9 fps with one 788 ms hitch; simulation cost 0.12 to 0.71 ms per tick; Kokoro is a lazy 2.2 MB chunk.
- Say "fame" is slow to build at first; do not promise a Legend run in the demo. Tiers are 0 / 15 / 60 / 140 / 280 points: Who?, Local Rumour, Caller Favourite, Front Page, Port Halcyon Legend.

## Section A: trailer and gameplay (0:00-2:30)

Clip in/out points are approximate (seconds inside the clip). Scrub and trim by eye.

| # | Time | Visual | On-screen text | Voiceover |
|---|---|---|---|---|
| A1 | 0:00-0:06 | `footage/09-broll-night-city.webm`, 0-6 s | (none, then the logo at 0:05) | "Every game has a soundtrack. This one has a radio station that is watching you." |
| A2 | 0:06-0:16 | `screenshots/01-title-screen.png` (slow push-in), then `footage/01-title.webm`, 0-10 s | STATIC FM. THE CITY NEVER STOPS TALKING | "STATIC FM is a low-poly crime sandbox in Port Halcyon. You take gigs, run the lights and outrun the law. The radio is listening, and it has opinions about what you just did." |
| A3 | 0:16-0:28 | `screenshots/02-first-drive-onboarding.png` (3 s), then `footage/02-cruise-radio.webm`, 0-9 s | Press E. Take the wheel. | "You start on foot next to a red car, a radio tower and an intern called Pip. Get in, and the station goes on air." |
| A4 | 0:28-0:46 | `footage/02-cruise-radio.webm`, 9-26 s, then `screenshots/04-radio-line-about-you.png` | Dusty Velour, host. Four voices: host, news, ads, traffic | "Four voices run the station: Dusty the host, Priya on the news, Chip with the ads, Skip on traffic. They do not read from a script. Each line is built from an event that really happened in the simulation: that jump, that red light, that car you just launched like a champagne cork." |
| A5 | 0:46-1:10 | `footage/03-chase.webm`, 0-24 s, cut to `screenshots/05-chase-wanted-stars.png` and `06-radio-chase-reaction.png` | WANTED. The cops are real agents | "Cause trouble and the police come for you. They use the same pathfinding as our test bots, they box you in, and when it ends the station already has the story. Busted, escaped, it goes on air." |
| A6 | 1:10-1:35 | `screenshots/07-contract-board.png` (4 s), `footage/04-gig.webm`, 0-18 s, `screenshots/08-gig-active-minimap-route.png` | G opens the contract board. 19 gig templates | "Press G for the contract board. Gigs are generated, validated against the real map, and they get harder and better paid as your fame grows. The route shows on the minimap, and the radio comments on how you do." |
| A7 | 1:35-1:55 | `footage/05-npc-chat.webm`, 0-17 s, `screenshots/09-npc-conversation.png` | T to talk. Every reply shows its tier and the action it triggered | "Four characters you can talk to. Type anything, or tap a quick reply. Replies come back with a badge that says which AI tier wrote them, and when a character offers a gig or tips off the cops, that is a real game action. The game decides if the action is allowed, not the model." |
| A8 | 1:55-2:12 | `screenshots/10-garage-on-minimap.png`, `footage/06-respray-garage.webm`, 4-18 s, `screenshots/11-respray-fresh-paint.png` | Spritz & Shine Respray: $150 per star. Roll in slowly | "Too hot? Roll slowly into the Spritz & Shine garage with the cash and no cop nearby: new paint, a repaired car and the heat is gone. The radio notices that too." |
| A9 | 2:12-2:30 | `footage/07-fame-and-recap.webm`, 6-20 s (fame toast at about 8 s, recap card at about 13 s), then `screenshots/13-night-recap-card.png` and `14-recap-saved-card.png` | FAME: LOCAL RUMOUR. YOUR NIGHT ON STATIC FM | "Everything the station says about you builds your fame, five tiers from Who? to Port Halcyon Legend. At the end of the night Dusty signs off with the best lines that really aired, and the game draws you a card you can save and share." |

Hard cut to a title card at 2:30: "How we built it".

## Section B: how we built it (2:30-4:30)

For the slides, use plain screenshots of the repo files named below plus the mermaid diagram from `docs/architecture.md` (open it on GitHub, where it renders). Keep a dark theme to match the game.

| # | Time | Visual | On-screen text | Voiceover |
|---|---|---|---|---|
| B1 | 2:30-2:50 | Diagram from `docs/architecture.md` ("Data flow"), animate left to right: input, sim, events, radio director, router, station, voice | Facts flow one way. The sim is pure TypeScript | "The core rule: facts flow one way. The simulation is pure, deterministic TypeScript with no DOM and no three.js, running a fixed 60 hertz. It emits typed events. The radio director, the NPCs and the gig director consume them. They can only act back through a few verbs that the sim validates." |
| B2 | 2:50-3:15 | Slide with three boxes: Tier A Worker, Tier B browser LLM (greyed, "planned"), Tier C templates. Over it, a short screen capture of `src/ai/router.ts` | A: Workers AI via our Worker. B: planned. C: templates, always on | "The AI is tiered. Tier A is a Cloudflare Worker that calls Workers AI and tries gemma, granite and llama in order. It keeps prompts and personas on the server, with a daily budget and rate limits. Tier B, a model in the browser, is reserved for later. Tier C is our own grammar engine with hundreds of fragments, so the game is fully playable offline and free. The router never throws: if a tier is slow or wrong, the next one answers." |
| B3 | 3:15-3:35 | Split: `src/ai/validate.ts` and a test name list from `tests/unit` (router fallback tests), plus one game still with the TEMPLATE badge (`screenshots/09-npc-conversation.png`) | Models only see facts. Every answer is validated | "Models only see facts we hand them, and they answer in JSON. Every answer goes through Zod schemas and semantic checks: does that landmark exist, is the gig possible, is it the right length and clean. Nothing the model says can change a number. Fame, cash and heat are plain code. A bad answer falls through to the next tier, and the template tier always has one." |
| B4 | 3:35-3:50 | `screenshots/01-title-screen.png` zoom on the VOICE and AI settings, then the Network tab showing the lazy Kokoro chunk (record in the browser dev tools) | Kokoro-82M in a Web Worker. Lazy 2.2 MB chunk | "The voices are Kokoro, an 82 million parameter text to speech model, running in the browser inside a Web Worker so it never blocks the frame. It is a lazy 2.2 megabyte chunk, with the browser's own speech as the fallback. The station has voice even with no network." |
| B5 | 3:50-4:05 | Screenshot of the tables in `AI_LEDGER.md` (pipeline and in-game) | The AI ledger | "Here is the AI ledger. To build the game: Claude Code, working as a lead agent with parallel builder, tester and reviewer subagents, plus a research subagent. In the game: Workers AI models through our Worker, Kokoro for voices, and our template engine. Art is procedural code, and music and effects are synthesised live with Web Audio. No third-party assets." |
| B6 | 4:05-4:15 | Terminal recordings: `pnpm test` summary (28 files, 301 passed), `pnpm test:bots`, `pnpm test:e2e` (4 passed) | 301 unit tests. 4 end-to-end tests. Bots that play the game | "301 unit tests, four end-to-end tests in a real browser that fail on any console error, and bots that play the game: a random driver, a chaos bot that rams cops and checks every chase ends, and a gig bot that finishes every gig type." |
| B7 | 4:15-4:25 | Table from `tests/audit-log.md` (real-GPU perf), plus `footage/08-broll-golden-hour.webm` behind it | 59 fps at 1080p on integrated graphics. 0.12 to 0.71 ms per sim tick | "On a laptop with integrated graphics, at 1080p, the game holds about 59 frames per second on high, with the simulation costing well under a millisecond per tick." |
| B8 | 4:25-4:30 | Logo card (`screenshots/01-title-screen.png`) with the play link and the repo | STATIC FM. Play it: (your URL). Code: (your repo) | "STATIC FM. The city never stops talking." |

Replace the placeholders in B8 with the real links. If the Worker is deployed before you record, change B2 to say Tier A is live and re-record one segment with the CLOUD AI badge showing.

## How to record

Use this for the final gameplay with sound (the Playwright clips have no audio and are compressed).

### Setup

1. Free memory: close other browsers and apps.
2. Terminal 1: `pnpm dev` (serves http://localhost:5173).
3. Optional, for CLOUD AI badges: terminal 2: `pnpm mock-ai` (a local stand-in on port 8787, not the real Worker). Load the game with `?ai=http://localhost:8787` and set AI to ONLINE on the title screen. Skip this if you want to show the real template tier only.
4. Use Chrome. In Windows Settings, System, Display, Graphics, set Chrome to "High performance" so it uses the discrete GPU if you have one. Press F11 for full screen.
5. Capture with OBS (Display Capture or Window Capture of Chrome, 1920x1080, 60 fps, plus Desktop Audio) or the Xbox Game Bar (Win+Alt+R starts and stops, saved under Videos\Captures). Record desktop audio only, with your microphone off: add the voiceover afterwards from the script.
6. Settings on the title screen: Voice AUTO or KOKORO (the model downloads once, about the first minute, then is cached, so it needs internet the first time and a warm-up run before you record), Quality HIGH, Music about the middle. Press Enter to start; this also unlocks the browser's audio.
7. Do not use `?test=1`: it removes the title screen and turns the voice off.

### Keys

W A S D or arrows drive. Space is the handbrake. E gets in or out of a car. T talks to a nearby character. G opens the contract board. R skips the current radio line. M mutes the music. F3 shows the debug overlay. Esc pauses; the pause menu has "Sign off for the night" (it needs a second click to confirm).

### URLs and steps per shot

| Shot | URL | What to do |
|---|---|---|
| A1, A9 b-roll (night) | `http://localhost:5173/?seed=1234&clock=0.45` | Cruise the avenues at night. Stay in the lit downtown streets for neon. |
| A1 alternative (golden hour) | `http://localhost:5173/?seed=7&clock=0` | A different sky; `clock` starts the day-night clock (0 is golden hour, 0.4 deep night, 0.88 day). |
| A2 title | `http://localhost:5173/?seed=42&clock=0.4` | Wait on the title screen about 8 s so the attract-mode car drives in the background. Then press Enter. |
| A3 first drive | same | Walk to the red car, press E. Leave the intro radio line on screen for a few seconds. |
| A4 radio about you | same | Drive fast, run a red light, take a ramp or jump a kerb at speed. Dusty comments within a few seconds. Press R if a line is stale. |
| A5 chase | same | Ram a patrol car (or hit a lot of props at speed) to get stars, then run. Cops arrive with lights. A bust or an escape produces the radio reaction. |
| A6 gig | same | Press G, pick a gig, press Enter, follow the marker and the minimap route to the end. |
| A7 NPC | same | Drive to the burger shack (Saffron Delgado, a fixer), the skate park (Jinx Calloway, a street racer), police HQ (Sergeant Barnaby Quist) or the radio tower (Pip Ostrander, an intern; the spawn point is next to him). When the prompt "T Talk to ..." shows, press T and tap a quick reply. |
| A8 respray | same | Get at least 1 star and have at least $150 per star. Find the Spritz & Shine Respray sign on Tumbleweed Street in Gleam Central (it is on the minimap). Roll in slowly (under about 18 km/h) with no cop within 25 m. A FRESH PAINT toast confirms. |
| A9 fame and recap | `http://localhost:5173/?seed=42&clock=0.4&night=240` | `night` is the night length in seconds (default 720). Play a gig and a chase, wait for the FAME toast, then let the night end or use Esc, "Sign off for the night", and confirm. On the recap card press SAVE CARD for the PNG. |
| B4 Kokoro | `http://localhost:5173/` | Open dev tools, Network, filter "kokoro" while the model loads on first play; show the 2.2 MB chunk. |
| B6 tests | terminal | `pnpm test`, `pnpm test:bots`, `pnpm test:e2e` (the e2e needs a free port and about 35 s). |

Tips that save a retake: avoid ramming the same patrol car for a long time (a very damaged car throws large grey smoke blocks that can cover the car and the HUD); keep the HUD in frame; one take per beat is enough, because the cut points are on radio lines and toasts.

To regenerate the silent clips and stills, see `demo/README.md`.
