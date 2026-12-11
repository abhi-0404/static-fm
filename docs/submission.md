# Submission pack: STATIC FM

Deadline: 31 Jan 2027, 23:59 CET (22:59 UTC). Target: submit by 30 Jan (one day buffer). Editing is allowed until the deadline.

## Form fields

| Field | Value |
|---|---|
| Team name | Abhishek Kumar (solo) |
| Project name | STATIC FM |
| Short description | A low-poly neon city sandbox where the late-night radio station is talking about you: every crash, chase and gig becomes a live, AI-written broadcast. |
| PDF presentation | demo/STATIC-FM-deck.pdf |
| Demo video | TODO: YouTube link (unlisted or public) |
| Playable build | TODO: web link after deploy |
| GitHub repo | TODO: public repo URL |

### Long description
STATIC FM is a browser game set in Port Halcyon, an original neon coastal city at night. Take a car, take a gig, cause a little chaos and lose the cops while STATIC FM 88.8 stays on air. Its host, callers, news desk and fake sponsors react to what you actually did, on the street where you did it. They name the hydrant you flattened, rib you about the air you caught off the pier, and call back to your earlier antics later in the night.

The AI is the gameplay, not a chat window bolted on:
- **A radio director.** It turns real sim events into scored, merged "beats". A model writes each segment using only those facts, and Kokoro TTS voices it in the browser.
- **Four characters with memory.** Their replies can trigger real game verbs.
- **Generated gigs.** Missions are validated against the real city before they are offered.
- **Progression tied to the broadcast:**
  - Fame rises each time the station talks about you, and unlocks bigger gigs.
  - The Spritz & Shine respray garage clears your heat.
  - At sunrise, the night recap card collects your best aired quotes and the DJ's sign-off.

Every AI answer is checked with schemas before it is used, and there are three tiers:
1. a capped Cloudflare Worker proxy to Workers AI;
2. a browser tier;
3. a template engine that always works.

So the game is fully playable offline, and no answer from any tier can break it.

## Go-live checklist
These steps publish things under your accounts, so each one waits for your go-ahead.
1. **GitHub repo:** create a public repo and push `master`. Check first: no keys in the repo, and the README lists every tool and model (AI_LEDGER.md).
2. **AI proxy (Cloudflare Worker):** follow server/README.md "Deploy". Set `ALLOWED_ORIGIN` to the game URL and keep `DAILY_CALL_CAP`.
3. **Web build:** build with `VITE_AI_URL=<worker url>`, then host `dist/` as static files (Cloudflare Pages, GitHub Pages or itch.io HTML5).
   - Smoke test the live link in a fresh browser profile: it should play with the AI and also with the Worker down (template tier).
4. **README:** add the play link and the video link.
5. **Video:** record using demo/video-script.md (up to 5 min), then upload it to YouTube.
6. **Deck:** export demo/STATIC-FM-deck.pdf.
7. **Fill in the form.** Then play the live link once more as a judge would.
