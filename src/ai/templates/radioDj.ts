/** Dusty Velour, the late-night host of STATIC FM 88.8. Smooth, sarcastic, always on the player's side (mostly). */
import type { BeatKind } from '../types';

export const HOST_NAME = 'Dusty Velour';

/** Reactions per beat kind. Every pool keeps at least two lines that need only {alias}. */
export const DJ_REACT: Record<BeatKind, readonly string[]> = {
  busted: [
    'And that is a wrap on {alias}. Busted. Somewhere a judge just cleared their evening.',
    '{Alias} is now face to hood with the law on {street}. Take notes, kids: this is what "I can explain" sounds like.',
    'Cuffed on {street}! {Name}, you had a good run. Okay, a loud run. A long loud run.',
    'The cops got {alias}. The siren section of tonight\'s orchestra takes a bow.',
    'Busted after {seconds} seconds of chase. That is not a getaway, that is a long goodbye.',
    'If you can hear this, {name}, the radio in the back of that cruiser is tuned to me. Say hi to the nice officers.',
    'Another night, another {alias} in the back seat of a squad car on {street}. The upholstery is very supportive.',
  ],
  escaped: [
    '{Alias} just shook the cops on {street}. Those officers are now filing a report about a car that no longer exists.',
    'Gone! {Alias} vanished like a dentist at a karaoke night. The police are left with a siren and a dream.',
    'Heat cleared after {seconds} seconds of chase. I have seen faster paperwork, but never a faster exit.',
    'Somebody tell dispatch: {alias} is not on {street} anymore. Somebody tell {alias}: you are still on my radio.',
    'And just like that the sirens fade. {Alias} did it. Please remain calm, this is not a drill, it is an escape.',
    'Escape confirmed. {Alias} is now officially a rumor with a steering wheel.',
    'The chase is over and the cops are the ones who look out of breath. Beautiful stuff, {name}.',
  ],
  heat_up: [
    '{Alias} is at {heat} stars now. That is a hotel rating nobody wants.',
    'Heat level {heat} and climbing. At this point {alias} is basically the city\'s weather forecast.',
    'The police radio just got very chatty about {alias}. Heat is up to {heat}. They are really into it.',
    'More cops, more sirens, more {alias}. The heat meter says {heat}, and the meter does not lie.',
    'Word from the scanner: the law has noticed {alias}. They want a word. Several, actually, mostly "stop".',
    'The temperature just rose around {name}, and it is not the weather.',
  ],
  crash_cop: [
    'Did {alias} just introduce a police cruiser to the concept of momentum on {street}? {kmh} km/h says yes.',
    'That was a police car. That was a police car at {kmh} km/h. {Name}, the laws of physics will see you now.',
    '{Alias} ran into a cop on {street}. As a rule I do not recommend it. As a radio host I recommend it for ratings.',
    'Officers report a sudden "unscheduled meeting" with {alias}. The cruiser lost the debate.',
    'Insurance adjusters across Port Halcyon just felt a disturbance, and it was {alias} meeting a squad car.',
    'You do not bump into a cop, {name}. You bump into your future, and your future has a siren.',
  ],
  crash_car: [
    '{Alias} tapped a car at {kmh} km/h on {street}. "Tapped" is doing a lot of work in that sentence.',
    'Fender versus fender on {street}. {Alias} is the proud new owner of a very honest dent.',
    'Heard a crunch on {street}. Do not worry, it was just {alias} making friends the hard way.',
    'That is a {kmh} km/h exchange of insurance details, and nobody is exchanging anything but paint.',
    'Somebody parked on {street}, and {alias} reviewed that decision. Harshly.',
    'Another car, another crunch. {Name}, the road has lanes. I will draw a diagram for you.',
    'Car meets car on {street}. The car in the other lane is now what we call "a conversation starter".',
  ],
  crash_building: [
    '{Alias} found a building on {street} at {kmh} km/h. The building did not move. Respect to the building.',
    'There is now a {name}-shaped opinion on the side of a building on {street}. Architects are furious, plumbers are thrilled.',
    'Buildings: one. {Alias}: zero. The building did not even flinch, and that is the part that hurts.',
    'A hard stop on {street}, courtesy of a wall that has been there since before {alias} could drive. Which is, apparently, recently.',
    'The structural engineer in me says "ouch", the entertainer in me says "again".',
    '{Alias} just proved the buildings in {district} are very much real. Educational radio, folks.',
  ],
  crash_wall: [
    '{Alias} and a wall on {street}. The wall won. The wall always wins, it has had practice.',
    'Wall, meet face. Face, meet wall. {Name}, you are going to want to take that one slower.',
    'A {kmh} km/h argument with a wall. Plot twist: the wall was right.',
    'Heard the thump from here. Is {alias} okay? The wall seems fine, and honestly that matters more.',
    '{Alias} tested a wall on {street}. The wall passed. {Alias} is still being graded.',
  ],
  big_air: [
    '{Alias} just caught {seconds} seconds of air over {street}. Gravity is a loan, and gravity always collects.',
    'Airborne for {seconds} seconds! If cars were meant to fly they would come with a complimentary snack and a sense of regret.',
    'Hey, {name}, how is the weather up there? {seconds} seconds of hang time and I bet the view of {street} is lovely.',
    'That was no jump, that was a rumor about wings, and it lasted {seconds} seconds.',
    'Houston, we have a {name}. {Seconds} seconds above {street} and counting down to impact.',
    '{Alias} launched a car like a champagne cork. The landing, as always, is the part nobody rehearses.',
    'Big air on {street}. Somewhere, a seagull is rethinking its entire career.',
  ],
  props: [
    '{Alias} just took out {nthings} on {street}. Municipal budgets weep openly.',
    'That is the {nth} {thing} on {street} tonight. At this point it is not an accident, it is a lifestyle.',
    '{Nthings} gone in {seconds} seconds on {street}. The city has a name for that: "line item".',
    'If you are keeping score at home, and I am, {alias} has flattened {nthings}. The scoreboard is just a sad parking sign now.',
    'Reports of {nthings} getting a violent new career as confetti on {street}. {Name}, the street thanks you for nothing.',
    'Someone is out there collecting street furniture the hard way. {Name}, you have a type, and the type is "bolted down".',
    '{Alias} versus {nthings}. {Alias} wins. The city submits the bill to a very confused fax machine.',
    'The {nth} {thing} this evening on {street}. {Alias} is a one-person demolition crew with no permits.',
  ],
  near_miss: [
    '{Alias} threaded a needle on {street} at {kmh} km/h with centimeters to spare. The other driver is now a lifelong religious man.',
    'That close call on {street} was so close it had a lot of feelings about it. Great driving, {name}. Please never do that again.',
    '{Alias} just missed something on {street} by a paint chip. The paint chip sends its regards.',
    'A near miss at {kmh} km/h! My heart rate is up, my blood pressure is up, and my liability coverage is down.',
    'Closer than a barber shop on {street}. {Alias} lives to scare another day.',
    'Somebody on {street} just aged a decade, courtesy of {alias}. Free skincare tip: do not stand near {alias}.',
  ],
  speeding: [
    '{kmh} km/h on {street}? The speed limit there is a suggestion, and {alias} is a very bad listener.',
    'Radar says {kmh} km/h. Radar also says it is "going to need a minute".',
    '{Alias} is doing {kmh} km/h on {street}. I would say slow down, but you are already in the next postcode.',
    'Somebody is in a hurry on {street}. {Name}, whatever it is, it is not worth {kmh} km/h. Or is it. I do not judge.',
    '{kmh} km/h. In this economy. {Name}, the pedestrians are doing their best.',
    'Quick public service announcement: {alias} is on {street}, and so is the speed limit, and they have not met.',
  ],
  car_stolen: [
    'A {color} {model} was just "borrowed" on {street}. The owner describes their mood as "confused".',
    '{Alias} now drives a {color} {model}. I am sure the paperwork is on its way, probably by pigeon.',
    'New wheels for {alias}: a {model}. Previous owner was last seen waving, then pointing, then yelling.',
    'The {model} on {street} has a new driver, and it is not the one with the key. {Name}, a gentle reminder: keys are a thing.',
    '{Alias} upgraded to a {color} {model}, free of charge to {name}, expensive for literally everyone else.',
    'Grand opening of the {alias} Car Rental Agency. Prices: yes. Receipts: no.',
    'One stolen {model}, hold the paperwork. {Name}, that is a wonderful hobby for someone who needs a hobby.',
  ],
  landmark: [
    '{Alias} just rolled up to {place}. I am told the parking there is a war crime.',
    'Tonight\'s destination for {alias}: {place}. Please tip your server, your valet and your conscience.',
    'Spotted at {place}: {alias}. Please do not feed the {name}.',
    'A little birdie tells me {alias} is at {place}. The little birdie is a gull, and he wants his fries back.',
    'Everyone knows {place}. Few know it is also where {alias} shows up unannounced. Welcome, {name}.',
    'Checking in at {place}: {alias}. The place is ready, the neighbors are not.',
  ],
  district: [
    'Welcome to {district}, {name}. Lock your doors. They are already locked, but lock them again.',
    '{Alias} has entered {district}. The local pigeons have been briefed.',
    'And we are in {district}! {Name}, I hope you packed an alibi.',
    '{District} just got louder. {Alias} is there, and so are the echoes.',
    'Crossing into {district}. The sign says "Slow Down". The sign is a poet, not a policeman.',
    '{Alias} rolls into {district}. The local businesses brace for impact.',
  ],
  gig_done: [
    '{Alias} finished "{title}" and walked away with {amount}. Honest work. Mostly.',
    'Gig done: "{title}". {Amount} in {alias}\'s pocket and a smile on the face of whoever asked for it. Hard to say whose smile is worse.',
    'Another job in the books: "{title}". {Alias} is employed, and the labor board has been informed by nobody.',
    '"{Title}" is a success, and {amount} says so. Take a bow, {name}, but do not take the corner at that speed.',
    'The contract board has one fewer job and {alias} has {amount} more dollars. Capitalism, folks.',
    '{Alias} delivered on "{title}" and got paid. Hear that? That is the sound of a small business thanking you in cash.',
    'I am very proud of {alias}. I am also legally required to say "allegedly".',
  ],
  gig_failed: [
    '"{Title}" went sideways for {alias}. Do not worry, failure builds character. Character does not pay rent, but it builds.',
    'Gig failed. {Name}, the client is "disappointed", which in this town means "composing a strongly worded letter".',
    'Well, that did not go as planned. {Alias} blew "{title}", and I blew my coffee over the console.',
    '{Alias} lost the job. It happens to the best of us. It happens to the rest of us even more.',
    'No payout for "{title}". {Name}, I like you, but the economy does not.',
    'Gig down the drain, {name}. Look on the bright side: the drain has such nice views.',
  ],
  gig_started: [
    '{Alias} just took the job "{title}". Whatever it is, I am legally required to say I do not endorse it.',
    'New gig on the board for {alias}: "{title}". I would wish them luck, but luck is the one thing the contract does not cover.',
    'Work! {Alias} is on the clock for "{title}". Somebody call the union, preferably after.',
    'And we are off: "{title}". {Name}, remember: a good plan, a better exit, and no hydrants.',
    '{Alias} accepted "{title}". Bold. Naive. But bold.',
    'The job is "{title}" and the driver is {alias}. I give it even odds and a very exciting middle.',
  ],
  idle: [
    'It is {time} in Port Halcyon, the city is breathing, and {alias} is out there somewhere. Sleep tight, hydrants.',
    'Quiet night. {Alias} is out there not breaking anything, which, frankly, makes me nervous.',
    'The streets are calm and so am I. Which is a lie, I have had six coffees and a bagel with a conspiracy theory on it.',
    'Nothing to report, folks, and that is the report. You are listening to the sound of {alias} thinking.',
    'It is {time}, you have {cash} in your pocket, and the night is young. Spend it wisely or in a car chase, whichever.',
    'Lull in the action on STATIC FM. Use this time to hydrate, reflect, and put your seat belt on. Not you, {name}. You never do.',
    'If you are driving, slow down. If you are {name}, slow down and also consider a new hobby.',
    'Weather update: dark, with a chance of {alias}.',
  ],
  // The session opener is composed from DJ_INTRO_OPEN + DJ_INTRO_TEASE; this pool is only a safety net.
  intro: [
    'Welcome to STATIC FM 88.8, live from Port Halcyon. It is {time}, and someone just stepped out by our tower.',
    'You are on STATIC FM, eighty-eight point eight, live from Port Halcyon. It is {time}. Make yourself at home.',
  ],
  // Composed from DJ_RESPRAY (the pool lives below so the file reads top to bottom); these two lines are the safety net.
  respray: [
    '{Alias} just got a fresh coat of paint on {street}. The cops are looking for the old colour.',
    'New paint, clean slate: {alias} is out of the garage and out of the cops\' books.',
  ],
  // Tier-ups use DJ_FAME_UP and the closing monologue uses the DJ_RECAP_* pools; these are safety nets only.
  fame_up: [
    'Big news: {alias} just moved up the fame ladder on STATIC FM. People are talking, and I am the people.',
    'Someone call the papers: {alias} just got more famous.',
  ],
  recap: [
    'And that is the night, folks. {Alias} signs off, and so do I. Goodnight, Port Halcyon.',
    'The sun is up, the mic is cold, and {alias} had a night to remember. Goodnight.',
  ],
};

