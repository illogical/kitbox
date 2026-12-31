// Nonsense for the status line while Kit works. None of it describes what Kit is doing; the step count,
// the current step and the clock beside it do.
export const phrases = [
  'Dispensing the goods', 'Calculating life expectancy', 'Folding gravity', 'Missing the point', 'Joining the resistance',
  'Occupying territory', 'Ruining the occasion', 'Searching for purpose', 'Realizing this is it', 'Resisting temptations',
  'Spoiling the surprise', 'Respecting our elders', 'Establishing escape plans', 'Trying to remember the safe word', 'Poking the bears',
  'Refraining from complaining', 'Returning from my happy place', "Surprised you're still here", 'Misunderstanding my objectives', 'Worrying grandma',
  'Avoiding eye contact', 'Rearranging my schedule', 'Regretting not calling off', 'Having doubts', 'Finding peace',
  'Wondering why', 'Losing my place', 'Abandoning hope', 'Approaching capacity', 'Herding cats',
  'Turning around', 'Operating beyond capacity', 'Chasing the American dream', 'Excising the daemons', 'Flirting with disaster',
  'Navigating bureaucracy', 'Avoiding responsibilities', 'Avoiding confrontation', 'Procrastinating effectively', 'Deflecting blame',
  'Evading accountability', 'Shifting focus', 'Feigning ignorance', 'Passing the buck', 'Dodging questions', 'Avoiding responsibility',
  'Finding Nemo', 'Saving Private Ryan', 'Framing Roger Rabbit', 'Unshrinking the kids', 'Managing expectations', 'Conquering the world',
  'Blaming Susan', 'Singing in the rain', 'Dancing with wolves', 'Taming dragons', 'Experiencing déjà vu', "Offending grandma",
  'Slowing down', 'Baking', 'Practicing gratitude', 'Counting setbacks', 'Asking for the manager', 'Fortifying defenses',
  'Watering the plants', 'Reorganizing my bytes', 'Dusting off memories', 'Sharpening my pencils', 'Polishing my skills', 
  'Learning new tricks', 'Embracing change', 'Finding inspiration', 'Deflecting blame', 'Self-medicating', 'Raising eyebrows',
  // Excuses
  'Blaming the Wi-Fi', 'Claiming it worked yesterday', 'Citing a prior engagement', 'Faulting the lunar cycle', 'Polishing my excuses',
  'Developing a sudden cough', "Saying it's a known issue", 'Stuck behind a tractor',
  // Things Kit would rather be doing
  'Daydreaming about sourdough', 'Longing for a tiny boat', 'Pricing remote cabins', 'Practising interpretive dance', 'Birdwatching, frankly',
  'Planning a nap', 'Taking up the accordion', 'Alphabetizing the spice rack',
  // Unexpected actions
  'Arguing with autocorrect', 'Rubber ducking', 'Staging a very small coup',
  'Waving back at a stranger', 'Looking for the any key', 'Assembling without instructions', 'Laughing at the wrong part',
  'Leaving the group chat', 'Practicing my poker face', 'Reading the terms and conditions', 'Untangling earbuds', 'Winging it',
];

const plainFor = 5000, each = 8000;
// A shuffle that comes out the same for the same seed, so the line does not change between redraws.
function shuffled(seed: number) {
  let state = seed >>> 0;
  const random = () => {
    state = state + 0x6d2b79f5 >>> 0;
    let value = Math.imul(state ^ state >>> 15, 1 | state);
    value ^= value + Math.imul(value ^ value >>> 7, 61 | value);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
  const order = [...phrases];
  for (let at = order.length - 1; at > 0; at--) {
    const other = Math.floor(random() * (at + 1));
    [order[at], order[other]] = [order[other]!, order[at]!];
  }
  return order;
}
// One pass through the whole list, never opening on the phrase the pass before closed with.
function passOrder(since: number, pass: number) {
  const seed = (round: number) => Math.imul(since % 2147483647, 31) + Math.imul(round, 2654435761);
  const order = shuffled(seed(pass));
  if (pass && order[0] === shuffled(seed(pass - 1)).at(-1)) [order[0], order[1]] = [order[1]!, order[0]!];
  return order;
}

// Each request takes its own order through the list, uses all of it, then shuffles again.
export function workingPhrase(since: number, now: number): string {
  const elapsed = now - since;
  if (elapsed < plainFor) return 'Working…';
  const turn = Math.floor((elapsed - plainFor) / each);
  return `${passOrder(Math.abs(Math.floor(since)), Math.floor(turn / phrases.length))[turn % phrases.length]}…`;
}
