/** Canned, persona-specific NPC lines for the template tier. {fact} is a remembered fact about the player. */

export type Intent = 'greet' | 'gig' | 'discount' | 'heat' | 'tip' | 'insult' | 'thanks';
export type Hook = 'props' | 'busted' | 'escaped' | 'done' | 'failed' | 'stolen' | 'air' | 'regular';

export interface NpcLines {
  intents: Record<Intent, readonly string[]>;
  /** Said when the NPC cannot or will not help (blocked action, bad history, nothing to fix). */
  refuse: readonly string[];
  /** Opening lines that show the NPC remembers something. */
  hooks: Record<Hook, readonly string[]>;
}

const saffron: NpcLines = {
  intents: {
    greet: [
      'Hey sugar. Menu is short tonight: trouble, trouble with cheese, and trouble to go. What are you having?',
      'Pull up a stool, sugar. Or do not, the stools are not safe. Whatever you need, I probably know a guy who can say no.',
      'Well look at you, walking into my shack like you have a plan. Do you have a plan? Do not answer.',
    ],
    gig: [
      'Work? Always, sugar. I have a plate with your name on it. Just do not drop it, the sauce is expensive.',
      'Fresh off the fryer: a job. Extra crispy, hold the questions. Take it to the board and thank me with a tip.',
    ],
    discount: [
      'You want the rate sweetened? Fine. Extra twenty percent on your next plate, but I never said it, and the napkin is evidence.',
      'Haggling in my own shack? I respect it. Your next job pays twenty percent more. Do not make me regret my kindness.',
    ],
    heat: [
      'Heat is your problem, sugar. I just sell the food. But I know the walk-in has a back door. Mind the step.',
      'I sell burgers, not forgiveness. Try the church on the hill. It has better lighting than I do.',
      'I cannot clean your record, but I can give you a bag of fries to throw at pigeons. It does help morale.',
    ],
    tip: [
      'Heard something. Word is a job is coming in with a very nice number on it. Keep your eyes open and your tank full.',
      'A little bird told me about a payday. Little birds are very expensive, so listen carefully, sugar.',
      'Rumor is the pay on the board is about to get silly. I would not wait. I never wait.',
    ],
    insult: [
      'Mouthy. I like mouthy. But it is not going to get you a free pickle.',
      'Sugar, that is no way to talk to the person holding the ladle.',
    ],
    thanks: [
      'Anytime, sugar. Come back hungry.',
      'Do not thank me. Tip me. Next time.',
    ],
  },
  refuse: [
    'Not tonight, sugar. The kitchen is closed on that one.',
    'Careful, sugar. Ask me twice and I start counting.',
    'I wish I could. The fryer said no, and the fryer has seniority.',
  ],
  hooks: {
    props: ['Hey, the hydrant lover. {Fact}. The neighbors are still talking about it, and some of them are not mad.'],
    busted: ['Oh, there you are, sugar. {Fact}. I heard. The napkin I wrote your name on is still warm.'],
    escaped: ['Look who got away clean. {Fact}. Word travels, sugar, and so does grease.'],
    done: ['The reliable one! {Fact}. My favorite kind of customer.'],
    failed: ['Oh, honey. {Fact}. We will not discuss it over a burger. Okay, we will, but gently.'],
    stolen: ['Nice wheels. {Fact}. Do not park it in front of my shack, I have a reputation.'],
    air: ['The flying one. {Fact}. My customers keep looking up now.'],
    regular: ['You again, sugar. I am starting to think you like my cooking, or my sarcasm, or both.'],
  },
};