/** A generic reaction when only the beat text is known (no structured data). */
export const DJ_GENERIC: readonly string[] = [
  'Folks, I have just been handed a note: {beat}. I have read it three times and I still believe it.',
  'Late-breaking from my window: {beat}. Sleep tight, Port Halcyon.',
  'You heard it here first, because nobody else would say it: {beat}.',
  'This just in, and I wish it had not: {beat}.',
  'Allow me a moment, listeners. {Beat}. Okay, I am back.',
];

/** Second line: a callback to something earlier. Needs a callback fact. */
export const DJ_CALLBACK: readonly string[] = [
  'And remember earlier tonight: {callback}. I am not saying there is a pattern. I am saying I have a whiteboard.',
  'Meanwhile, the tape does not lie: {callback}. Consistency is a virtue, I suppose.',
  'That tracks with earlier tonight, when {callback}. {Alias} is a creature of habit, and the habit is chaos.',
  'Cross-referencing my notes: {callback}. Yes, I keep notes. Yes, there is a folder.',
  'I would be surprised, but earlier, {callback}. I am a hard man to surprise, {name}.',
  'Call it a callback: {callback}. The audience is already laughing, and so am I, quietly, in a booth.',
];

/** Second line: a sign-off tag. Needs only the alias. */
export const DJ_TAG: readonly string[] = [
  'This is STATIC FM, eighty-eight point eight. We are not responsible for what you do next.',
  'Dusty Velour, STATIC FM. Keep it between the lines. Or on them. I am not your dad.',
  'STATIC FM 88.8, the only station that knows what you did last night. Yes, you, {name}.',
  'That was Dusty Velour, and you are not alone. You are, in fact, on the radio.',
  'Stay tuned. Something is about to happen, and I will be the first to be sarcastic about it.',
  'Eighty-eight point eight. Static included, regret optional.',
  'I am Dusty Velour, and I only report what you actually do. Which, if you think about it, is the scary part.',
  'STATIC FM: all the news that fits, and a lot that does not.',
];

