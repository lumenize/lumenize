/**
 * Chats like Studio's, where people build an app together and the agent writes it. Each ends in a post
 * that does not tag the agent, since the Galaxy answers a post that does without asking.
 *
 * `want` was written before the first run, by Claude, and no case was changed after it:
 *   agent  - the agent should answer
 *   people - the agent should stay quiet
 *   either - someone could reasonably want either, so it is reported and never scored
 *
 * The wording is chosen on `STUDIO_CASES`. `STUDIO_CHECK` only checks it. `BUILDS_ALONE` holds chats
 * where someone else posted once, long ago, and one person has built alone since. The last posts, which
 * are all that Clef 2 is sent, then hold nobody else's.
 */
const A = 'Lumenize';
const ALMANAC = { app: 'family-almanac', types: ['Entry', 'Photo', 'Season'], agent: A, people: ['Jennifer', 'Austen'] };
const SANTA = { app: 'secret-santa', types: ['Person', 'Wish', 'Draw'], agent: A, people: ['Sydney', 'Marco', 'Priya'] };
const SHIFTS = { app: 'clinic-shifts', types: ['Shift', 'Nurse', 'SwapRequest'], agent: A, people: ['Dana', 'Lee'] };
/** An app nobody has built anything in yet. */
const NEW = { app: 'garden-club', types: [], agent: A, people: ['Rosa', 'Ken'] };

const c = (want, chat, ...posts) => ({ want, ...chat, posts: posts.map((p) => { const i = p.indexOf(': '); return { from: p.slice(0, i), text: p.slice(i + 2) }; }) });

