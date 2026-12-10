/**
 * Fake ads. Each template is one or two lines separated by " || ": the pitch, then the fast legalese.
 * Every brand is invented. Some ads react to the family of the latest beat.
 */
import type { BeatClass } from './slots';

export const AD_NAME = 'Chip Halloran';

export const AD_ANY: readonly string[] = [
  'Tired of mornings? Try Moonbeam Mattresses, where every day is a nap. Visit our showroom on {street}, or just fall asleep in your car, we are not your boss. || Moonbeam Mattresses is not liable for dreams, naps, or hydrants.',
  'Mr. Pilchard\'s Fish Pudding. It is pudding. It is fish. It is back. || Do not ask what is in it. Mr. Pilchard has asked us not to.',
  'Salty\'s Car Wash on {street}: now using real seawater. Your car will not be clean, but it will be authentic. || Salty\'s is not responsible for rust, seagulls, or mystery barnacles.',
  'Sunk Cost Casino: you have already lost, so why stop now? Free parking, free chips, free regret. || Sunk Cost Casino. Please gamble irresponsibly.',
  'Bargain Barnacle Seafood Buffet. All you can eat, as long as you can eat it in nine minutes. || Management reserves the right to define "nine".',
  'Gullwing Gum: the only gum that tastes like the harbor. Chew it, pop it, regret it. || Gullwing Gum is not gum. Consult a physician, a lawyer, or a gull.',
  'Are you a chronic mumbler? Dr. Enunciata\'s Speech Academy can fix that in six easy, extremely loud lessons. || Results may vary. Results may be loud.',
  'Halcyon Mutual Insurance: "We will pretend we did not see that." Call us before the incident, or after, or never. || Coverage void if you say the word "hydrant" within 50 meters of an adjuster.',
  'Squid & Co. Legal: you are guilty in one place. Call us, and be guilty somewhere else. || Squid & Co. is not a licensed law firm in any known jurisdiction.',
  'Tidewell Tires. Because a tire is a promise, and a promise is a sphere. || Tidewell Tires cannot guarantee the roundness of any promise.',
  'Lighthouse Karaoke on {street}. We cannot hear you, but the ships can. || Lighthouse Karaoke is not liable for maritime disputes.',
  'Beachcomber Tan Spray: get the glow of a vacation without the memory of one. Available in "Sunset", "Sunburn" and "Sunk". || Do not spray near open flames, open windows, or open-minded seagulls.',
  'Introducing Zippy Soup. It is soup. It is fast. It is lukewarm by design. || Zippy Soup is not a food, a drink, or a business model.',
  'The Late Night Dentist, open from midnight to dawn, because your teeth are scared of daylight. || The Late Night Dentist is not responsible for what you say under the gas.',
  'Dock Street Bagels: the only bagels with a view, and by view we mean a fence. || Bagels may contain cream cheese, conspiracy theories, or both.',
  'Feeling old? Try Youthful Spritz, now in the "Mild Panic" scent. || Youthful Spritz is not a skincare product. It is cologne for your fridge.',
  'Hydra-Max: municipal hydrant maintenance, now sponsored by whoever is left. Report a hydrant, any hydrant, and we will ask no questions. || Hydra-Max cannot answer questions about hydrants, the economy, or your uncle.',
  'Port Halcyon Pawn Palace: we will buy your guitar, your mattress, and your dignity. Bring ID. Or do not. || Pawn Palace is not responsible for lost dignity.',
  'Dial-A-Seagull: pigeons are the past. Birds delivered to your door, hot, in 30 minutes or free. || Dial-A-Seagull does not deliver on Tuesdays, Wednesdays, or when it is windy.',
  'Phone line open now for Madame Tide, psychic to the stars, to the moon, and to a man named Gary. || Madame Tide predicts only what has already happened. Gary is not available.',
];

/** Ads that nudge the player's latest beat. */
export const AD_BY_CLASS: Record<BeatClass | 'quiet', readonly string[]> = {
  law: [
    'Just arrested? Need a ride, a lawyer, or a very good cover story? Bail Bonds by Dorothy: "We will get you out. Eventually." || Dorothy\'s Bail Bonds. Terms apply. Terms are yelling.',
    'Heat on the street? Frosty\'s Ice Cream Truck: the only truck cool enough to hide in. Sprinkles for the road. || Frosty\'s is not an alibi, a getaway vehicle, or a legal defense.',
  ],
  chaos: [
    'Smashed something expensive? HydraFix: we fix hydrants, mailboxes, benches and poor decisions. Call 555-OOPS. || HydraFix is not a legal entity, a plumber, or a therapist.',
    'Dented, dinged, or "I do not know what happened"? Crumple Zone Auto Body on {street}: we hammer it out, no questions, many receipts. || Crumple Zone does not buff out regret.',
    'Another day, another trash can at an angle. Tilt-A-Bin Waste Solutions: we pick them up. You are welcome. || Tilt-A-Bin does not pick up what has already been picked up.',
  ],
  drive: [
    'Going fast? Slow Lane Driving School: because the car in front of you is also a human being. Mostly. || Slow Lane is not responsible for any speed above "oh dear".',
    'Need more speed? Need less? Nobody listens to us either. Motorhead Motors on {street}: we sell cars and ask no questions about the previous ones. || Motorhead Motors does not warrant brakes.',
  ],
  work: [
    'Looking for work? Odd Jobs Odd Jobs: we have odd jobs for odd people. Apply at the tollbooth, ask for Stan. || Odd Jobs Odd Jobs is not a staffing agency. It is a feeling.',
    'Just got paid? Treat yourself at Sunk Cost Casino, or put it in a sock like a grown-up. || Money in socks not insured against feet.',
  ],
  misc: [
    'Visiting {district}? Do not miss the Port Halcyon Haunted Tollbooth. It is haunted by a man named Stan. || Stan is alive. Stan is just very committed.',
    'New in town? Welcome to Port Halcyon, a city that definitely has a plan. Sign up for the Welcome Packet: it is a pamphlet and a shrug. || The Welcome Packet is a shrug in written form.',
  ],
  quiet: [
    'Insomnia? Try Sleepytime Radio on 88.9, the station that says nothing for nine hours. || Sleepytime Radio is not a station. It is a fan.',
    'Bored? Visit the Port Halcyon Museum of Moderately Interesting Things, open until closed. || Admission is the same as the exit fee.',
  ],
};