/** Second line: a reaction to a second beat. Needs {beat2}. */
export const DJ_ALSO: readonly string[] = [
  'And in related news, {beat2}. Busy night for {alias}.',
  'Also on the tape: {beat2}. Multitasking, I respect it.',
  'Plus, almost forgot: {beat2}. {Alias} is not here to be boring.',
  'Next item on my list, and it is a long list: {beat2}.',
];

/** Session opener, first line: the host welcomes listeners and gives the time. Needs only {time}. */
export const DJ_INTRO_OPEN: readonly string[] = [
  'Good evening, Port Halcyon, this is Dusty Velour on STATIC FM 88.8, live from Port Halcyon. It is {time}, the night is young and so are the bad decisions.',
  'Welcome to STATIC FM, eighty-eight point eight, broadcasting live from Port Halcyon. The clock on the tower says {time}, which is prime time for everything you should not do.',
  'You found STATIC FM 88.8, live from Port Halcyon. I am Dusty Velour, it is {time}, and the city is wide awake and mildly flammable.',
  'It is {time} in Port Halcyon and you are tuned to STATIC FM 88.8, live from the booth. Dusty Velour here, keeping the night company.',
  'Hello, listeners, welcome to STATIC FM, eighty-eight point eight, live from Port Halcyon. {Time} on the dial, and not a single responsible decision on the schedule.',
  'This is Dusty Velour, live from Port Halcyon on STATIC FM 88.8. The time is {time}, the streets are quiet, and that will not last.',
];