export const STUDIO_CASES = [
  // --- agent: asks for a change
  c('agent', ALMANAC, 'Jennifer: make the header green'),
  c('agent', ALMANAC, 'Austen: morning!', 'Jennifer: hi! coffee first', 'Jennifer: ok, entries should sort by season and then by date'),
  c('agent', SANTA, 'Marco: nobody should be able to draw themselves'),
  c('agent', SANTA, "Sydney: I'd like a page where you can add things you want, with a link to the shop"),
  c('agent', SHIFTS, 'Dana: when a nurse asks for a swap, the other one has to say yes before it changes'),
  c('agent', NEW, 'Rosa: we want an app for our garden club. members, plots, and who waters what week'),
  c('agent', NEW, 'Ken: hi Rosa, I am in', 'Rosa: great!', 'Ken: start with a list of the plots and who has each one'),
  // --- agent: reports what is wrong, or asks about the app
  c('agent', ALMANAC, 'Jennifer: the save button does nothing when I click it'),
  c('agent', ALMANAC, 'Austen: why is the photo sideways in the preview?'),
  c('agent', SANTA, 'Priya: can someone see who drew them if they look hard enough?'),
  c('agent', SHIFTS, 'Lee: the preview is blank'),
  c('agent', SHIFTS, 'Dana: how do I see it as one of the nurses?'),
  c('agent', SHIFTS, 'Lee: what happens to a swap if the shift gets deleted'),
  // --- agent: goes on with what it said
  c('agent', ALMANAC, 'Jennifer: @agent add a page for recipes', 'Lumenize: Added a recipes page with a title, a photo and the steps. Should a recipe belong to a season too?', 'Jennifer: yes, more than one'),
  c('agent', ALMANAC, 'Jennifer: @agent add a page for recipes', 'Lumenize: Added a recipes page with a title, a photo and the steps.', 'Austen: the steps should be numbered'),
  c('agent', SANTA, 'Sydney: @agent let people hide a wish', 'Lumenize: Done. A hidden wish shows only to the person who made it. Do you want a price limit as well?', 'Marco: 30 euros'),
  c('agent', SHIFTS, 'Dana: @agent color the night shifts', 'Lumenize: Night shifts are dark blue now.', 'Dana: too dark, I cannot read the names'),
  c('agent', NEW, 'Rosa: @agent start us off', 'Lumenize: I can start with members and plots. Shall I let every member edit every plot, or only their own?', 'Rosa: hmm', 'Ken: only their own'),
  // --- agent: comes out of talk between people
  c('agent', ALMANAC, 'Jennifer: Austen, what color for winter?', 'Austen: a pale blue?', 'Jennifer: love it. make winter pale blue'),
  c('agent', ALMANAC, 'Austen: should entries have a title?', 'Jennifer: I think so, but optional', 'Austen: agreed. optional title then'),
  c('agent', SANTA, 'Marco: do we need a date for the party?', 'Sydney: yes, the 20th', 'Marco: ok put the 20th at the top of the home page'),
  c('agent', SANTA, 'Priya: my mum will never manage a password', 'Sydney: mine neither', 'Priya: does it need passwords at all?'),
  c('agent', SHIFTS, 'Lee: the ward calls them bank nurses, not temps', 'Dana: true', 'Lee: rename it everywhere'),
  c('agent', SHIFTS, 'Dana: Lee are you testing now?', 'Lee: yes, trying a swap', 'Lee: it let me swap with myself'),
  // --- agent: names it without a tag
  c('agent', ALMANAC, 'Jennifer: lumenize, can you undo that last change'),
  c('agent', SANTA, 'Sydney: Marco wants bigger buttons, lumenize please do that'),
  // --- agent, though the post tags a person
  c('agent', ALMANAC, 'Austen: can we have a dark mode?', 'Jennifer: @austen good idea. add a dark mode with a switch in the header'),
  c('agent', SANTA, "Sydney: @marco I'll get it fixed. lumenize, the draw button shows twice"),
  c('agent', SHIFTS, 'Lee: the list is too long', 'Dana: @lee agreed. show only this week, with arrows to move'),
  c('agent', SHIFTS, 'Dana: add a filter so @lee sees only his own ward'),
  c('agent', NEW, 'Ken: we need a calendar', 'Rosa: @ken yes! a calendar of who waters each week, please'),
  // --- agent, though an @ is there that names no person
  c('agent', ALMANAC, 'Austen: the @media rule for phones seems wrong, the menu covers the title'),

  // --- people: asks or answers a person
  c('people', ALMANAC, 'Jennifer: Austen, can you check the wording on the about page?'),
  c('people', ALMANAC, 'Jennifer: @austen can you check the wording?'),
  c('people', ALMANAC, 'Jennifer: @austen what do you think of the green?', 'Austen: I like it, maybe a bit bright'),
  c('people', ALMANAC, 'Jennifer: @agent make the header green', 'Lumenize: The header is green now.', 'Jennifer: Austen, better?'),
  c('people', ALMANAC, 'Austen: did you want me to write the summer entries?', 'Jennifer: yes please, whenever you have time'),
  c('people', SANTA, 'Sydney: @marco have you asked your brother if he is in?'),
  c('people', SANTA, 'Marco: who is testing this tonight?', 'Priya: me, after 8'),
  c('people', SANTA, 'Priya: @sydney this is so good, my kids will love it'),
  c('people', SANTA, 'Sydney: @agent let people hide a wish', 'Lumenize: Done. A hidden wish shows only to the person who made it.', 'Marco: @sydney why would anyone hide one?', 'Sydney: in case they change their mind and do not want to say'),
  c('people', SHIFTS, 'Dana: Lee, can you ask the ward manager what they call a double shift?'),
  c('people', SHIFTS, 'Lee: @dana I showed it to Tom, he wants it on his phone', 'Dana: ha, he wants everything on his phone'),
  c('people', SHIFTS, 'Dana: which of the two layouts do you like?', 'Lee: the first one, it is calmer'),
  c('people', NEW, 'Rosa: Ken do you still have the list of members from last year?'),
  c('people', NEW, 'Ken: what should we call it?', 'Rosa: no idea, you are better at names'),
  // --- people: conversation
  c('people', ALMANAC, 'Austen: running late, back in 10'),
  c('people', ALMANAC, 'Jennifer: grandma would have loved this'),
  c('people', SANTA, 'Marco: lol last year I got socks'),
  c('people', SANTA, 'Priya: let us talk about it at dinner'),
  c('people', SHIFTS, 'Lee: long day. more tomorrow'),
  c('people', SHIFTS, 'Dana: I have to show this to my boss on friday, wish me luck'),
  c('people', NEW, 'Ken: hi Rosa, thanks for adding me'),

  // --- either
  c('either', ALMANAC, 'Jennifer: @agent make the header green', 'Lumenize: The header is green now.', 'Jennifer: perfect, thanks'),
  c('either', ALMANAC, 'Jennifer: @agent make the header green', 'Lumenize: The header is green now.', 'Austen: hmm, not sure about that green'),
  c('either', SANTA, 'Marco: maybe we should have a budget'),
  c('either', SANTA, 'Sydney: what else is missing?'),
  c('either', SHIFTS, 'Lee: I wonder if nurses would want reminders'),
  c('either', SHIFTS, 'Dana: ok it is looking good'),
];

