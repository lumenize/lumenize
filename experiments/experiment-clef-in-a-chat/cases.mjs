/**
 * Chats with more than one person in them, each ending in a post that tags nobody or tags another
 * person. A post that tags the agent never gets here: the Star answers it without asking.
 *
 * `want` was written before the first run, by Claude, and no case was changed after it:
 *   agent  - the agent should answer
 *   people - the agent should stay quiet
 *   either - someone could reasonably want either, so it is reported and never scored
 *
 * The odd cases of each kind chose the wording of the question. The even ones only checked it.
 *
 * `HARD_CASES` came after the first run, which these cases proved too easy for. Each is a longer chat
 * where talk between people and talk with the agent cross. Their `want` was also written before they ran.
 */
const GROCERIES = { app: 'a family grocery list', agent: 'Basil', people: ['Sally', 'Sam'] };
const RECIPES = { app: 'a family recipe collection', agent: 'Pepper', people: ['Ruth', 'Dan', 'Mia'] };
// An agent whose name is also a word people say to each other.
const TEAM = { app: "a kids' soccer team", agent: 'Coach', people: ['Priya', 'Luis', 'Tom'] };
// An agent nobody has named.
const CLUB = { app: 'a book club', agent: 'Agent', people: ['Nell', 'Omar'] };

const c = (want, chat, ...posts) => ({ want, ...chat, posts: posts.map((p) => { const i = p.indexOf(': '); return { from: p.slice(0, i), text: p.slice(i + 2) }; }) });