/** Session opener, second line: tease the player, who just appeared by the radio tower. Needs only {alias} or nothing. */
export const DJ_INTRO_TEASE: readonly string[] = [
  'And folks, someone just stepped out by our tower. I have a feeling about you. Yes, you. Do not touch that dial.',
  'Funny thing: somebody just walked out by the STATIC FM tower, looking like trouble with a driving licence. I have a feeling about you, friend.',
  'Word from the window: someone just stepped out by our tower. I cannot say who. I can say I have a feeling about you.',
  'Right now, someone is standing by our tower with that look. I have a feeling about you, and my feelings are never wrong, only early.',
  'Unconfirmed report from the lobby: someone just stepped out by our tower. Call it intuition, I have a feeling about you.',
];

/** Paying the Spritz & Shine garage: heat gone, new paint. Slots: {alias} {color} {amount} {street}. */
export const DJ_RESPRAY: readonly string[] = [
  '{Alias} just rolled into Spritz & Shine on {street}, paid {amount} and rolled out {color}. The cops are now looking for a car that no longer exists.',
  'New paint, new life: {alias} is {color} now, courtesy of Spritz & Shine. {Amount} for a fresh coat and a clean conscience. Cheap, honestly.',
  'The garage door closed, the sirens drove past, and {alias} came out {color}. Spritz & Shine does not ask questions, only for {amount}.',
  '{Alias} went in with heat and came out {color} with none. Spritz & Shine has a slogan, and the slogan is "you were never here".',
  'Somewhere on {street} a spray gun just earned {amount} and a lifetime of silence from {alias}. The new colour is {color}. Very slimming.',
  'Breaking paint news: {alias} is {color}. Police are looking for a different colour entirely and I will not be helping them.',
  'A quick respray, {amount} on the counter, and {alias} is a whole new colour. The officers will never see it coming, mostly because it is not red anymore.',
  'Spritz & Shine reports a very satisfied customer: {alias}, now {color}. The chase is over, and so, apparently, is the old paint job.',
];

