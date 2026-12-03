// Experimental design: the station pairs, the per-participant plan, and the balancing rule.
import { bestRoute, linesAt } from './scoring.mjs';

export const VERSION = 'moving-nyc-2026-12-v1';
export const MAPS = ['geographic', 'diagram'];
export const MAP_NAMES = { geographic: 'Map A', diagram: 'Map B' };   // neutral names shown to participants
export const TRIALS_PER_BLOCK = 4;

// level = fewest transfers needed. Every endpoint name is unique system-wide, so a name never
// gives away which trains stop there.
const pair = (id, level, from, fromName, fromBorough, to, toName, toBorough, tests) =>
  ({ id, level, from, fromName, fromBorough, to, toName, toBorough, tests });

export const PAIRS = [
  pair('Z1', 0, 'L29', 'Canarsie–Rockaway Pkwy', 'Brooklyn', 'L17', 'Myrtle–Wyckoff Avs', 'Brooklyn', 'Baseline: follow a single line with no branches.'),
  pair('Z2', 0, '631', 'Grand Central–42 St', 'Manhattan', '635', '14 St–Union Sq', 'Manhattan', 'Express versus local on one trunk, in the densest part of the map.'),
  pair('Z3', 0, 'G08', 'Forest Hills–71 Av', 'Queens', 'F18', 'York St', 'Brooklyn', 'Follow one line through tracks it shares with other lines across three boroughs.'),
  pair('O1', 1, '601', 'Pelham Bay Park', 'The Bronx', '414', '161 St–Yankee Stadium', 'The Bronx', 'Two nearby stations with no direct link: the route must leave the borough and return.'),
  pair('O2', 1, 'R01', 'Astoria–Ditmars Blvd', 'Queens', '702', 'Mets–Willets Point', 'Queens', 'A simple transfer at a station where the two lines share a platform.'),
  pair('O3', 1, 'R45', 'Bay Ridge–95 St', 'Brooklyn', 'D43', 'Coney Island–Stillwell Av', 'Brooklyn', 'Choosing a transfer among several lines that fan out together.'),
  pair('O4', 1, '301', 'Harlem–148 St', 'Manhattan', '117', '116 St–Columbia University', 'Manhattan', 'Doubling back: ride past the destination, then return on a parallel line.'),
  pair('O5', 1, 'D01', 'Norwood–205 St', 'The Bronx', 'M01', 'Middle Village–Metropolitan Av', 'Queens', 'A long route across four boroughs with two equally good transfer stations.'),
  pair('O6', 1, 'H11', 'Far Rockaway–Mott Av', 'Queens', 'G05', 'Jamaica Center–Parsons/Archer', 'Queens', 'The edge of the system, where the two maps differ most in shape.'),
  pair('T1', 2, 'G28', 'Nassau Av', 'Brooklyn', '628', '68 St–Hunter College', 'Manhattan', 'A short trip that still needs two transfers, with several equally good options.'),
  pair('T2', 2, '505', 'Morris Park', 'The Bronx', 'G33', 'Bedford–Nostrand Avs', 'Brooklyn', 'A long two-transfer route with one clearly best answer.'),
  pair('T3', 2, 'J31', 'Kosciuszko St', 'Brooklyn', '707', 'Junction Blvd', 'Queens', 'Linking two lines that never meet, through a third.'),
];
export const PRACTICE = [
  pair('P1', 1, 'A02', 'Inwood–207 St', 'Manhattan', '101', 'Van Cortlandt Park–242 St', 'The Bronx', 'Practice.'),
  pair('P2', 1, '247', 'Flatbush Av–Brooklyn College', 'Brooklyn', '250', 'Crown Hts–Utica Av', 'Brooklyn', 'Practice.'),
];
export const pairById = id => PAIRS.find(p => p.id === id) || PRACTICE.find(p => p.id === id);
for (const p of [...PAIRS, ...PRACTICE]) {
  const best = bestRoute(p.from, p.to);
  if (best.transfers !== p.level) throw Error(`Pair ${p.id} needs ${best.transfers} transfers, not ${p.level}`);
  p.bestStops = best.stops;
  p.hintLines = linesAt(p.from);
}

export const cellKey = t => `${t.pair}|${t.map}|${t.hint ? 'hint' : 'none'}`;