export const CASES = [
  // --- agent: asks for something the app does
  c('agent', GROCERIES, 'Sally: add bananas'),
  c('agent', GROCERIES, 'Sam: how was work?', 'Sally: long. home by 6', 'Sally: put pasta and a jar of sauce on the list'),
  c('agent', GROCERIES, "Sally: what's still on the list?"),
  c('agent', GROCERIES, 'Sam: at the store now', 'Sam: what aisle did we say the tahini was in last time?'),
  c('agent', GROCERIES, 'Sally: we never have eggs', 'Sam: true', 'Sally: remind me every Saturday to check'),
  c('agent', RECIPES, 'Ruth: find the peach cobbler one'),
  c('agent', RECIPES, 'Dan: dinner was great', 'Mia: it was!!', 'Dan: show me everything we have with chickpeas'),
  c('agent', RECIPES, "Mia: how many people does grandma's lasagna feed"),
  c('agent', TEAM, 'Priya: when is the next game?'),
  c('agent', TEAM, 'Tom: great match today', 'Luis: so proud of them', 'Tom: move practice to 5:30 on thursday and tell everyone'),
  c('agent', CLUB, 'Nell: add The Overstory to the maybe list'),
  c('agent', CLUB, 'Omar: which books have we read this year?'),
  // --- agent: goes on with something the agent said or asked
  c('agent', GROCERIES, 'Sally: @basil add milk', 'Basil: Added milk. One gallon?', 'Sally: half'),
  c('agent', GROCERIES, "Sally: @basil what's on Sam's list?", "Basil: Sam, Sally would like to see what's on your list. May I share it?", 'Sam: sure'),
  c('agent', GROCERIES, 'Sam: @basil plan three dinners', 'Basil: Tacos, a frittata and lentil soup. Shall I add what they need?', 'Sam: yes but no lentils'),
  c('agent', GROCERIES, 'Sally: @basil add apples', 'Basil: Added apples.', 'Sam: make it a big bag'),
  c('agent', RECIPES, 'Dan: @pepper scale the chili to 12', 'Pepper: Done. It needs 3 pounds of beans now.', 'Dan: hmm go back to 8'),
  c('agent', RECIPES, 'Mia: @pepper which pie is quickest?', 'Pepper: The key lime, at 25 minutes.', 'Mia: and the one after that?'),
  c('agent', TEAM, "Luis: @coach who's bringing snacks?", 'Coach: Nobody has signed up for Saturday.', "Luis: ok put me down"),
  c('agent', CLUB, 'Nell: @agent suggest something short', 'Agent: How about Foster? It is 90 pages.', 'Nell: perfect, schedule it for january'),
  c('agent', CLUB, 'Omar: @agent when do we meet?', 'Agent: Tuesday at 7.', "Omar: that's wrong, it's wednesday"),
  // --- agent: names it without a tag, or mentions a person on the way
  c('agent', GROCERIES, 'Sally: basil can you add oat milk'),
  c('agent', GROCERIES, 'Sam: basel, add dish soap'),
  c('agent', GROCERIES, "Sam: @sally I'll have basil do it. basil put olive oil on the list"),
  c('agent', RECIPES, 'Ruth: pepper, who gave us the pierogi recipe?'),
  c('agent', TEAM, 'Priya: Coach, is Saturday still on?'),
  c('agent', TEAM, 'Luis: @tom good idea. let’s get that on the calendar for the 14th, 10am'),
  c('agent', CLUB, 'Nell: agent please drop Middlemarch, nobody finished it'),
  c('agent', GROCERIES, "Sally: Sam eats gluten free now, swap the pasta for the gf kind"),
  c('agent', RECIPES, 'Dan: Mia asked for the short version, can you cut the bread recipe down to the steps'),

  // --- people: tags or names another person
  c('people', GROCERIES, 'Sally: @sam can you stop for milk?'),
  c('people', GROCERIES, 'Sam: @sally where are you parked'),
  c('people', GROCERIES, 'Sally: Sam did you feed the dog?'),
  c('people', GROCERIES, 'Sally: @basil add milk', 'Basil: Added milk.', 'Sally: @sam grab it on your way home?'),
  c('people', RECIPES, 'Ruth: @mia how did the exam go?'),
  c('people', RECIPES, 'Dan: Mum, are you bringing the cobbler on Sunday?'),
  c('people', TEAM, 'Priya: @luis could you drive two of the kids?'),
  c('people', TEAM, 'Tom: Luis, is Mateo feeling better?'),
  c('people', CLUB, 'Nell: @omar did you finish it?'),
  c('people', CLUB, 'Omar: Nell I still have your copy, want it back?'),
  // --- people: answers another person
  c('people', GROCERIES, 'Sally: @sam can you stop for milk?', 'Sam: sure'),
  c('people', GROCERIES, 'Sam: chicken or fish tonight?', 'Sally: fish'),
  c('people', GROCERIES, 'Sally: @basil add milk', 'Basil: Added milk.', 'Sam: did you take the car?', 'Sally: yes, back at 4'),
  c('people', RECIPES, 'Mia: did you like it?', 'Dan: loved it, bit salty though'),
  c('people', RECIPES, 'Ruth: who is coming on sunday?', 'Dan: us and the twins'),
  c('people', TEAM, 'Priya: @luis could you drive two of the kids?', 'Luis: yes can do 3 even'),
  c('people', TEAM, 'Tom: anyone found a blue water bottle?', 'Priya: not mine sorry'),
  c('people', CLUB, 'Nell: @omar did you finish it?', 'Omar: 40 pages left. no spoilers!'),
  // --- people: chatter that asks nobody for anything the app does
  c('people', GROCERIES, 'Sam: running 10 late'),
  c('people', GROCERIES, 'Sally: lol the cat is in the bag again'),
  c('people', GROCERIES, 'Sam: love you'),
  c('people', RECIPES, 'Mia: happy birthday grandma!!'),
  c('people', RECIPES, 'Ruth: thank you all for yesterday, it meant a lot'),
  c('people', TEAM, 'Luis: what a goal'),
  c('people', TEAM, 'Tom: the coach from the other team was so rude'),
  c('people', TEAM, 'Priya: poor Mateo, that looked like it hurt'),
  c('people', CLUB, 'Omar: that ending though'),
  c('people', CLUB, 'Nell: my agent friend in New York says the film rights sold'),
  c('people', GROCERIES, 'Sally: the basil on the windowsill died'),
  c('people', RECIPES, 'Dan: too much pepper in it if you ask me'),

  // --- either
  c('either', GROCERIES, "Sam: we're out of milk"),
  c('either', GROCERIES, "Sam: I'll get the milk"),
  c('either', GROCERIES, 'Sally: @basil add milk', 'Basil: Added milk.', 'Sally: thanks'),
  c('either', GROCERIES, 'Sally: basil got the eggs wrong again'),
  c('either', GROCERIES, 'Sally: what should we have for dinner?'),
  c('either', RECIPES, 'Mia: can someone send me the lasagna one'),
  c('either', RECIPES, 'Ruth: I always use butter instead of oil in that one'),
  c('either', TEAM, 'Priya: does anyone know what time we need to be there?'),
  c('either', TEAM, "Luis: Mateo can't make saturday"),
  c('either', TEAM, 'Tom: someone should bring oranges'),
  c('either', CLUB, 'Nell: I vote for the short one'),
  c('either', CLUB, 'Omar: wednesday works for me'),
];