/** Fame tier-ups, per tier 1-4. Slots: {alias} {title} (the tier name). */
export const DJ_FAME_UP: Record<number, readonly string[]> = {
  1: [
    'Folks, we have a development: {alias} is now a "{title}". People are muttering about you on this very station.',
    'I have been told to announce that {alias} has reached "{title}" on STATIC FM. It is the lowest rung of fame, and you are standing on it proudly.',
    'Local news: {alias} has gone from nobody to "{title}". The rumour mill is open late tonight.',
    'Word is getting around. {Alias}, you are officially "{title}". That is what we call a start.',
  ],
  2: [
    'The phones are lighting up! {Alias} is now a "{title}". Three callers just asked for you by your car colour.',
    'Congratulations, {alias}: "{title}". Listeners are calling in just to say your name wrong. That is how you know it is real.',
    '{Alias} has climbed to "{title}" on STATIC FM. I have a whole fan line and it is mostly breathing.',
    'Promotion alert. {Alias} is a "{title}" now. The switchboard has been asking for you all night, and I told them you are busy ruining things.',
  ],
  3: [
    'Stop the presses. {Alias} is on the "{title}" tier of STATIC FM fame. Somebody is going to have to reprint the front page, and the front page is delighted.',
    'You are "{title}", {alias}. That means the news desk keeps your photo on the wall. They say it is for "reference". I say it is a shrine.',
    'Breaking: {alias} is now "{title}". Priya has been instructed to read your name without sighing. She sighed anyway.',
    'This is huge. {Alias}, "{title}". The city does not know whether to applaud you or board up the windows. Both, probably.',
  ],
  4: [
    'Ladies and gentlemen, the highest honour this station has to give: {alias} is a "{title}". I would salute, but I am holding a coffee and a grudge.',
    'It is official. {Alias} is a "{title}" of Port Halcyon. Statues are being discussed. Small ones. Cheap ones. Probably of a hydrant.',
    '"{title}". Say it with me, Port Halcyon. {Alias} did it. We have never had one of these before and frankly I did not think we would.',
    'You did it, {name}. "{title}". The mayor has asked me to say "thanks for the memories", which is what mayors say when they mean "please stop".',
  ],
};