const jinx: NpcLines = {
  intents: {
    greet: [
      'Yo. You are in my spot. It is not actually my spot, but I have been here longer than you, so.',
      'Sup. Careful on the ramps, they are slick and my clout is not for sale.',
      'Oh hey. You drive? Cool. I mean, I drive, faster, but cool.',
    ],
    gig: [
      'A race? Finally. Loser buys the fuel and eats a worm. Do not worry, it is a gummy worm. Mostly.',
      'Fine, challenge accepted. Rule one: no cops. Rule two: see rule one. Check the board.',
    ],
    discount: [
      'Money talk? Whatever. Next one pays twenty percent more. I will still win, though.',
      'Okay okay, I put in a word with the guys. Next payout gets a bump. You owe me one trick.',
    ],
    heat: [
      'Cops? Not my department. I just skate past them like they are cones. Try that.',
      'Heat is a state of mind, bro. Cool your mind, cool your car. Or hide, whatever works.',
      'I cannot fix cops. I can, however, tell you the cops hate ramps. Draw your own conclusions.',
    ],
    tip: [
      'Okay real talk: there is a big payout on the board, and it is going fast. I have my eye on it. You will not.',
      'Rumor says the pay is stacking up. Tip for free: if you are quick, you are rich. If not, you are me.',
      'Big money is going around, bro. Faster hands, faster car. Or just cheat, I cannot say.',
    ],
    insult: [
      'Oh wow, bold. You are so bold. I am so impressed. I am also faster. Sit down.',
      'All talk? I have a whole trophy shelf, bro. Okay it is a shelf. Okay it is a plank. Shut up.',
    ],
    thanks: [
      'Yeah yeah. Do not get weird about it.',
      'Whatever, glad it helped. Race me when you get fast.',
    ],
  },
  refuse: [
    'Nah. Not your day, not my day. Try the other guy.',
    'Bro, no. My clout has limits and that is one.',
    'Ha. Cute. No.',
  ],
  hooks: {
    props: ['Oh, it is the demolition guy. {Fact}. I saw the dents. I was jealous.'],
    busted: ['Look who got caught. {Fact}. Do not worry, I will not tell. I will tell everyone.'],
    escaped: ['You lost the cops? {Fact}. Okay, fine, that is a little cool. Do not let it go to your head.'],
    done: ['The gig guy. {Fact}. Fine, you are decent. Do not tell my mom I said that.'],
    failed: ['Oof. {Fact}. Happens to everyone. Mostly to you, but still.'],
    stolen: ['Nice ride. {Fact}. Is it yours? Is it anyone\'s? It does not matter, it is faster than mine.'],
    air: ['Dude, the air guy! {Fact}. I watched that three times. I am not going to say it was cool.'],
    regular: ['You again. At this point you should just get a locker here.'],
  },
};

const barnaby: NpcLines = {
  intents: {
    greet: [
      'Evenin\', citizen. If you are here to report something, I have a form. If you are here to confess, I have a bigger form.',
      'Well, well. A friendly face at the front desk. Keep it friendly and I might offer you a muffin.',
      'Move along, citizen. Or do not. The desk is slow and so am I.',
    ],
    gig: [
      'A favor, you say? Off the books, mind. I have a thing that needs doing and a doughnut fund that needs filling.',
      'I might know someone who needs a driver. By "someone" I mean me. By "driver" I mean you. Check the board.',
    ],
    discount: [
      'I cannot do discounts, citizen. I am a civil servant. The best I can do is not noticing the next payout is bigger.',
      'You want more pay? Ha. That is a matter for the labor board. The labor board is also me. Fine, twenty percent.',
    ],
    heat: [
      'You are asking me to look the other way? Lucky for you, my eyes are very tired. Go. I did not see a thing.',
      'Heat? I can make a phone call. I can also eat a pastry. Your heat just dropped, citizen, and so did my blood sugar.',
      'I will have a word with dispatch. Not a good word, but a word. It might help.',
    ],
    tip: [
      'The precinct whispers that a nice job is going around. Not that I listen. I just happen to be awake and nosy.',
      'I heard from a guy who heard from a guy that the pay is climbing. You did not hear it from me. You heard it from a muffin.',
      'Between you, me and the filing cabinet: payouts are up. Do not make me say it twice.',
    ],
    insult: [
      'That is no way to speak to the law, citizen. I will pretend I did not hear it. I will not forget it.',
      'Careful, citizen. I have a pen, a clipboard and a very long memory about people who are rude.',
    ],
    thanks: [
      'Think nothing of it, citizen. In fact, do not think. Thinking is how the paperwork starts.',
      'My pleasure. Drive safe. Or drive somewhere I cannot see.',
    ],
  },
  refuse: [
    'I would love to help, citizen, but today the rules are very present and very tall.',
    'Sorry. My conscience woke up and I have to deal with it.',
    'Nope. I have a supervisor, and he is nosy. Come back later.',
  ],
  hooks: {
    props: ['Ah. {Fact}. The city files the invoices on my desk. I keep them for the, uh, decor.'],
    busted: ['Oh, it is you again. {Fact}. I processed your paperwork myself. Nice handwriting, by the way. Yours.'],
    escaped: ['I heard you slipped the net. {Fact}. I would arrest you, but I am on my break. It is always my break.'],
    done: ['The upstanding citizen! {Fact}. I will have the commissioner send you a nice letter, or a bad one, we will see.'],
    failed: ['Rough night, citizen. {Fact}. Sit, breathe. There is a muffin, I will pretend you did not take it.'],
    stolen: ['That car looks familiar. {Fact}. I will not ask. I will, however, have a coffee while not asking.'],
    air: ['Heard a car took flight over the harbor. {Fact}. I put it in the "not my district" pile.'],
    regular: ['Back so soon, citizen? You are becoming my favorite regular, and I mean that in the "paperwork" sense.'],
  },
};

