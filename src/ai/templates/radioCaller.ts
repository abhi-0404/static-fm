/** Fake listener call-ins. Callers react to the real beat; Dusty answers. */
import type { BeatClass } from './slots';

export const CALLER_NAMES: readonly string[] = [
  'Gus from the Gutter Mill',
  'Mildred, 84, Harbor View',
  'Fingers McAllister',
  'Brenda of Brenda\'s Bait',
  'Little Pete (he is 42)',
  'Dr. Ramona Quill',
  'Cousin Dale',
  'Nonna Ferrante',
  'Barnaby, lighthouse night shift',
  'Esperanza at the car wash',
  'Gladys, Hydrant Appreciation Society',
  'Tyrone, professional pigeon fan',
  'Mr. Okafor, retired crossing guard',
  'Skeeter from the dock cranes',
  'Lucinda, who knows a guy',
  'Hector, night bakery',
  'Dottie from the laundromat',
  'Anonymous, whispering',
  'Boris, accordion repair',
  'Maple, 9, on her mom\'s phone',
];

/** What the caller says, by beat family. {beat} is the factual beat text. */
export const CALLER_SAYS: Record<BeatClass | 'quiet', readonly string[]> = {
  law: [
    'Dusty, I was on my porch when {beat}. I have not seen that much excitement since my husband\'s toupee blew into the harbor.',
    'Long time listener. {Beat}, and I swear the siren changed key. Is that normal?',
    'Hi Dusty. {Beat}. My dog now salutes police cars. I do not know where he learned it.',
    'I saw it all from the laundromat: {beat}. The dryer finished and I stayed anyway. That is how good it was.',
    'Quick question, Dusty. After {beat}, do I need to return my library books early, or is that situation separate?',
    '{Beat}. Whoever that is, you are my hero and also a menace. Please keep both.',
  ],
  chaos: [
    'Dusty, {beat}. And I just want to say: I did not see a thing, and I will say so in court.',
    'First time caller. {Beat}. I am not mad, I am impressed, and the two feelings are fighting in my chest.',
    'Hi, Dusty? It is Gus. {Beat}. Would you describe that as "an incident" or "a performance"?',
    'My cat saw it too: {beat}. She has not blinked since. Vet says it is fine, I say it is art.',
    'I own the shop nearby and I just want to confirm: {beat}. My lawyer asked me to ask you if you were recording.',
    'Is it true? {Beat}. Because my grandson says it is a "mood", and I would like a second opinion.',
  ],
  drive: [
    'Dusty! I was driving when {beat}. I did not know my car could make that sound. Neither did my car.',
    'Okay, I need to know: {beat}. Because if that is legal I have been doing it all wrong.',
    '{Beat}. I was in the passing lane, Dusty, and I want to say I have never felt so slow and so alive.',
    'I clocked it myself, folks. {Beat}. I cried a little. Do not tell my insurance.',
    'Dusty, a tourist asked me for directions right after {beat}. I said "away", and he thanked me.',
    'I am retired, I have time, and I saw this with my own eyes: {beat}. Best afternoon since my knee replacement.',
  ],
  work: [
    'Dusty, word on the street is this: {beat}. Do they pay benefits? I have been in a tollbooth for eleven years and I am ready.',
    'Is it true that {beat}? My nephew wants to do that. I told him to be an accountant, and he cried.',
    'Hi Dusty. {Beat}. Anyone who works that hard deserves a nap. Or a lawyer. Possibly both.',
    'Long time listener. {Beat}. Good for them. I deliver newspapers on a bike and nobody has ever written me a song.',
    'Respectfully, Dusty, if {beat}, the economy is either very good or very strange.',
  ],
  misc: [
    'Dusty, I am calling about this: {beat}. Maybe it is nothing. Maybe it is everything. Maybe it is lunch.',
    'First time caller. {Beat}. I just wanted to say hello to the whole city, and to my mother, who hates this station.',
    'I was not going to call, but {beat}. And then I did, and now here we are, together, on the radio.',
    'Hi Dusty. {Beat}. Somebody tell the mayor, and then tell me what the mayor says, I love gossip.',
    'Dusty, I have been awake for three days and {beat}. This might be the sign I was waiting for. Or sleep deprivation.',
  ],
  quiet: [
    'Dusty, nothing is happening and I wanted to be the first to tell you. Nothing is happening. Over.',
    'Hi Dusty. I just wanted to say my pigeon has a new haircut. He did it himself. That is the whole call.',
    'Long time listener, first time caller, first time out of a long nap. What did I miss? Do not say "nothing".',
    'I am calling from {street}, where it is {time} and my neighbor is playing the accordion at the moon again.',
    'Is it me, or is Port Halcyon unusually quiet? In {district} we are pretending to be calm and failing.',
  ],
};

/** Dusty's answer to a caller, by beat family. */
export const HOST_TO_CALLER: Record<BeatClass | 'quiet', readonly string[]> = {
  law: [
    'Thank you, caller. That is the most honest eyewitness testimony I have had since a seagull took the stand.',
    'Noted, caller. I will pass your statement to the authorities. By "pass" I mean "shred".',
    'Lovely, lovely. Caller, you have a bright future in snitching. Come back when you do not.',
    'I appreciate the call. I appreciate the dog. I do not appreciate the toupee, but that is a personal matter.',
  ],
  chaos: [
    'Caller, I am recording this. Not for the police. For my scrapbook.',
    'Fair question. I would describe it as "performance art with a repair bill".',
    'Thank you. If the shop needs a spokesperson, I am available, and I come with sound effects.',
    'Caller, you are a witness and a poet. Please keep both talents away from the stand.',
  ],
  drive: [
    'That is the nicest thing anyone has said about a speedometer, caller. Thank you.',
    'Tip for the road, caller: the pedal on the right is "go", and apparently that is a lifestyle.',
    'Caller, your insurance hotline is on speed dial and I do not blame you.',
    'We all want to feel alive, caller. Some of us do it with a hobby. Others do it at {street} speeds.',
  ],
  work: [
    'Caller, I would tell you to apply, but the boss does not exist and the application is an alley.',
    'That is the economy, caller: a nap, a lawyer, and a stranger with a car.',
    'Hang in there, caller. And tell your nephew accountants can be cool. Eventually. Possibly.',
    'Thanks for calling. Newspapers on a bike is an honest living. I will write you a jingle. It will rhyme with "bicycle".',
  ],
  misc: [
    'Thank you for calling, caller. That was honestly about as coherent as the rest of the evening.',
    'Caller, I think it is lunch. It is always lunch somewhere.',
    'Lovely, caller. The mayor, as always, is not returning my calls. I suspect a conspiracy of unreturned calls.',
    'Hello to your mother, caller. Hello to everyone\'s mother. We are a family station.',
  ],
  quiet: [
    'Caller, that was the most relaxing call I have taken all night. Please do not do that again.',
    'Silence, caller, is the sound of a city saving its energy for something terrible. Enjoy it.',
    'Noted. I will pass your pigeon\'s haircut to the style desk.',
    'I appreciate the call. Now let me play something, so the accordion has competition.',
  ],
};
