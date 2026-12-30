/**
 * The people a text box offers as someone types a tag, and the text a tag is: `@` and a nickname.
 * A tag is plain text in the post. It notifies nobody, and an agent reads it as any other word, except
 * its own, which tells it that the post is for it.
 */
import type { Shown } from './chat-people';

/** The tag being typed: where its `@` is, and the text between that and the caret. */
export interface OpenTag { at: number; typed: string }

/**
 * The tag that ends at the caret in `text`, or `undefined`. A letter, a digit or a `_` ahead of the
 * `@` makes it part of something longer, such as an email address. A space at the end closes the tag,
 * and one inside it may be part of a full name.
 */
export function openTag(text: string, caret: number): OpenTag | undefined {
  const [found, typed] = /(?<![\p{L}\p{M}\p{N}_])@((?:[^\s@](?:[^\n@]*[^\s@])?)?)$/u.exec(text.slice(0, caret)) ?? [];
  return found === undefined ? undefined : { at: caret - found.length, typed: typed! };
}

const plain = (text: string): string => text.normalize('NFC').toLocaleLowerCase();
const fullNameOf = ({ name, fullName }: Shown): string => fullName ?? name;

/** What a person's tag says after its `@`: the name a chat shows them by, or their full name where
 *  someone else in the chat is shown by the same one. */
export function tagTextOf(person: Shown, people: readonly Shown[]): string {
  const shared = people.some((other) => other !== person && plain(other.name) === plain(person.name));
  return shared ? fullNameOf(person) : person.name;
}

/**
 * Who to offer for what has been typed: each person with a word of either name that starts with it.
 * It is nobody once a whole tag is typed, since there is nothing left to choose, unless what is typed
 * could still become someone else's.
 */
export function whoToOffer(typed: string, people: readonly Shown[]): Shown[] {
  const start = ` ${plain(typed)}`;
  const found = people.filter((person) => [person.name, fullNameOf(person)].some((name) => ` ${plain(name)}`.includes(start)));
  return found.length === 1 && plain(tagTextOf(found[0]!, people)) === plain(typed) ? [] : found;
}
