/** What an app's agent has noted about a person, asked for as a Star's turn asks: on a chain the Star
 *  starts, under the claims a post recorded. */
import { rawRpcStub } from '@lumenize/mesh/raw-rpc';
import type { RecordedClaims } from '@lumenize/mesh';
import type { StarTest } from './index';

/** The claims a person's post records, for a Star that acts on it. */
export const claimsOf = ({ profileId = crypto.randomUUID(), scopeAdmin = false, authScope = 'acme.app.tenant', aud }: {
  profileId?: string; scopeAdmin?: boolean; authScope?: string; aud?: string;
} = {}): RecordedClaims => ({ sub: crypto.randomUUID(), profileId, access: { authScope, ...(scopeAdmin ? { scopeAdmin } : {}) }, aud: aud ?? authScope });

/** What `star` is told of the notes on a Profile, or what became of its write there. */
export const notesOn = (
  profileId: string, claims: RecordedClaims,
  { star = 'acme.app.tenant', write }: { star?: string; write?: [text: string, ifUnchangedSince?: string] } = {},
) => (rawRpcStub('STAR', star) as unknown as StarTest).notesForTest(profileId, claims, write) as
  Promise<{ text: string; validFrom: string; written?: boolean }>;
