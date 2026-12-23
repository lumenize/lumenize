/**
 * app-agent — what the agent of an app has of its own: its tools, what its model is sent first, and
 * the names of the people it talks to. Its turns run on `agent-turn.ts`, on the app's Star.
 */
import type { ProfileSnapshot } from '@lumenize/mesh/auth/profile';
import { writtenByAgent } from '@lumenize/resources';
import type { Resources } from '@lumenize/resources';
import { postsIn, type AgentTool, type Post, type TextMessage } from './agent-turn';
import { peopleIn } from './app-chats';
import { ONTOLOGY_INDEX_FILE, ONTOLOGY_TYPES_FILE } from './build-report';
import type { MessageSnapshot } from './chat-constants';
import type { FirstCalls } from './first-calls';
import { APP_AGENT_MD } from './platform-embed';
import { queryResources, readResource, resourceToolDefinitions, writeResources } from './resource-tools';

/** What an app agent's tools work with: the resource plane of its Star. */
export interface AppAgentHost { plane: Resources }

const [readDefinition, queryDefinition, writeDefinition] = resourceToolDefinitions({
  where: 'It works on this app\'s own data.',
  holds: 'The app\'s types are in types.d.ts. A query is refused at a node the person you answer may not read, which the root often is, so find the nodes they may read in the grants of the _OrgNode resources.',
  writes: 'It creates, changes, moves and deletes resources of the app\'s types. It changes no orgTree node and no grant.',
});

export const APP_AGENT_TOOLS: ReadonlyArray<AgentTool<AppAgentHost>> = [
  {
    definition: readDefinition, argsType: 'ReadResourceArgs', line: 'Looking something up',
    run: ({ plane }, { id, offset }) => readResource(plane, id, offset),
  },
  {
    definition: queryDefinition, argsType: 'QueryResourcesArgs', line: 'Looking something up',
    run: ({ plane }, args) => queryResources(plane, args),
  },
  {
    definition: writeDefinition, argsType: 'WriteResourcesArgs', line: 'Saving a change',
    run: ({ plane }, { ops }) => writeResources(plane, plane.installedOntology().version, ops),
  },
];

/** The name a call to a Profile is made under, and its answer kept. */
export const profileCall = (profileId: string): string => `profile:${profileId}`;

/** What is kept of a Profile's answer. */
export interface KnownProfile { name?: string }

export function knownProfile({ value: { nickname, name } }: ProfileSnapshot): KnownProfile {
  const shown = nickname || name;
  return shown ? { name: shown } : {};
}

/** The most of a chat's earlier posts a turn is sent, in characters. The newest are kept. */
const EARLIER_POSTS_CHARS = 60_000;

/** What is shown for a person whose Profile holds no name, or has never answered. */
const NAMELESS = 'someone who has given no name yet';

/**
 * What the model is sent ahead of a turn's rounds. What stays the same from one turn to the next
 * comes first, since the model's provider keeps the start of a request it has seen. The posts are
 * one JSON object to a line, so no post can be written to look like two.
 */
export async function appAgentMessages({ plane, calls, askProfile, agent, chat, post }: {
  plane: Resources; calls: FirstCalls; askProfile: (profileId: string) => void; agent: string; chat: string; post: MessageSnapshot;
}): Promise<TextMessage[]> {
  const people = peopleIn(plane, chat);
  const profileIds = [agent, ...people.flatMap(({ profileId }) => (profileId ? [profileId] : []))];
  // Under the claims on the post, so a Profile is asked by the person the turn is for.
  await plane.actUnderClaimsOf(post.id, post.validFrom, agent,
    () => calls.make(new Map(profileIds.map((profileId) => [profileCall(profileId), () => askProfile(profileId)]))));
  const nameOn = (profileId?: string) => profileId && calls.kept<KnownProfile>(profileCall(profileId))?.name;
  const nameOf = new Map(people.map(({ sub, profileId }) => [sub, nameOn(profileId) || NAMELESS]));
  const own = nameOn(agent) || 'Agent';

  const line = ({ validFrom, meta, value }: Post): string => JSON.stringify({
    at: validFrom,
    ...(writtenByAgent(meta) ? { from: `${own} (you)` } : { from: nameOf.get(meta.recordedClaims.sub) ?? NAMELESS, sub: meta.recordedClaims.sub }),
    text: value.content,
  });
  const posts = postsIn(plane, chat);
  const answering = posts.find(({ id }) => id === post.id)!;
  // A person's later post waits for a turn of its own, so this one is not sent it.
  const earlier = posts.filter((other) => other.id !== post.id && (writtenByAgent(other.meta) || other.validFrom <= post.validFrom)).map(line);
  let from = earlier.length;
  for (let chars = 0; from > 0 && (chars += earlier[from - 1]!.length) <= EARLIER_POSTS_CHARS;) from--;

  const { files } = plane.installedOntology();
  const source = [ONTOLOGY_TYPES_FILE, ONTOLOGY_INDEX_FILE].filter((path) => files[path] !== undefined)
    .map((path) => `\`${path}\`:\n\n\`\`\`ts\n${files[path]}\n\`\`\``);
  return [
    {
      role: 'system',
      content: [
        APP_AGENT_MD.trim(),
        `Your name is ${own}.`,
        `# The app's data\n\nThese files say what it holds. \`types.d.ts\` has a type for each kind of resource, and \`index.ts\` says what the app sets up as it starts.\n\n${source.join('\n\n')}`,
      ].join('\n\n'),
    },
    {
      role: 'user',
      content: [
        `# This chat\n\n${people.length === 1 ? 'One person is' : 'These people are'} here with you:\n\n${people.map(({ sub }) => `- ${nameOf.get(sub)}, whose \`sub\` is \`${sub}\``).join('\n')}`,
        ...(from < earlier.length ? [`# The posts so far\n\n${from > 0 ? 'Older ones are left out. ' : ''}The oldest comes first.\n\n${earlier.slice(from).join('\n')}`] : []),
        `# The post to answer\n\n${line(answering)}`,
      ].join('\n\n'),
    },
  ];
}