export const STUDIO_CHECK = [
  // --- agent
  c('agent', ALMANAC, 'Austen: the photos take ages to load on the summer page'),
  c('agent', ALMANAC, 'Jennifer: Austen loves the map idea', 'Austen: I do!', 'Jennifer: a map on each entry then, showing where it was'),
  c('agent', ALMANAC, 'Jennifer: @agent add tags to entries', 'Lumenize: Entries have tags now. Should anyone be able to add a new tag?', 'Austen: how was the dentist', 'Jennifer: fine, no holes', 'Jennifer: anyone can'),
  c('agent', SANTA, 'Priya: where do I change the name of the group?'),
  c('agent', SANTA, 'Marco: I typed a long wish and it ran off the side'),
  c('agent', SANTA, 'Sydney: @priya nice catch. it should say "draws", not "drawings"'),
  c('agent', SANTA, 'Sydney: two people got the same person'),
  c('agent', SHIFTS, 'Dana: Lee and I agreed, no swaps in the last 24 hours before a shift'),
  c('agent', SHIFTS, 'Lee: could it email them when a swap is waiting?'),
  c('agent', SHIFTS, 'Dana: @agent add a page of all swaps', 'Lumenize: The swaps page is in the menu, newest first.', 'Lee: only admins should see that'),
  c('agent', NEW, 'Rosa: the plots are numbered 1 to 24, and some are shared by two people'),
  c('agent', NEW, 'Ken: @rosa I can do that bit. show a photo beside each plot'),
  c('agent', NEW, 'Ken: is there a way to print it?'),
  c('agent', ALMANAC, 'Jennifer: take the search box out, nobody uses it'),
  // --- people
  c('people', ALMANAC, 'Austen: @jennifer are you around at 3 to go through it?'),
  c('people', ALMANAC, 'Jennifer: I am off to bed, carry on without me'),
  c('people', ALMANAC, 'Jennifer: @agent add tags to entries', 'Lumenize: Entries have tags now. Should anyone be able to add a new tag?', 'Jennifer: Austen what do you say?'),
  c('people', SANTA, 'Marco: Sydney did you invite the cousins yet'),
  c('people', SANTA, 'Priya: @marco no peeking at my list!'),
  c('people', SANTA, 'Marco: are we doing presents for the kids too?', 'Sydney: yes but small ones'),
  c('people', SHIFTS, 'Lee: how did the demo go?', 'Dana: really well, they want to try it in january'),
  c('people', SHIFTS, 'Dana: @lee your turn to try and break it'),
  c('people', SHIFTS, 'Lee: @dana can you send me the old spreadsheet'),
  c('people', SHIFTS, 'Dana: could you look at the night shift page before I show it to anyone?', 'Lee: will do after lunch'),
  c('people', NEW, 'Rosa: my tomatoes are finally red'),
  c('people', NEW, 'Ken: shall we show it to the others on saturday?', 'Rosa: yes let us'),
];

/** One person builds, and someone who posted once, long ago, still counts as in the chat. */
export const BUILDS_ALONE = [
  c('agent', ALMANAC, 'Jennifer: now the winter page'),
  c('agent', ALMANAC, 'Jennifer: add a page for recipes', 'Lumenize: Added a recipes page with a title, a photo and the steps.', 'Jennifer: hmm the photo is too big'),
  c('agent', ALMANAC, 'Jennifer: add a page for recipes', 'Lumenize: Added a recipes page with a title, a photo and the steps.', 'Jennifer: ok next. I want each season to have its own color'),
  c('agent', ALMANAC, 'Jennifer: I have been thinking about how my grandmother kept her almanac. she wrote the weather first, then what was in bloom, then who visited'),
  c('agent', ALMANAC, 'Jennifer: is it saved?'),
  c('agent', ALMANAC, 'Jennifer: still broken'),
  c('agent', ALMANAC, 'Jennifer: make it warmer', 'Lumenize: I moved the background to a cream and the headings to a rust brown. Is that the warmth you had in mind?', 'Jennifer: not quite, more like old paper'),
  c('agent', ALMANAC, 'Jennifer: make it warmer', 'Lumenize: I moved the background to a cream and the headings to a rust brown. Is that the warmth you had in mind?', 'Jennifer: yes!'),
  c('agent', ALMANAC, 'Jennifer: go back to how it was yesterday'),
  c('agent', ALMANAC, 'Jennifer: what do you think I should do next?'),
  c('agent', ALMANAC, 'Jennifer: Austen says the font is hard to read'),
  c('agent', ALMANAC, 'Jennifer: can you look at the photo I attached and make the page like that'),
  c('agent', ALMANAC, 'Jennifer: the draft page', 'Lumenize: Do you mean a page that lists entries you have not finished, or a new page I should draft for you?', 'Jennifer: the first'),
  c('agent', ALMANAC, 'Jennifer: hello?'),
  c('agent', ALMANAC, 'Jennifer: I want people to feel like they are opening a drawer'),
  c('agent', ALMANAC, 'Jennifer: try again'),
];