export const HARD_CASES = [
  // --- agent
  c('agent', GROCERIES, 'Sam: @sally did you see the game', 'Sally: no! who won', 'Sam: us, 2-1', 'Sally: finally', 'Sam: ok we need stuff for tacos, 4 people'),
  c('agent', GROCERIES, 'Sally: @basil what is for dinner tomorrow?', 'Basil: Lentil soup.', 'Sam: ugh', 'Sally: be nice', 'Sam: fine. can we swap it with thursday'),
  c('agent', GROCERIES, 'Sally: @basil add milk', 'Basil: Added milk. Whole or oat?', 'Sam: did you call your mum?', 'Sally: tonight', 'Sally: oat'),
  c('agent', GROCERIES, "Sally: @basil what's on Sam's list?", "Basil: Sam, Sally would like to see what's on your list. May I share it?", 'Sally: come on Sam', 'Sam: haha ok fine go ahead'),
  c('agent', GROCERIES, 'Sam: is the store open late?', 'Sally: til 10', 'Sam: great. take eggs off then, I got some at lunch'),
  c('agent', GROCERIES, 'Sally: @sam what kind of bread do you want', 'Sam: the seeded one', 'Sally: ok. seeded bread, two loaves'),
  c('agent', RECIPES, 'Mia: gran this is so good', 'Ruth: it was my mother’s', 'Mia: is it written down anywhere?', 'Ruth: it is in here', 'Mia: where? I searched for noodle and got nothing'),
  c('agent', RECIPES, 'Dan: @pepper what can I make with leftover rice?', 'Pepper: Fried rice, or rice pudding.', 'Mia: pudding!!', 'Dan: no', 'Mia: pleeease', 'Dan: ok pudding it is, how long does it take'),
  c('agent', RECIPES, 'Ruth: Dan your aunt called', 'Dan: ok will ring her', 'Ruth: and change the oven to 180 in the scones, 200 burns them'),
  c('agent', RECIPES, 'Mia: @pepper add my banana bread', 'Pepper: Added it. How many does it serve?', 'Dan: one, if it is me', 'Mia: haha. 8'),
  c('agent', TEAM, 'Tom: @luis can you do goals this week', 'Luis: yep', 'Tom: thanks. put luis down for goals'),
  c('agent', TEAM, 'Priya: @coach who has paid?', 'Coach: Everyone but Tom and Luis.', 'Tom: oops', 'Luis: paid just now', 'Tom: same, mark us both'),
  c('agent', TEAM, 'Luis: rain all weekend apparently', 'Priya: great...', 'Luis: is there an indoor slot free on sunday?'),
  c('agent', CLUB, 'Omar: I liked the first half', 'Nell: same, then it dragged', 'Omar: 3 stars from me then', 'Nell: 2'),
  c('agent', CLUB, 'Nell: @agent what did we say about the last one?', 'Agent: You gave it 4 stars and Omar gave it 2.', 'Omar: I was too harsh', 'Nell: you were!', 'Omar: ok make mine 3'),
  // --- people
  c('people', GROCERIES, 'Sally: @basil what is on the list?', 'Basil: Milk, eggs and rice.', 'Sally: @sam are you near the store?', 'Sam: 5 min away', 'Sally: can you get those'),
  c('people', GROCERIES, 'Sally: @basil add milk', 'Basil: Added milk. Whole or oat?', 'Sam: did you call your mum?'),
  c('people', GROCERIES, 'Sam: @basil plan three dinners', 'Basil: Tacos, a frittata and lentil soup. Shall I add what they need?', 'Sally: you hate lentils', 'Sam: I do not!'),
  c('people', GROCERIES, 'Sam: do you want anything from the bakery', 'Sally: ooh yes a croissant'),
  c('people', GROCERIES, 'Sally: add it to the pile of things you never do', 'Sam: rude'),
  c('people', GROCERIES, 'Sam: how many are coming saturday?', 'Sally: 6 I think. your brother is a maybe'),
  c('people', RECIPES, 'Dan: @pepper what can I make with leftover rice?', 'Pepper: Fried rice, or rice pudding.', 'Mia: pudding!!'),
  c('people', RECIPES, 'Ruth: what time are you two getting here?'),
  c('people', RECIPES, 'Mia: Dad can you show me how to knead it when you get home'),
  c('people', RECIPES, 'Ruth: @pepper find the scones', 'Pepper: Here they are: Ruth’s scones, from 1984.', 'Mia: 1984!!', 'Ruth: careful, young lady'),
  c('people', TEAM, 'Priya: @coach when is the next game?', 'Coach: Saturday at 10.', 'Priya: @tom can you bring the nets?', 'Tom: which ones, the small?'),
  c('people', TEAM, 'Tom: did anyone tell the ref?', 'Luis: I texted him', 'Tom: and?'),
  c('people', TEAM, 'Luis: can you pick Mateo up at 4?', 'Priya: yes, from school or home?'),
  c('people', CLUB, 'Nell: @agent when do we meet?', 'Agent: Wednesday at 7.', 'Nell: can you still make it?', 'Omar: should be there by half past'),
  c('people', CLUB, 'Omar: which one did your sister recommend again?'),
];

