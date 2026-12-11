# STATIC FM demo media

Everything for the hackathon video lives here. The video itself is not in the repo: the editor cuts it from the footage, and the final gameplay is re-recorded with sound (see `video-script.md`, section "How to record").

| Path | What it is |
|---|---|
| `screenshots/` | 14 PNGs, 1920x1080 (except #14, the card the game draws itself, 1600x900) |
| `footage/` | 9 short silent clips, 1920x1080 webm, named by beat |
| `video-script.md` | Shot-by-shot script for a 4:30 video, plus how to record the final gameplay with audio |
| `screenshots/_candidates/` | Extra frames of the same moments (the chase camera is sometimes blocked by a palm trunk). Safe to delete. |

## Screenshots

| File | Shows |
|---|---|
| `01-title-screen.png` | Title screen over the attract-mode drive (autopilot car, night) |
| `02-first-drive-onboarding.png` | First seconds of real play: objective tracker, key prompts, the intro radio line |
| `03-night-drive-neon.png` | Cruising downtown at night, neon towers, speedometer, minimap, radio panel |
| `04-radio-line-about-you.png` | Dusty Velour reacting to a real big-air jump ("launched a car like a champagne cork") |
| `05-chase-wanted-stars.png` | A real chase: wanted stars, patrol car with lights next to the player |
| `06-radio-chase-reaction.png` | BOOKED stamp after a bust, with the station already joking about it |
| `07-contract-board.png` | Contract board with three gigs (type, giver, payout, AI-source badge) |
| `08-gig-active-minimap-route.png` | Gig in progress: step HUD, distance and timer, target marker, route on the minimap |
| `09-npc-conversation.png` | Talking to Jinx Calloway with quick replies; each reply shows its tier badge and the game verb it triggered |
| `10-garage-on-minimap.png` | Wanted, with the Spritz & Shine Respray garage marked on the minimap and its sign ahead |
| `11-respray-fresh-paint.png` | FRESH PAINT toast, cash drop, new colour, "LOST THEM" escape toast |
| `12-fame-tier-up.png` | "FAME: LOCAL RUMOUR" toast, fame bar in the HUD, a chase in progress |
| `13-night-recap-card.png` | "YOUR NIGHT ON STATIC FM" card with the stats of that run, best aired quotes and the sign-off |
| `14-recap-saved-card.png` | The PNG the game draws itself when you press SAVE CARD (1600x900) |

Every badge you see on the radio panel says TEMPLATE: the captures run on the always-on template tier, so they need no network and no key. They are honest about that. A CLOUD AI badge only appears when the Worker (or the local mock) answers.

## Footage

| Clip | Beat |
|---|---|
| `01-title.webm` | Title screen and attract mode, press Enter, first minute with real keyboard input |
| `02-cruise-radio.webm` | Night cruise, then the station talks about what just happened |
| `03-chase.webm` | Ram a patrol car, get wanted, run; the radio reacts |
| `04-gig.webm` | Contract board, pick the shortest gig, drive it to the end |
| `05-npc-chat.webm` | Drive to a named character, press T, two quick replies |
| `06-respray-garage.webm` | Roll into the garage while wanted: repaint, repair, heat gone |
| `07-fame-and-recap.webm` | Fame tier-up toast during a chase, then sign-off and the recap card |
| `08-broll-golden-hour.webm` | B-roll, seed 7, golden hour |
| `09-broll-night-city.webm` | B-roll, seed 1234, deep night |

Playwright video has no audio and is compressed for review, so treat these as an edit guide and for b-roll. The final video should use an OBS recording of the real game with sound.

## How the capture works

`scripts/capture-demo.mjs` runs the game with `?test=1` in headed Chromium on the real GPU. An in-page driver feeds the game's own `Autopilot` (the one the bots and the title-screen attract mode use) into the sim in real time, so the cars really drive, the cops really chase, and the radio, fame and recap react to real events. Where a scene takes a shortcut it is named in the script:

- `chase`, `night`, `respray`: the first part (finding a cop to ram, warming up the station) is fast-forwarded and not drawn; the clip starts when real time starts.
- `respray`: heat is set to 3 stars with the same `setHeat` verb NPCs use, cash is topped up, and patrol cars are removed while the car rolls in (the garage refuses to work with a cop within 25 m). Everything after that is the real garage code.
- `chase` and `night`: the player car's damage is reset to 0 for the camera, because a badly damaged car trails large opaque smoke blocks that cover the car and the HUD in a still.
- `night`: the fame tier comes from real aired lines. If it does not come in time, the script emits a busted-chase event and some big air on the sim bus and says so in its notes.

## Regenerate

Needs a dev server on port 5180 and the Playwright Chromium that is already installed.

```
pnpm vite --port 5180 --strictPort
node scripts/capture-demo.mjs                              # everything: screenshots and footage (about 15 minutes)
node scripts/capture-demo.mjs --mode shots                 # screenshots only
node scripts/capture-demo.mjs --mode footage               # footage only
node scripts/capture-demo.mjs --only chase,night           # some scenes: title, cruise, chase, gig, npc, respray, night, broll
node scripts/capture-demo.mjs http://localhost:5173 --out demo
```

Set `DEBUG=1` for extra progress lines. Scenes need about 1 GB of free memory; close other browsers first. Stop the dev server when you are done.

Outputs are not deterministic: the radio airs on a real-time clock, so which line is on screen differs from run to run. The script writes several candidate frames for the shots where the camera can be blocked (`screenshots/_candidates/`); the numbered files in `screenshots/` are the chosen ones. To pick a different frame, copy it over the numbered file.

Trimming uses the ffmpeg binary that Playwright installs (override with the `FFMPEG` environment variable). If it is missing, clips are left untrimmed and the notes at the end say where each one should start.