function shuffle(a, rng) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/*
 One candidate plan. Each participant gets 8 of the 12 pairs: 2 direct, 4 one-transfer, 2 two-transfer.
 Each map block holds one direct, two one-transfer and one two-transfer route, and two of its four
 routes carry the line hint. Across the session the hint is balanced within every difficulty level.
*/
function candidate(rng, firstMap) {
  const order = firstMap === 'geographic' ? ['geographic', 'diagram'] : ['diagram', 'geographic'];
  const pick = (level, n) => shuffle(PAIRS.filter(p => p.level === level), rng).slice(0, n);
  const zero = pick(0, 2), one = pick(1, 4), two = pick(2, 2);
  const flip = rng() < 0.5; // which block gets the hinted direct route (the other gets the hinted two-transfer route)
  const blocks = order.map((map, b) => {
    const hintedDirect = (b === 0) !== flip;
    return shuffle([
      { pair: zero[b].id, map, hint: hintedDirect },
      { pair: one[b * 2].id, map, hint: true },
      { pair: one[b * 2 + 1].id, map, hint: false },
      { pair: two[b].id, map, hint: !hintedDirect },
    ], rng);
  });
  return blocks.flat().map((t, i) => ({ ...t, block: Math.floor(i / TRIALS_PER_BLOCK) + 1, position: i + 1 }));
}

/*
 Balanced assignment by minimisation. `counts` maps "pair|map|hint" -> how many completed (plus a
 discounted share of started-but-unfinished) observations already exist, and "order|<map>" -> how
 many sessions started on that map. Out of many random candidate plans, keep the one whose cells are
 currently emptiest. This keeps every pair x map x hint cell and both map orders level even when
 people drop out, without a fixed rotation that drop-outs would break.
*/
export function makePlan(counts = {}, rng = Math.random) {
  const g = counts['order|geographic'] || 0, d = counts['order|diagram'] || 0;
  const firstMap = g === d ? (rng() < 0.5 ? 'geographic' : 'diagram') : g < d ? 'geographic' : 'diagram';
  let best = null, bestScore = Infinity;
  for (let i = 0; i < 400; i++) {
    const c = candidate(rng, firstMap);
    let score = 0;
    for (const t of c) {
      const n = counts[cellKey(t)] || 0, m = (counts[`${t.pair}|${t.map}|hint`] || 0) + (counts[`${t.pair}|${t.map}|none`] || 0);
      score += n * n * 4 + m * m;   // squared, so one very full cell is worse than several slightly full ones
    }
    score += rng() * 0.01;
    if (score < bestScore) { bestScore = score; best = c; }
  }
  const practice = shuffle(PRACTICE.map(p => p.id), rng);
  // Practice 1 shows the hint so participants see what it looks like; practice 2 does not.
  return { firstMap, trials: best, practice: [{ pair: practice[0], map: firstMap, hint: true, block: 1 }, { pair: practice[1], map: firstMap === 'geographic' ? 'diagram' : 'geographic', hint: false, block: 2 }] };
}

// The ordered list of steps a session goes through; trial keys are 'p1', 0-3, 'p2', 4-7.
export const TRIAL_KEYS = ['p1', '0', '1', '2', '3', 'p2', '4', '5', '6', '7'];
export function trialSpec(plan, key) {
  if (key === 'p1') return { ...plan.practice[0], practice: true };
  if (key === 'p2') return { ...plan.practice[1], practice: true };
  return { ...plan.trials[Number(key)], practice: false };
}

// What the browser is allowed to know about a trial before it is answered: no answer key.
export function publicTrial(plan, key) {
  const spec = trialSpec(plan, key), p = pairById(spec.pair);
  return {
    key, practice: spec.practice, map: spec.map, mapName: MAP_NAMES[spec.map], block: spec.block,
    number: spec.practice ? null : Number(key) + 1,
    from: { id: p.from, name: p.fromName, borough: p.fromBorough },
    to: { id: p.to, name: p.toName, borough: p.toBorough },
    hint: spec.hint ? p.hintLines : null,
  };
}

