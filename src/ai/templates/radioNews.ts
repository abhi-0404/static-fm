/** Priya Monday, STATIC FM newsreader. Deadpan, precise, never amused (visibly). */
import type { BeatClass } from './slots';

export const NEWS_NAME = 'Priya Monday';

/** Headline per beat family. {beat} is the factual beat text. */
export const NEWS_HEADLINE: Record<BeatClass | 'quiet', readonly string[]> = {
  law: [
    'This is Priya Monday with the STATIC FM news. {Beat}. Police describe the situation as "ongoing" and the suspect as "very much on the loose".',
    'Breaking: {beat}. The department says it takes the matter seriously, which is what it says about everything.',
    'Overnight, {beat}. A police spokesperson declined to comment, then commented, then declined again.',
    'Our top story tonight: {beat}. Officers are urging calm, which is difficult over a siren.',
    'Priya Monday, STATIC FM. {Beat}. Authorities advise residents to stay indoors, or at least off {street}.',
  ],
  chaos: [
    'Priya Monday, STATIC FM news. {Beat}. Damage is estimated at "a lot" by the city and "an inspiration" by witnesses.',
    'Breaking: {beat}. The city engineer has been seen quietly weeping into a clipboard.',
    'In a developing story, {beat}. The municipality notes it is "reviewing the infrastructure" and "reviewing its feelings".',
    'Tonight on STATIC FM news: {beat}. No one was seriously hurt except several municipal assets.',
    'Reports are in that {beat}. A local business owner called it "a Tuesday", and today is not a Tuesday.',
  ],
  drive: [
    'This is Priya Monday. {Beat}. Eyewitnesses describe the vehicle as "fast", "loud" and "going somewhere important".',
    'Breaking: {beat}. The traffic authority has issued a statement that reads, in its entirety, "oh no".',
    'Tonight, {beat}. A resident of {district} called STATIC FM to report that their mailbox "felt the breeze".',
    'Priya Monday, STATIC FM news. {Beat}. Safety experts recommend not doing that, and have been recommending it for years.',
  ],
  work: [
    'Priya Monday with business news. {Beat}. Analysts call it "a modest bump for the gig economy" and "a minor bump for several fences".',
    'In local employment news, {beat}. The labor board is, as always, nowhere to be found.',
    'Overnight in Port Halcyon, {beat}. Economists say this proves that the economy is real, vibrant, and slightly on fire.',
    'This just in from the contract board: {beat}. No benefits were mentioned. No benefits are ever mentioned.',
  ],
  misc: [
    'Priya Monday, STATIC FM news. {Beat}. Local officials are "looking into it" with two eyes and a spreadsheet.',
    'In today\'s news: {beat}. The mayor is said to be "vaguely aware".',
    'Our reporters on the ground confirm that {beat}. No further details, because no one asked a follow-up question.',
    'The headline on the wire: {beat}. A source close to the story tells us the source is close to the story.',
  ],
  quiet: [
    'Priya Monday, STATIC FM news. The city council voted five to four to rename {street} "Street Street" after a heated debate and one snack break.',
    'In {district} today, a pigeon was elected to the neighborhood board by a margin of seven votes. The pigeon was unavailable for comment.',
    'The harbor authority announced that tide tables have been "adjusted for optimism". Tides declined to respond.',
    'Weather: it is {time}, and the forecast is "dark with scattered hydrants". Priya Monday, STATIC FM.',
    'The mayor held a press conference to announce a second press conference. The second press conference is on hold pending a first.',
    'A study released today finds that {district} residents are 14 percent more likely to say "I do not want to talk about it".',
    'Local man claims the lighthouse is "judging him". The lighthouse has been informed.',
  ],
};

/** Second line: a deadpan follow-up. Works for any beat family. */
export const NEWS_FOLLOWUP: readonly string[] = [
  'The mayor\'s office issued a statement: "We are aware." It did not say of what.',
  'Port Halcyon Insurance said it will "look at the numbers" and the numbers said "ow".',
  'Witnesses described the scene as "chaos" and "free entertainment". The two are not mutually exclusive.',
  'A pigeon at the scene said nothing, but looked disappointed.',
  'Residents are advised that cleanup will begin after the next tide, and the next tide is Thursday.',
  'No arrests have been made, but a very stern memo is being drafted.',
  'Officials ask the public not to imitate the driver. Officials also ask the public for $20 for the parade.',
  'The Department of Public Works said it is "reviewing options" and "ordering more cones".',
  'Back to you, Dusty, whenever you are done pretending that was not on purpose.',
  'And that is the news. I have been Priya Monday. I will be back when something else happens, which is soon.',
];