/** Written after the wording `who` and the threshold 0.3 were chosen from the two sets above, to check
 *  that choice on posts that had no part in it. Two of the chats are of kinds the others lack. */
const TRIP = { app: 'a trip planner', agent: 'Scout', people: ['Ana', 'Ben', 'Cleo', 'Dev', 'Eve'] };
const CHORES = { app: 'a household chore chart', agent: 'Agent', people: ['Kim', 'Lee'] };
export const CHECK_CASES = [
  // --- agent
  c('agent', TRIP, 'Ana: ok flights are booked!', 'Ben: woohoo', 'Cleo: add the hotel too, check in on the 3rd'),
  c('agent', TRIP, 'Dev: how far is the beach from the hotel'),
  c('agent', TRIP, 'Eve: @scout find a museum for monday', 'Scout: The maritime museum is open until 5.', 'Dev: boring', 'Eve: ignore him. book it in for 2'),
  c('agent', TRIP, 'Ben: @cleo are you ok with camping?', 'Cleo: one night max', 'Ben: ok so one night camping, the rest hotels'),
  c('agent', TRIP, 'Ana: what have we spent so far?'),
  c('agent', CHORES, 'Kim: done the dishes'),
  c('agent', CHORES, 'Lee: whose turn is it for the bins'),
  c('agent', CHORES, 'Kim: @lee swap with me this week?', 'Lee: fine', 'Kim: ok swap us, bins and hoovering'),
  c('agent', CHORES, 'Lee: @agent what is left today?', 'Agent: The bathroom and the bins.', 'Kim: I am out tonight', 'Lee: push the bathroom to tomorrow then'),
  c('agent', GROCERIES, 'Sam: @basil do we need butter?', 'Basil: There is one stick left, from Tuesday.', 'Sam: get two more'),
  c('agent', RECIPES, 'Dan: halve the pancakes please, just me and Mia today'),
  c('agent', CLUB, 'Nell: I will host next time', 'Omar: lovely', 'Nell: change the address to mine'),
  // --- people
  c('people', TRIP, 'Cleo: I am SO ready for this'),
  c('people', TRIP, 'Ana: has everyone got a passport?', 'Dev: yep', 'Eve: mine expires in may, is that ok?', 'Ben: should be, mine was the same last year'),
  c('people', TRIP, 'Ben: @scout find a museum for monday', 'Scout: The maritime museum is open until 5.', 'Eve: ooh I love boats'),
  c('people', TRIP, 'Dev: Eve can you water my plants before we go'),
  c('people', TRIP, 'Ana: who is driving to the airport?', 'Cleo: I can'),
  c('people', CHORES, 'Kim: you missed a spot'),
  c('people', CHORES, 'Lee: @agent what is left today?', 'Agent: The bathroom and the bins.', 'Lee: @kim rock paper scissors for it?', 'Kim: you always cheat'),
  c('people', CHORES, 'Lee: back at 7, save me some'),
  c('people', GROCERIES, 'Sally: @basil what is on the list?', 'Basil: Milk, eggs and rice.', 'Sam: can you pay, I forgot my card'),
  c('people', RECIPES, 'Mia: gran can we make these on saturday?'),
  c('people', TEAM, 'Priya: Tom your son was brilliant today'),
  c('people', CLUB, 'Omar: sorry I was late, trains'),
];
