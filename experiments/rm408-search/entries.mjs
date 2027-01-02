/**
 * The entries the experiment searches: recipe-like text, made by a seeded generator so that every
 * run has the same entries. No word of the vocabulary holds "peach"; the ten entries of KNOWN do.
 * Run it by itself to see the sizes, and how the text deflates beside real prose from this repo.
 */
import { deflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const words = (text) => text.trim().split(/\s+/).map((w) => w.replaceAll('_', ' '));
const FOODS = words(`almonds anchovies apples apricots artichokes arugula asparagus avocado bacon bananas barley basil beef beets blackberries
 black_beans blueberries bread_crumbs brisket broccoli brown_rice brussels_sprouts bulgur butter buttermilk butternut_squash cabbage cannellini_beans
 capers carrots cashews cauliflower celery cheddar cherries chestnuts chicken_thighs chickpeas chocolate chorizo clams coconut_milk cod coffee
 collard_greens corn cornmeal couscous crab cranberries cream cream_cheese cucumber currants dates dill duck eggplant eggs endive escarole
 fennel feta figs flank_steak flour garlic ginger goat_cheese grapefruit grapes green_beans grits ground_turkey gruyere halibut ham hazelnuts
 honey horseradish kale kidney_beans lamb leeks lemons lentils limes lobster macaroni mango maple_syrup mascarpone millet mint miso molasses
 mozzarella mushrooms mussels mustard nectarines oats okra olives onions orange_zest orzo oysters pancetta papaya parmesan parsnips peanuts pears peas pecans
 pepperoni pine_nuts pineapple pistachios plums polenta pomegranate pork_shoulder potatoes prosciutto pumpkin quinoa radishes raisins raspberries
 red_peppers rhubarb ricotta rutabaga salmon sardines sauerkraut sausage scallions scallops shallots shrimp sour_cream spinach split_peas
 strawberries sweet_potatoes swiss_chard tarragon tofu tomatillos tomatoes trout tuna turnips veal walnuts watercress white_beans wild_rice yogurt zucchini`);
const SPICES = words(`allspice bay_leaves black_pepper caraway cardamom cayenne celery_seed chili_flakes cinnamon cloves coriander cumin curry_powder
 dry_mustard fennel_seed garam_masala ground_ginger mace marjoram nutmeg oregano paprika parsley rosemary saffron sage sea_salt sumac thyme turmeric vanilla white_pepper`);
const HOW = words(`thinly_sliced finely_chopped roughly_chopped diced minced grated shredded toasted peeled halved quartered crushed softened melted chilled
 rinsed drained cubed julienned smoked roasted frozen_and_thawed picked_over packed sifted beaten zested trimmed at_room_temperature warmed`);
const UNITS = words(`cups tablespoons teaspoons ounces pounds handfuls sprigs cans jars pinches sticks slices quarts pints bunches`);
const POTS = words(`skillet Dutch_oven stockpot saucepan casserole roasting_pan sheet_pan mixing_bowl loaf_tin pie_dish slow_cooker cast-iron_pan griddle double_boiler
 enamel_pot baking_dish blender food_processor wok ramekin`);
const VERBS = words(`Stir Fold Whisk Simmer Brown Sear Toss Combine Scatter Layer Press Knead Steam Poach Braise Roast Bake Broil Reduce Blend Spoon Pour Rub Sprinkle Marinate
 Glaze Caramelize Blanch Mash Drizzle Cream Beat Arrange Strain Baste`);
const UNTIL = words(`the_edges_turn_golden it_thickens the_smell_fills_the_kitchen a_knife_slides_in_easily the_liquid_is_nearly_gone everything_is_glossy it_pulls_away_from_the_sides
 the_top_bubbles no_dry_streaks_remain the_foam_dies_down it_coats_a_spoon they_soften the_skin_crackles the_center_barely_wobbles the_color_deepens it_holds_its_shape
 the_bottom_is_crisp the_steam_clears it_doubles_in_size they_begin_to_pop the_juices_run_clear it_tastes_right_to_you`);
const PEOPLE = words(`Grandma Grandpa Aunt_Rosalie Uncle_Desmond Cousin_Beatrix Mama Papa Great-aunt_Winifred our_neighbor_Mr._Okafor Sister_Agnes my_college_roommate Nana_Lucille
 old_Mrs._Halvorsen the_twins Theo Marguerite Leopold Josephine Ignatius Clementine Barnaby Philippa Rutherford Odette Mathilda Cornelius Wilhelmina Ezekiel`);
const PLACES = words(`the_lake_house Raleigh Savannah the_church_hall Minneapolis the_farm Lisbon the_old_apartment_on_Fifth_Street Charleston Duluth the_county_fair Oaxaca
 the_cabin New_Orleans Trieste the_boarding_house Baltimore Galveston Halifax the_shore Kyoto Santa_Fe the_mountain_road Cork Buffalo`);
const WHEN = words(`every_Thanksgiving the_winter_the_pipes_froze after_the_wedding in_1962 on_Sundays before_the_war during_the_blackout for_birthdays when_school_let_out
 the_summer_of_the_drought at_harvest the_night_the_baby_came each_Easter whenever_company_came in_the_spring_of_1978 on_the_first_cold_day after_choir_practice`);
const MOODS = words(`stubborn cheerful quiet famous disastrous magnificent humble ridiculous beloved forgotten generous peculiar ordinary splendid sturdy delicate rowdy tender smoky bright
 honest lopsided patient extravagant thrifty weeknight midnight borrowed secret half-remembered`);
const DISHES = words(`soup stew casserole pie tart hash salad braise gratin chowder fritters dumplings pudding cobbler crumble roast skillet_supper pickles relish bread pancakes
 stuffing meatballs tacos risotto curry galette muffins noodles pot_roast slaw jam chutney sandwiches bake`);
const NOTE = [
  (r) => `${r(PEOPLE)} made this ${r(MOODS)} ${r(DISHES)} at ${r(PLACES)} ${r(WHEN)}, and nobody left hungry.`,
  (r) => `The card is in ${r(PEOPLE)}'s handwriting, with a stain that is probably ${r(FOODS)}.`,
  (r) => `If you run out of ${r(FOODS)}, use ${r(FOODS)} and say nothing to ${r(PEOPLE)}.`,
  (r) => `We argued about the ${r(SPICES)} for years; ${r(PEOPLE)} still leaves it out.`,
  (r) => `It keeps ${r.int(2, 9)} days in the icebox, and tastes better after ${r.int(1, 3)}.`,
  (r) => `Double it for a crowd, as ${r(PEOPLE)} did for ${r.int(12, 90)} guests in ${r(PLACES)}.`,
  (r) => `Once, ${r(WHEN)}, the ${r(POTS)} cracked and we ate ${r(FOODS)} with ${r(FOODS)} instead.`,
  (r) => `${r(PEOPLE)} learned it from ${r(PEOPLE)}, who swore by a ${r(MOODS)} hand with the ${r(SPICES)}.`,
  (r) => `Serve it with ${r(FOODS)} or a ${r(MOODS)} ${r(DISHES)}, never both.`,
];
const STEP = [
  (r) => `${r(VERBS)} the ${r(FOODS)} with ${r(FOODS)} and ${r(SPICES)} in the ${r(POTS)} until ${r(UNTIL)}, about ${r.int(3, 55)} minutes.`,
  (r) => `${r(VERBS)} in ${r.int(2, 6)} additions, scraping the ${r(POTS)}, then add the ${r(FOODS)}.`,
  (r) => `Heat the oven to ${r.int(12, 19) * 25} degrees and butter a ${r(POTS)}.`,
  (r) => `Meanwhile, ${r(VERBS).toLowerCase()} the ${r(FOODS)}; when ${r(UNTIL)}, set it aside with the ${r(SPICES)}.`,
  (r) => `Taste, then add ${r(SPICES)} or a little more ${r(FOODS)} if it seems flat.`,
  (r) => `Cover and rest ${r.int(5, 90)} minutes, or until ${r(UNTIL)}.`,
  (r) => `${r(VERBS)} everything together, top with ${r(HOW)} ${r(FOODS)}, and return it to the ${r(POTS)}.`,
];
const AMOUNT = ['1/4', '1/3', '1/2', '2/3', '3/4', '1', '1 1/2', '2', '2 1/2', '3', '4', '5', '6', '8', '12'];

/**
 * What follows each word in this repo's prose, for sentences whose words vary as real ones do. The
 * recipe sentences above repeat their few patterns, and by themselves deflate 5.6 times, where
 * real prose deflates 2.3 to 2.9 times.
 */
const FOLLOWS = new Map();
for (const file of ['vision/auth', 'vision/manifesto', 'vision/strategy', 'vision/enterprise', 'vision/_ai-security', 'vision/self-improving-platform', 'vision/agent-first-ui']) {
  const prose = readFileSync(new URL(`../../docs/${file}.md`, import.meta.url), 'utf8').replace(/^---[\s\S]*?^---/m, '').replace(/```[\s\S]*?```|`[^`]*`|\(http[^)]*\)/g, ' ');
  const run = prose.toLowerCase().match(/[a-z][a-z'’-]*[a-z]|a|[.,;:]/g).filter((w) => !w.includes('peach'));
  run.forEach((w, i) => { if (i + 1 < run.length) FOLLOWS.set(w, [...FOLLOWS.get(w) ?? [], run[i + 1]]); });
}
const STARTS = FOLLOWS.get('.').filter((w) => /[a-z]/.test(w));
/** A sentence of the repo's words, a food or a spice in place of about one word in eight. */
function sentence(r) {
  const out = [r(STARTS)];
  let last = out[0];
  for (const n = r.int(8, 20); out.length < n;) {
    last = r(FOLLOWS.get(last) ?? STARTS);
    if (last === '.') last = r(STARTS);
    if (/[.,;:]/.test(last)) { if (!/[,;:]$/.test(out.at(-1))) out[out.length - 1] += last; } else out.push(r.next() < 0.12 ? r(r.next() < 0.7 ? FOODS : SPICES) : last);
  }
  return `${capital(out.join(' ')).replace(/[,;:]$/, '')}.`;
}

function random(seed) {
  let s = seed >>> 0;
  const next = () => { // mulberry32
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = (list) => list[Math.floor(next() * list.length)];
  r.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  r.next = next;
  return r;
}
const capital = (s) => s[0].toUpperCase() + s.slice(1);
export const textBytes = (e) => Buffer.byteLength([e.title, ...e.ingredients, ...e.steps, e.note].join(''));

function entry(r, bytes) {
  const e = {
    title: capital(`${r.next() < 0.4 ? `${r(PEOPLE)}'s ` : ''}${r(MOODS)} ${r(FOODS)} and ${r(FOODS)} ${r(DISHES)}`),
    ingredients: [], steps: [], note: '',
  };
  // A quarter of the text is ingredients, a bit over half is steps, and the rest is the note.
  const size = bytes * (0.8 + r.next() * 0.4);
  const fill = (upTo, add) => { while (textBytes(e) < upTo) add(); };
  fill(size * 0.27, () => e.ingredients.push(`${r(AMOUNT)} ${r(UNITS)} ${r.next() < 0.25 ? r(SPICES) : r(FOODS)}, ${r(HOW)}`));
  fill(size * 0.8, () => e.steps.push(r.next() < 0.25 ? r(STEP)(r) : sentence(r)));
  fill(size * 0.97, () => { e.note += `${e.note ? ' ' : ''}${r.next() < 0.25 ? r(NOTE)(r) : sentence(r)}`; });
  return e;
}

/** How each entry that holds "peach" comes to hold it. */
export const KNOWN = [
  (e) => { e.title = "Grandma's peach cobbler"; },
  (e) => { e.title = 'Peach and basil galette'; },
  (e) => { e.title = 'PEACH MELBA'; },
  (e) => { e.ingredients.splice(1, 0, '6 cups peaches, peeled and sliced'); },
  (e) => { e.ingredients.push('2 tablespoons peach preserves'); },
  (e) => { e.ingredients.splice(0, 0, '4 RIPE PEACHES'); },
  (e) => { e.ingredients.push('1 can white peaches in juice'); },
  (e) => { e.steps.push('Lay the peach halves on top and serve.'); },
  (e) => { e.note += ' Also good with a peach.'; },
  (e) => { e.note += ' WORKS WITH PEACHES TOO.'; },
];

/** `count` entries of about `bytes` of text each, KNOWN's spread evenly among them. */
export function makeEntries({ count, bytes, seed }) {
  const r = random(seed);
  const all = Array.from({ length: count }, () => entry(r, bytes));
  KNOWN.forEach((change, i) => change(all[Math.floor((i + 0.5) * count / KNOWN.length)]));
  return all;
}
/** The sets the experiment measures. The seeds are arbitrary. */
export const SETS = {
  '5000x2k': { count: 5000, bytes: 2000, seed: 408 },
  '5000x500': { count: 5000, bytes: 500, seed: 409 },
  '1000x2k': { count: 1000, bytes: 2000, seed: 410 },
};
/** Which entries hold a word: worked out here from the entries themselves, apart from any page. */
export const holding = (entries, word) => entries.flatMap((e, i) =>
  [e.title, ...e.ingredients, ...e.steps, e.note].some((t) => new RegExp(word, 'i').test(t)) ? [i] : []);

if (process.argv[1]?.endsWith('entries.mjs')) {
  const ratio = (s) => +(Buffer.byteLength(s) / deflateSync(s).length).toFixed(2);
  for (const [name, set] of Object.entries(SETS)) {
    const all = makeEntries(set);
    const text = all.map((e) => [e.title, ...e.ingredients, ...e.steps, e.note].join('\n')).join('\n');
    console.log(name, { textBytesPerEntry: Math.round(all.reduce((n, e) => n + textBytes(e), 0) / all.length), textRatio: ratio(text),
      valueJsonMB: +(Buffer.byteLength(JSON.stringify(all)) / 1e6).toFixed(2),
      found: Object.fromEntries(['p', 'pe', 'pea', 'peac', 'peach'].map((w) => [w, holding(all, w).length])) });
  }
  console.log(JSON.stringify(makeEntries(SETS['5000x2k'])[7], null, 1));
  for (const f of ['docs/vision/auth.md', 'docs/vision/manifesto.md', 'website/docs/nebula/coding-your-ui.md']) {
    console.log(f, ratio(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')));
  }
}
