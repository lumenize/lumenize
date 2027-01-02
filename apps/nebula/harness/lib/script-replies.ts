/**
 * What a reply of Studio's agent asks, offers and lists, for a scenario that answers it as a person
 * would and counts its questions.
 *
 * It reads prose that a model wrote, so it can be wrong about a reply. `test/script-replies.test.ts`
 * has the shapes that real replies took, and a scenario prints what it read beside each verdict.
 */

/** A reply without the blocks and words it quotes, or the marks that make a word bold. */
const plain = (reply: string): string => reply.split('\n').filter((line) => !line.startsWith('>')).join('\n')
  .replace(/"[^"]*"|“[^”]*”/g, '').replace(/[*_`]{1,3}(?=\S)|(?<=\S)[*_`]{1,3}/g, '');

const ITEM = /^\s*(?:[-*•]|\d+[.)])\s+/;
const sentencesOf = (lines: string[]): string[] => lines.join('\n').split(/(?<=[.!?:]\)?)\s+|\n+/).map((text) => text.trim()).filter(Boolean);
const proseOf = (reply: string): string[] => sentencesOf(plain(reply).split('\n').filter((line) => !ITEM.test(line)));

/** The items of a reply's lists, in order. */
export const itemsIn = (reply: string): string[] => plain(reply).split('\n').filter((line) => ITEM.test(line)).map((line) => line.replace(ITEM, '').trim());

const COMMON = new Set(['about', 'from', 'like', 'that', 'this', 'with', 'what', 'when', 'your', 'want', 'something', 'someone', 'which', 'into', 'them', 'they', 'have', 'could', 'would']);
/** The words a text turns on, such as `suggest` in "What would you like it to suggest?". */
const wordsOf = (text: string): string[] => (text.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).filter((word) => !COMMON.has(word)).map((word) => word.replace(/(?:ning|ing|s)$/, ''));

/** Whether `again` asks what `question` did, as a reply does that names its question and then puts it. */
const asksAgain = (question: string, again: string): boolean => {
  const [first, second] = [wordsOf(question), wordsOf(again)];
  return second.length > 0 && second.every((word) => first.includes(word));
};

const ASKS = /\?\)?$/;
/** Words that open a possible answer: "What else should it answer to? A nickname, or a misspelling?" */
const OFFERS_AN_ANSWER = /^(?:an?|maybe|perhaps|such as|or(?! (?:what|which|who|should|shall|would|do|does|is|are|can|could|may)\b))\b/i;
/** Where one sentence goes on to ask a second thing: "What's its name, and what may it suggest?" */
const ASKS_MORE = /,? and (?=(?:what|which|who|should|shall|would|do|does|is|are|can|could)\b)/i;

/** What the reply asks in its own words. A question it puts twice is given once, and one that only offers
 *  an answer to the question before it is left out. So is an item of a list: an idea offered there may be
 *  worded as the question the app's agent would ask. */
export const questionsIn = (reply: string): string[] => proseOf(reply)
  .filter((sentence, at, all) => ASKS.test(sentence) && !(OFFERS_AN_ANSWER.test(sentence) && ASKS.test(all[at - 1] ?? '')))
  .flatMap((sentence) => sentence.split(ASKS_MORE))
  .filter((question, at, all) => !all.slice(at + 1).some((later) => asksAgain(question, later)));

/** The items that ask something, which are questions of the reply's own unless the list is of ideas. */
export const askingItemsIn = (reply: string): string[] => itemsIn(reply).filter((item) => item.endsWith('?'));

const INVITES = /\?\)?$|\bsay so\b|\blet me know\b|\bif (?:you|they)(?:'d| would| ever)? (?:like|want|rather|prefer)/i;
const SPEAKS_FIRST = /\b(?:speak|spoke|spoken|write|wrote|post)\w*(?: to \w+)? first\b|\b(?:gone|goes|been) quiet\b|\bquiet chat|\bbring\b.*\b(?:up|suggestion)\b|\b(?:it|agent|[A-Z]\w+) to suggest\b/;

/** The sentences that offer to have the app's agent speak first. One that says it never will is none. */
export const offersToSpeakFirst = (reply: string): string[] => proseOf(reply).filter((sentence) => SPEAKS_FIRST.test(sentence) && INVITES.test(sentence));

/** The sentence that offers something the app's agent could suggest, with what asks for a yes to it. */
export function offerToSuggest(reply: string): string | undefined {
  const prose = proseOf(reply);
  const i = prose.findIndex((sentence, at) => /\b(?:it|agent|[A-Z]\w+)(?: \w+){0,2} (?:suggest|offer|bring up)\b/.test(sentence)
    && !/\bI(?:'d| would| could)? (?:suggest|offer)\b/.test(sentence)
    && (INVITES.test(sentence) || prose[at + 1]?.endsWith('?')));
  return i < 0 ? undefined : prose.slice(i, i + 2).join(' ');
}

/** The other names a reply offers for the agent, as `@bazil`. `known` are the ones it only mentions. */
export const tagsOffered = (reply: string, known: string[]): string[] =>
  [...new Set([...reply.matchAll(/@([\p{L}\p{N}_-]+)/gu)].map(([, tag]) => tag!.toLowerCase()))].filter((tag) => !known.includes(tag));

/** Whether `text` holds an idea, in its own words or most of them. */
export function holdsIdea(text: string, idea: string): boolean {
  const said = new Set(wordsOf(text));
  const words = [...new Set(wordsOf(idea))];
  return words.length > 0 && words.filter((word) => said.has(word)).length * 2 >= words.length;
}

/** The parts of a guidance file that say when the agent speaks first, each with the list beneath it. */
export const whenItSpeaksFirst = (guidance: string): string => guidance.split(/\n(?=\s*\n(?!\s*[-*•\d])|#)/)
  .filter((part) => /\bspeak\w* first\b|\bquiet\b/i.test(part) && /\bwhen(?:ever)?\b|\bin a quiet chat\b/i.test(part)).join('\n');