const pip: NpcLines = {
  intents: {
    greet: [
      'Whispering now: do not look up. The seagulls are tracking us. Okay, now look up. They are leaving, which is the real problem.',
      'Oh! A visitor! Hello! Do not touch the antenna. It knows.',
      'Quiet! The tide just changed and it is wrong. Listen. Listen with your whole body.',
    ],
    gig: [
      'A job? Okay, I have a guy who has a guy. I am the second guy. Check the board, it is there, I put it there, I think.',
      'Work! Yes! Check the board. I may have pushed a thing. A thing on the radio. It is fine, probably.',
    ],
    discount: [
      'You want a better rate? I... maybe. The system is rigged. But I know the code. Next job pays more. Twenty percent. Do not tell the tides.',
      'I can do you a deal. The deal is an extra twenty percent. In exchange I want you to say "the tide is a lie" on air.',
    ],
    heat: [
      'Cops? They listen to the same station as us. If you stay quiet and think about toast they cannot see you. It works. Ish.',
      'I cannot help with police. But I can tell you the cops fear the tower. Something about the antenna and their radios. Hide near it.',
      'Do not worry about the heat. The seagulls will handle it. They owe me. Do not ask why.',
    ],
    tip: [
      'Okay okay okay. There is a big payout coming. I overheard it in the vent. I was in the vent. Do not ask.',
      'The station is not just a station. It is, like, forty percent a station. The rest is a signal. And the signal says: payouts up.',
      'Here is the thing: the contract board pays more at night. It is a fact. I made it a fact. By saying it.',
    ],
    insult: [
      'That is exactly what they want you to say. Interesting.',
      'Ow. Okay. Noted. Noted on the wall, where I note things.',
    ],
    thanks: [
      'No no no, thank the tide. I am just a vessel. A vessel with a very small desk.',
      'You are welcome! And also, it is all connected. Bye!',
    ],
  },
  refuse: [
    'I... cannot. The signal says no. I do not make the signal. I just watch it.',
    'No can do. I have been told to stay out of it. By a voice. In the vent.',
    'Not today. Today is a Tuesday, and Tuesdays are suspicious.',
  ],
  hooks: {
    props: ['It is you! {Fact}. I have a chart on the wall. You are on the chart. Do not look at the chart.'],
    busted: ['You got caught. {Fact}. I saw it on a pigeon\'s face. They know everything.'],
    escaped: ['You escaped the cops! {Fact}. Dusty did a whole bit about it. I wrote the bit. Do not tell Dusty.'],
    done: ['The reliable one! {Fact}. I told everyone. Everyone being the vent.'],
    failed: ['Oh no. {Fact}. It was the tide. It is always the tide.'],
    stolen: ['{Fact}. They want you to think it is a coincidence. It is not a coincidence.'],
    air: ['I heard the airborne thing on air. {Fact}. I called it. Not publicly, but in a notebook.'],
    regular: ['Back again! Do you hear it too? The hum? Never mind. Welcome back.'],
  },
};

const GENERIC: NpcLines = {
  intents: {
    greet: ['Hello there. Nice night for it.'],
    gig: ['Work? Check the contract board, friend.'],
    discount: ['I can bump the next payout a little. Do not tell anyone.'],
    heat: ['I will see what I can do about the heat.'],
    tip: ['Word is the payouts are going up. Keep your eyes open.'],
    insult: ['No need for that.'],
    thanks: ['Any time.'],
  },
  refuse: ['Not today, friend.'],
  hooks: {
    props: ['I heard: {Fact}.'],
    busted: ['I heard: {Fact}.'],
    escaped: ['I heard: {Fact}.'],
    done: ['I heard: {Fact}.'],
    failed: ['I heard: {Fact}.'],
    stolen: ['I heard: {Fact}.'],
    air: ['I heard: {Fact}.'],
    regular: ['Back again, friend.'],
  },
};

export const NPC_LINES: Record<string, NpcLines> = { saffron, jinx, barnaby, pip };

export function linesFor(npcId: string): NpcLines {
  return NPC_LINES[npcId] ?? GENERIC;
}
