/**
 * written-since — what a turn's model is told of who has answered the agent's own posts, for an app's
 * agent and for Studio's.
 */
import { answeredPosts, byMoment, writtenByAgent, type Resources } from '@lumenize/resources';
import { asMessages, postsIn, type Post, type TurnAt } from './agent-turn';

/** A post's text and the name of each of its files, since a post may hold a file and no text. */
export const withFileNames = ({ content, attachments = [] }: Post['value']): string => [content, ...attachments.map(({ name }) => `[${name}]`)].join(' ').trim();

/** How much {@link writtenSince} says: the newest few of the agent's own posts, and the newest few that
 *  each person wrote after one. A long post of the agent's is cut to its end, where it asks something, and
 *  one of a person's to its start. */
const [OWN_POSTS, OWN_CHARS, THEIR_POSTS, THEIR_CHARS] = [5, 1_000, 10, 200];

/**
 * The agent's newest posts in the chat, each with what the people this turn answers have written since. A
 * model left to work this out from the times of the posts takes Sam's "sure" to one thing for a yes to
 * what it asked him a moment later. So it is told who has written nothing since, and what the others
 * wrote. A post that no turn answers was for someone else, and is said to be: Sam's "sure" may be to
 * Sally, who had asked him to fetch the kids. Only those who wrote a post for this turn to answer are
 * told of, because a call can use nobody else's yes.
 */
export function writtenSince({ plane, chat, posts, thread }: TurnAt & { plane: Resources; thread: Post[] }, nameOf: (sub: string) => string): string[] {
  // A post after the last one in `thread` is for the next message, so nobody has said yet whom it is for.
  const all = postsIn(plane, chat).filter((post) => byMoment(post, thread.at(-1)!) <= 0);
  const answered = new Set([...posts.map(({ id }) => id), ...answeredPosts(asMessages(all))]);
  const askers = new Set(all.filter(({ id }) => posts.some((post) => post.id === id)).map(({ meta }) => meta.recordedClaims.sub));
  const own = all.flatMap((post, i) => (writtenByAgent(post.meta) ? [{ said: post.value.content, after: all.slice(i + 1) }] : [])).slice(-OWN_POSTS);
  if (own.length === 0) return [];
  const told = own.map(({ said, after }) => {
    const lines = [...askers].map((sub) => {
      const theirs = after.filter(({ meta }) => meta.recordedClaims.sub === sub);
      if (theirs.length === 0) return `- ${nameOf(sub)} has written nothing since, so has not answered it.`;
      const quoted = theirs.slice(-THEIR_POSTS).map(({ id, value }) => {
        const text = withFileNames(value);
        return `${JSON.stringify(text.length > THEIR_CHARS ? `${text.slice(0, THEIR_CHARS)}…` : text)}, in the post \`${id}\`${answered.has(id) ? '' : ', which was for someone else'}`;
      });
      return `- ${nameOf(sub)} has written ${theirs.length > THEIR_POSTS ? `${theirs.length} posts since, and these are the newest` : 'this since'}: ${quoted.join('; then ')}`;
    });
    return `You posted this:\n\n${JSON.stringify(said.length > OWN_CHARS ? `…${said.slice(-OWN_CHARS)}` : said)}\n\n${lines.join('\n')}`;
  });
  return [`# What has been written since your posts\n\n${told.join('\n\n')}`];
}