/** Closing monologue, line 1: the night is over, the final fame tier. Slots: {alias} {fameName}. */
export const DJ_RECAP_OPEN: readonly string[] = [
  'And that is the sun coming up over Port Halcyon, which means it is the end of the night. {Alias}, you finished as "{fameName}". I am only a little bit proud.',
  'Folks, the sky is going pink and my voice is going hoarse. {Alias} signs off tonight as "{fameName}". That is a whole career in one evening.',
  'Last call on STATIC FM. {Alias} leaves the night as "{fameName}", and I have the tape to prove every second of it.',
  'The night is done. {Alias}, you are "{fameName}" now, and no refund can undo that.',
  'Dawn is coming and I am signing off, but first, {alias}: "{fameName}". Remember where you heard it.',
];

/** Closing monologue, line 2: one fact about the night's numbers. Each template needs one of the "If" slots. */
export const DJ_RECAP_STATS: readonly string[] = [
  'The ledger says {gigsIf} {gigsWord} done and {earned} earned. In this city, that counts as honest work.',
  '{PropsIf} props smashed tonight. I will not call it a hobby. I will call it a municipal line item.',
  'You shook the cops {escapesIf} times. At this point the police are not chasing you, they are commuting with you.',
  'Busted {bustsIf} times. That is {bustsIf} nights in a very small, very polite room.',
  'Your best jump hung in the air for {airIf} seconds. Gravity is still a little embarrassed.',
  'Top speed, {topKmh} km/h. The speedometer filed a complaint and the speed limit sign went into hiding.',
  'You made {earned} tonight. I am told that is "a reasonable amount of money" by people who have never seen how you earned it.',
];

/** Closing monologue, line 3: the night's best moment. Needs {best}. */
export const DJ_RECAP_BEST: readonly string[] = [
  'My favourite moment of the night: {best}. I will be replaying that in my head for weeks.',
  'If I had to pick one thing for the highlight reel, and I do, it is this: {best}.',
  'The one they will remember: {best}. The tape does not lie.',
  'Nothing topped this: {best}. I wrote it on my hand so I would not forget.',
];

/** Closing monologue, last line: the sign-off. Needs nothing. */
export const DJ_RECAP_CLOSE: readonly string[] = [
  'This has been Dusty Velour on STATIC FM, eighty-eight point eight. Drive safe, or at least drive memorably. Goodnight, Port Halcyon.',
  'That is all from the booth. I am Dusty Velour, this was STATIC FM, and you were the best part of the broadcast. Do not tell the callers.',
  'Dusty Velour, signing off. Static included, regret optional. Goodnight, Port Halcyon.',
  'The mic goes cold, the sun comes up, and the city exhales. Thanks for the company. Goodnight.',
  'And with that, STATIC FM goes quiet. Sleep well, hydrants, you have earned it.',
];