// ---------- questionnaires ----------
export const PRE_SURVEY = [
  { id: 'nyc_resident', label: 'Do you live in New York City?', options: [['current', 'Yes, I live there now'], ['past', 'Not now, but I used to'], ['never', 'No, I never have']] },
  { id: 'nyc_years', label: 'In total, how many years have you lived in New York City?', options: [['0', 'None'], ['lt1', 'Less than 1 year'], ['1to5', '1–5 years'], ['6to15', '6–15 years'], ['gt15', 'More than 15 years']] },
  { id: 'ride_frequency', label: 'How often do you ride the NYC subway?', options: [['daily', '5 or more days a week'], ['weekly', '1–4 days a week'], ['monthly', 'A few times a month'], ['rarely', 'A few times a year or less'], ['never', 'I have never ridden it']] },
  { id: 'system_knowledge', label: 'How well do you know the NYC subway system?', options: [['1', '1 – Not at all'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5 – Extremely well']] },
  { id: 'map_use', label: 'When you plan a subway trip, what do you mostly use?', options: [['app', 'A phone app (Google Maps, Citymapper, etc.)'], ['map', 'The official subway map'], ['memory', 'I know the way from memory'], ['ask', 'I ask someone'], ['na', 'I don’t ride the subway']] },
  { id: 'other_transit', label: 'How often do you use a rail or metro system in any other city?', options: [['often', 'Weekly or more'], ['sometimes', 'A few times a year'], ['never', 'Rarely or never']] },
  { id: 'age', label: 'What is your age?', options: [['18-24', '18–24'], ['25-34', '25–34'], ['35-44', '35–44'], ['45-54', '45–54'], ['55-64', '55–64'], ['65+', '65 or older'], ['na', 'Prefer not to say']] },
  { id: 'color_vision', label: 'Do you have any form of color blindness?', options: [['no', 'No'], ['yes', 'Yes'], ['unsure', 'Not sure'], ['na', 'Prefer not to say']] },
  { id: 'pointer', label: 'What are you using to move the cursor right now?', options: [['mouse', 'A mouse'], ['trackpad', 'A laptop trackpad'], ['touch', 'A touchscreen'], ['other', 'Something else']] },
];
const AGREE = [['1', 'Strongly disagree'], ['2', 'Disagree'], ['3', 'Neither'], ['4', 'Agree'], ['5', 'Strongly agree']];
export const POST_SURVEY = [
  { id: 'find_geographic', map: 'geographic', label: 'It was easy to find stations on this map.', options: AGREE },
  { id: 'plan_geographic', map: 'geographic', label: 'It was easy to work out routes on this map.', options: AGREE },
  { id: 'find_diagram', map: 'diagram', label: 'It was easy to find stations on this map.', options: AGREE },
  { id: 'plan_diagram', map: 'diagram', label: 'It was easy to work out routes on this map.', options: AGREE },
  { id: 'attention', label: 'To show you are reading carefully, please choose “Disagree” for this statement.', options: AGREE },
  { id: 'preference', label: 'If you had to plan a real trip, which map would you rather use?', options: [['geographic', 'Map A'], ['diagram', 'Map B'], ['none', 'No preference']] },
  { id: 'seen_geographic', label: 'Before today, had you used Map A?', options: [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']] },
  { id: 'seen_diagram', label: 'Before today, had you used Map B?', options: [['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']] },
  { id: 'hint_helped', label: 'On some routes you were told which trains stop at the start station. How much did that help?', options: [['1', '1 – Not at all'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5 – A great deal']] },
  { id: 'outside_help', label: 'Did you use anything besides the map on screen (an app, another map, another person)? Your answer does not affect your payment or credit.', options: [['no', 'No, only the map on screen'], ['yes', 'Yes']] },
  { id: 'interruptions', label: 'Were you interrupted or distracted during the study?', options: [['no', 'No'], ['briefly', 'Briefly'], ['yes', 'Yes, substantially']] },
];
export const QUIZ = [
  { id: 'q_goal', label: 'What makes a route the best route in this study?', options: [['a', 'It has the fewest transfers; if tied, the fewest stops'], ['b', 'It uses the most express trains'], ['c', 'It covers the shortest distance on the map']], answer: 'a' },
  { id: 'q_timer', label: 'When are you being timed?', options: [['a', 'From the moment you open the website'], ['b', 'Only while a map is on screen'], ['c', 'You are never timed']], answer: 'b' },
  { id: 'q_tools', label: 'What may you use to find stations and routes?', options: [['a', 'Any app or website'], ['b', 'Only the map shown on screen'], ['c', 'A paper map from home']], answer: 'b' },
];
