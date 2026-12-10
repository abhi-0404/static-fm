// Local stand-in for the Cloudflare Worker. Zero dependencies: node server/mock-server.mjs
//
//   POST /api/radio | /api/gig | /api/npc   plausible, varied JSON after 300-1200 ms
//   GET  /api/health
//
// Fault injection (comma list, each fires at random about 1 in 5 calls):
//   MOCK_FAULTS=rate,malformed,slow,budget node server/mock-server.mjs
//     rate       HTTP 429 {"error":"rate_limited"}
//     malformed  HTTP 200 with JSON that fails the game's schemas
//     slow       answers after 6 s (longer than the client timeout)
//     budget     HTTP 429 {"error":"budget_spent"}
// Port: PORT (default 8787). CORS is "*".

import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 8787);
const FAULTS = new Set((process.env.MOCK_FAULTS ?? '').split(',').map((s) => s.trim()).filter(Boolean));
const MAX_BODY = 16 * 1024;

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HOST = 'Dusty Velour';
const OPENERS = [
  'Folks, I have a note in my hand and it says: ',
  'You heard it here first, because nobody else would say it: ',
  'Late-breaking from my window: ',
  'I would be surprised, but ',
];
const CLOSERS = [
  'Static FM, eighty-eight point eight. We are not responsible for what you do next.',
  'Stay tuned. Something is about to happen, and I will be sarcastic about it.',
  'That was the sound of a city holding its breath.',
];
const CALLERS = ['Gus from the Gutter Mill', 'Mildred, 84, Harbor View', 'Fingers McAllister', 'Brenda of Brenda\'s Bait'];
const BRANDS = ['Moonbeam Mattresses', 'Mr. Pilchard\'s Fish Pudding', 'Gullwing Gum', 'Salty\'s Car Wash'];

function radio(req) {
  const f = req.facts ?? {};
  const beat = (f.beats ?? [])[0] ?? `${f.playerAlias ?? 'someone'} is cruising ${f.street ?? 'town'}`;
  switch (req.kind) {
    case 'caller':
      return { kind: 'caller', lines: [
        { speaker: pick(CALLERS), voice: 'caller', text: `Dusty, I saw it myself: ${beat}. My cat has not blinked since.` },
        { speaker: HOST, voice: 'host', text: 'Thank you, caller. That is the most honest eyewitness testimony I have had all night.' },
      ] };
    case 'news':
      return { kind: 'news', lines: [
        { speaker: 'Priya Monday', voice: 'news', text: `Breaking on STATIC FM: ${beat}. Police call it "ongoing".` },
        { speaker: 'Priya Monday', voice: 'news', text: 'The mayor\'s office says it is aware, and declined to say of what.' },
      ] };
    case 'ad':
      return { kind: 'ad', lines: [
        { speaker: 'Chip Halloran', voice: 'ad', text: `${pick(BRANDS)}: now with ten percent more ${f.district ?? 'harbor'}. Visit us on ${f.street ?? 'Main Street'}.` },
        { speaker: 'Chip Halloran', voice: 'ad', text: 'Not liable for naps, dreams, or hydrants.' },
      ] };
    case 'traffic':
      return { kind: 'traffic', lines: [
        { speaker: 'Skip Tanaka, Traffic', voice: 'news', text: `${f.street ?? 'Main Street'} is moving like a turtle that has seen things. Back to you, Dusty.` },
      ] };
    default:
      return { kind: 'dj', lines: [
        { speaker: HOST, voice: 'host', text: `${pick(OPENERS)}${beat}.` },
        { speaker: HOST, voice: 'host', text: pick(CLOSERS) },
      ] };
  }
}

function gig(req) {
  const w = req.world ?? { landmarks: [], givers: [] };
  const ids = w.landmarks.map((l) => l.id);
  const names = Object.fromEntries(w.landmarks.map((l) => [l.id, l.name]));
  const a = pick(ids);
  const b = pick(ids.filter((id) => id !== a).concat(a));
  const giver = (w.givers[0] ?? { name: 'Anonymous Client' }).name;
  const type = req.type ?? pick(['delivery', 'pickup', 'race', 'tour']);
  return {
    id: `mock-${Math.random().toString(36).slice(2, 8)}`,
    type,
    title: pick(['Rush Order', 'Quiet Favor', 'Night Errand', 'Hot Potato']),
    giver,
    brief: `Get from ${names[a]} to ${names[b]} and do not ask what is in the box. It is probably fine.`,
    steps: [
      { label: `Start at ${names[a]}`, at: a, timeLimit: 90 },
      { label: `Finish at ${names[b]}`, at: b, timeLimit: 120 },
    ],
    payout: 200 + 40 * Math.min(w.gigsDone ?? 0, 10),
    rules: type === 'smash' ? { smashTarget: { kind: 'hydrant', count: 4 } } : type === 'getaway' ? { loseHeatFrom: 2 } : {},
  };
}

function npc(req) {
  const says = String(req.playerSays ?? '').toLowerCase();
  const name = req.persona?.name ?? 'Stranger';
  const memory = (req.memory ?? []).slice(-1)[0]?.text;
  const hook = memory ? `${memory[0].toUpperCase()}${memory.slice(1)}. I remember. ` : '';
  if (/work|job|gig/.test(says)) return { text: `${hook}Work? Check the board, friend. ${name} always has something.`, mood: 'friendly', action: 'offer_gig', remember: 'Asked me for work' };
  if (/heat|cops|police|look/.test(says)) return { text: `${hook}I will see what I can do about the heat.`, mood: 'neutral', action: 'lower_heat' };
  if (/rate|discount|pay/.test(says)) return { text: `${hook}Fine, next job pays a little extra. Do not tell anyone.`, mood: 'amused', action: 'discount' };
  if (/rumou?r|know|heard|tip/.test(says)) return { text: `${hook}Word is a big payout is coming. Keep your tank full.`, mood: 'amused', action: 'tip_off' };
  return { text: `${hook}Nice night for it, huh?`, mood: 'friendly', action: 'none' };
}

const ROUTES = { radio, gig, npc };

function send(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, x-session-id',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function fault() {
  for (const f of FAULTS) if (Math.random() < 0.2) return f;
  return null;
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (req.method === 'OPTIONS') return send(res, 204, {});
  if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok: true, mock: true, faults: [...FAULTS] });
  const route = /^\/api\/(radio|gig|npc)$/.exec(url.pathname)?.[1];
  if (!route || req.method !== 'POST') return send(res, 404, { error: 'not_found' });

  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    return send(res, 400, { error: 'invalid_json' });
  }

  const f = fault();
  await sleep(f === 'slow' ? 6000 : 300 + Math.random() * 900);
  if (f === 'rate') return send(res, 429, { error: 'rate_limited' });
  if (f === 'budget') return send(res, 429, { error: 'budget_spent' });
  if (f === 'malformed') return send(res, 200, { oops: 'this is not what you asked for', lines: 'nope' });
  console.log(`[mock] ${route}${body.kind ? ` ${body.kind}` : ''}${f ? ` (fault: ${f})` : ''}`);
  send(res, 200, ROUTES[route](body));
}).listen(PORT, () => {
  console.log(`[mock] STATIC FM AI mock on http://localhost:${PORT}  faults: ${FAULTS.size ? [...FAULTS].join(',') : 'none'}`);
});
