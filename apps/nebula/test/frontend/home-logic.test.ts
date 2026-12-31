/**
 * The Home screen's decisions, asserted where a `v-if` chain could not be.
 *
 * Some of these decide something a person experiences and would not obviously notice going wrong:
 *
 *  - **What a row offers.** An invitation names a sender, and a signup warns that nobody should be here
 *    unless they started it. Showing the wrong one to the wrong person is a real failure, not a
 *    cosmetic one.
 *  - **Whether a row is clickable at all.** Two rows have no surface, and `undefined` is the answer
 *    rather than a gap to fill.
 *  - **Whether Home is skipped entirely.** Fast-forwarding past an unaccepted membership would carry
 *    someone through consent into a session that immediately refuses them.
 *  - **Whether Accept can fire.** The checkbox is what makes the card a decision.
 *  - **Whether a row needs a fresh login.** Opening a row this browser holds no cookie for only
 *    answers 401 on its host, so Home marks it rather than sending the person there blind.
 *  - **What an app's answer does.** Only a yes takes a person to a page they did not press.
 *
 * Every surface is a scope's own host, so `surfaceFor` and `fastForwardTarget` name the scope and
 * the page spells it. Retired with the path-scoped cookies it worked around: the hand-off hint (`authHintFor`), which told Studio
 * which cookie a destination's refresh should spend; every page's refresh now sends them all.
 */
import { describe, it, expect } from 'vitest';
import {
  rowAction, unlistedPending, canAccept, surfaceFor, rendersExpanded, fastForwardTarget, homeFastForward,
  needsFreshLogin, rowLists, setupAppFor, offersAccountActions, offersAppDelete, mayBeEmpty, appsToAsk, sendsUnpressed, rowNote,
  RENDER_ALL_THRESHOLD, PLATFORM_SCOPE, type Row, type ScopeNode, type ScopeSummary, type HomeSummary,
} from '../../../nebula-studio-ui/src/auth/home-logic';

const node = (over: Partial<ScopeNode> & { scope: string; tier: ScopeNode['tier'] }): ScopeNode => over;

describe('what a row offers', () => {
  const ROBIN = 'robin@example.com';
  const DANA = 'dana@example.com';
  /** What the row of Robin's membership at `scope` offers a browser holding these sessions of theirs. */
  const offers = (row: Row & Partial<ScopeNode>, sessions: { pending?: string[]; held?: string[] } = {}) => rowAction(
    row, ROBIN, {
      pending: (sessions.pending ?? []).map((scope) => ({ scope, email: ROBIN })),
      held: (sessions.held ?? []).map((scope) => ({ scope, email: ROBIN, scopeAdmin: false })),
    });
  const waiting = { pending: ['acme.crm'] };

  it('an unaccepted INVITED membership is an invitation, with or without a name on it', () => {
    expect(offers({ scope: 'acme.crm', accepted: false, invited: true, invitedByName: 'Dana' }, waiting)).toBe('invitation');
    // ⚠️ The case that broke it. Both attribution fields are optional, so an inviter who supplied no
    // display name on a token carrying no `profileId` yields a stamped row with every stamp null —
    // and `JSON.stringify` drops undefined keys, so the wire shape equalled a self-claim. Keying on
    // `invited` is what fixes it; this reds against going back to the attribution fields.
    expect(offers({ scope: 'acme.crm', accepted: false, invited: true }, waiting)).toBe('invitation');
  });

  it("an unaccepted membership of the person's own making is one to confirm", () => {
    expect(offers({ scope: 'acme.crm', accepted: false }, waiting)).toBe('confirm');
  });

  it('one whose session this browser does not hold is accepted after a sign-in', () => {
    // Its own session alone will do: another app's cannot accept it, and neither can the same app's
    // for another email of the person's.
    const row = { scope: 'acme.crm', accepted: false, invited: true };
    expect(offers(row)).toBe('sign-in-to-accept');
    expect(offers(row, { pending: ['acme.web'], held: ['acme'] })).toBe('sign-in-to-accept');
    expect(rowAction(row, ROBIN, { held: [], pending: [{ scope: 'acme.crm', email: 'robin@work.example' }] })).toBe('sign-in-to-accept');
  });

  it("an accepted membership does not open on another email's session, at its scope or above it", () => {
    const row = node({ scope: 'acme.crm', tier: 'galaxy', accepted: true });
    const heldBy = (email: string, scope: string) => rowAction(row, ROBIN, { pending: [], held: [{ scope, email, scopeAdmin: true }] });
    expect([heldBy(DANA, 'acme.crm'), heldBy(DANA, 'acme')]).toEqual(['sign-in-again', 'sign-in-again']);
    expect([heldBy(ROBIN, 'acme.crm'), heldBy(ROBIN, 'acme')]).toEqual(['open', 'open']);
  });

  it('an ACCEPTED membership, or a DESCENDANT of one, opens, after a sign-in where the browser holds nothing for it', () => {
    // Descendants arrive with no `accepted` field at all — they are reached through a membership,
    // not held. Reds against a truthiness test, which would read `undefined` as unaccepted and ask
    // consent for every node in the tree.
    for (const accepted of [true, undefined]) {
      expect(offers({ scope: 'acme.crm', accepted }, { held: ['acme.crm'] })).toBe('open');
      expect(offers({ scope: 'acme.crm', accepted }, { held: ['acme.web'] })).toBe('sign-in-again');
    }
  });

  it('the platform row has nothing to press once accepted, and its consent before', () => {
    expect(offers({ scope: PLATFORM_SCOPE, accepted: true }, { held: [PLATFORM_SCOPE] })).toBeUndefined();
    expect(offers({ scope: PLATFORM_SCOPE, accepted: false }, { pending: [PLATFORM_SCOPE] })).toBe('confirm');
  });
});

describe('the memberships that wait and that no card lists', () => {
  const ROBIN = 'robin@example.com';
  const DANA = 'dana@example.com';
  /** Robin's card, listing their membership at each of these scopes. */
  const cardOf = (...scopes: string[]) => [{ profileId: 'p1', summary: { emails: [{ email: ROBIN, memberships: scopes.map((scope) => node({ scope, tier: 'galaxy', accepted: true })) }] } }];

  it('leaves out one its own card lists, and keeps one whose scope another person has on a card', () => {
    const pending = [{ scope: 'acme.crm', email: ROBIN, invited: true }, { scope: 'acme.crm', email: DANA, invited: true }];
    expect(unlistedPending({ groups: cardOf('acme.crm'), pending })).toEqual([
      { email: DANA, memberships: [{ scope: 'acme.crm', accepted: false, invited: true }] },
    ]);
    expect(unlistedPending({ groups: cardOf('acme.crm'), pending: pending.slice(0, 1) })).toEqual([]);
  });

  it("gathers each email's, and each row then offers an invitation or a signup of the person's own", () => {
    const pending = [
      { scope: 'acme.crm', email: ROBIN, invited: true }, { scope: 'globex.web', email: DANA, invited: false }, { scope: 'initech.app.t1', email: ROBIN, invited: false },
    ];
    const rows = unlistedPending({ groups: [], pending });
    expect(rows.map(({ email, memberships }) => [email, ...memberships.map((m) => `${m.scope} ${rowAction(m, email, { held: [], pending })}`)])).toEqual([
      [ROBIN, 'acme.crm invitation', 'initech.app.t1 confirm'], [DANA, 'globex.web confirm'],
    ]);
  });
});

describe('Accept is gated on the checkbox', () => {
  it('is disabled until checked', () => {
    expect(canAccept(false, 'Robin')).toBe(false);
    expect(canAccept(true, 'Robin')).toBe(true);
    // The nickname is the second condition, and whitespace is not a nickname.
    expect(canAccept(true, '')).toBe(false);
    expect(canAccept(true, '   ')).toBe(false);
  });
});

describe('where a row goes', () => {
  it('a Star goes to its app and a Galaxy to its Studio, each on its own host', () => {
    expect(surfaceFor('acme.crm.acct')).toBe('acme.crm.acct');
    expect(surfaceFor('acme.crm')).toBe('acme.crm');
  });

  it('a Universe goes to its own page', () => {
    expect(surfaceFor('acme')).toBe('acme');
  });

  it('the platform root has NO surface — the one universe that is surfaceless', () => {
    // ⚠️ The guard `surfaceFor`'s JSDoc promised would come due when universes gained a surface.
    // Reds against removing the `scope === PLATFORM_SCOPE` line: without it the platform root becomes
    // clickable into a host no scope spells. The input is reachable — the server always delivers
    // `_platform` as a one-segment universe — so this test can fail.
    expect(surfaceFor(PLATFORM_SCOPE)).toBeUndefined();
  });
});

describe('the lists of rows on a card', () => {
  const own = node({ scope: 'acme', tier: 'universe', scopeAdmin: true, accepted: true });

  it('is the memberships as they are, for everyone but a superuser', () => {
    expect(rowLists({ memberships: [own] })).toEqual([{ rows: [own] }]);
    expect(rowLists({ memberships: [] })).toEqual([{ rows: [] }]); // drawn as "Nothing here yet."
  });

  it('keeps the platform root a row while it waits to be accepted, since the row is what accepts it', () => {
    const root = node({ scope: PLATFORM_SCOPE, tier: 'universe', scopeAdmin: true, accepted: false });
    expect(rowLists({ memberships: [root, own] })).toEqual([{ rows: [root, own] }]);
  });
});

describe('how wide a level renders', () => {
  it('expands at the threshold and collapses past it', () => {
    const many = (n: number) => Array.from({ length: n }, () => ({}));
    expect(rendersExpanded(many(RENDER_ALL_THRESHOLD))).toBe(true);
    expect(rendersExpanded(many(RENDER_ALL_THRESHOLD + 1))).toBe(false);
    expect(rendersExpanded(undefined)).toBe(true); // nothing to collapse
  });
});

describe('the fast-forward past Home', () => {
  const summary = (memberships: ScopeNode[]): ScopeSummary =>
    ({ emails: [{ email: 'a@example.com', memberships }] });

  it('one ACCEPTED Star skips Home', () => {
    expect(fastForwardTarget(summary([
      node({ scope: 'acme.crm.acct', tier: 'star', accepted: true }),
    ]))).toBe('acme.crm.acct');
  });

  it('one UNACCEPTED Star does NOT skip Home', () => {
    // ⚠️ The important one. Fast-forwarding here would carry the person past their consent
    // into a surface whose session is inert — they would arrive somewhere that refuses them, with no
    // way to accept. Reds against dropping the `accepted` conjunct.
    expect(fastForwardTarget(summary([
      node({ scope: 'acme.crm.acct', tier: 'star', accepted: false }),
    ]))).toBeUndefined();
  });

  it("one ACCEPTED Universe with no app skips Home to the account's page", () => {
    // An account whose apps were all deleted; there is no choice to present, so skip the one-item
    // picker. Reds against the old tier === 'star' conjunct, which dead-ended the exact persona
    // pre-alpha targets on an unclickable label.
    expect(fastForwardTarget(summary([
      node({ scope: 'acme', tier: 'universe', accepted: true, children: [] }),
    ]))).toBe('acme');
  });

  it("one ACCEPTED Universe holding exactly one app skips Home into that app's Studio", () => {
    // A signup writes the account and its first app, so this is the common day-one shape: the one
    // place to work is the app. Reds against stopping at the universe page.
    expect(fastForwardTarget(summary([
      node({ scope: 'acme', tier: 'universe', accepted: true, children: [node({ scope: 'acme.crm', tier: 'galaxy' })] }),
    ]))).toBe('acme.crm');
  });

  it('a Universe with two apps, or more than the level shows, goes to its page to choose', () => {
    expect(fastForwardTarget(summary([node({
      scope: 'acme', tier: 'universe', accepted: true,
      children: [node({ scope: 'acme.crm', tier: 'galaxy' }), node({ scope: 'acme.web', tier: 'galaxy' })],
    })]))).toBe('acme');
    // One app listed of three the frontier counts: the person has a choice the level does not show.
    expect(fastForwardTarget(summary([node({
      scope: 'acme', tier: 'universe', accepted: true, childCount: 3, children: [node({ scope: 'acme.crm', tier: 'galaxy' })],
    })]))).toBe('acme');
  });

  it('one accepted GALAXY skips Home to its Studio', () => {
    expect(fastForwardTarget(summary([
      node({ scope: 'acme.crm', tier: 'galaxy', accepted: true }),
    ]))).toBe('acme.crm');
  });

  it('a lone accepted PLATFORM membership stays on Home — it has no surface', () => {
    // The superuser. Reds against fast-forwarding a surfaceless membership, which would send them to
    // `/_platform`. Home renders instead, with the platform row unclickable.
    expect(fastForwardTarget(summary([
      node({ scope: PLATFORM_SCOPE, tier: 'universe', accepted: true }),
    ]))).toBeUndefined();
  });

  it('two memberships never skip Home, even when both are accepted Stars', () => {
    expect(fastForwardTarget(summary([
      node({ scope: 'a.b.c', tier: 'star', accepted: true }),
      node({ scope: 'd.e.f', tier: 'star', accepted: true }),
    ]))).toBeUndefined();
  });

  it('memberships spread across two ADDRESSES are still two memberships', () => {
    // Reds against counting per-section instead of per-person — the summary is `profileId`-keyed,
    // so someone with one Star on each of two addresses has a choice to make.
    expect(fastForwardTarget({
      emails: [
        { email: 'a@example.com', memberships: [node({ scope: 'a.b.c', tier: 'star', accepted: true })] },
        { email: 'b@example.com', memberships: [node({ scope: 'd.e.f', tier: 'star', accepted: true })] },
      ],
    })).toBeUndefined();
  });
});

describe("Home's fast-forward across the browser's profiles", () => {
  const home = (groups: ScopeNode[][], pending: string[] = []): HomeSummary => ({
    groups: groups.map((memberships, i) => ({ profileId: `p${i}`, summary: { emails: [{ email: `${i}@example.com`, memberships }] } })),
    pending: pending.map((scope) => ({ scope, email: '0@example.com' })), held: [],
  });
  const account = node({ scope: 'acme', tier: 'universe', accepted: true, children: [node({ scope: 'acme.crm', tier: 'galaxy' })] });

  it('one profile with one membership and nothing pending skips Home', () => {
    expect(homeFastForward(home([[account]])), 'the lone account').toBe('acme.crm');
  });

  it('a pending membership, or a second profile, keeps Home', () => {
    const other = node({ scope: 'globex', tier: 'universe', accepted: true, children: [] });
    expect(homeFastForward(home([[account]], ['initech'])), 'with a membership pending').toBeUndefined();
    expect(homeFastForward(home([[account], [other]])), 'with a second profile').toBeUndefined();
  });
});

describe('which apps Home asks, and what a row says of the answer', () => {
  const summary = (memberships: ScopeNode[], more: ScopeNode[] = []): Pick<HomeSummary, 'groups'> => ({
    groups: [{ profileId: 'p0', summary: { emails: [{ email: 'a@example.com', memberships }, { email: 'b@example.com', memberships: more }] } }],
  });

  it('a workspace and a tenant may be empty, and a Studio, an account and the platform never are', () => {
    expect(['acme.crm.dev', 'acme.crm.acct', 'acme.crm', 'acme', PLATFORM_SCOPE].map(mayBeEmpty)).toEqual([true, true, false, false, false]);
  });

  it('every one the person has joined is asked, once, whichever email holds it', () => {
    const joined = (scope: string) => node({ scope, tier: 'star', accepted: true });
    expect(appsToAsk(summary([joined('acme.crm.dev'), joined('acme.crm'), joined('acme')], [joined('acme.crm.dev'), joined('acme.crm.acct')])))
      .toEqual(['acme.crm.dev', 'acme.crm.acct']);
  });

  it('one that waits to be accepted is not asked, nor one only listed beneath an account', () => {
    expect(appsToAsk(summary([
      node({ scope: 'acme.crm.dev', tier: 'star', accepted: false }),
      node({ scope: 'globex.web', tier: 'galaxy', accepted: true, children: [node({ scope: 'globex.web.dev', tier: 'star' })] }),
    ]))).toEqual([]);
  });

  it('only a yes sends someone in who did not press the row', () => {
    expect((['something', 'nothing', 'unknown'] as const).map(sendsUnpressed)).toEqual([true, false, false]);
  });

  it('the row says why there is nothing, and promises a way straight in only to someone with one place to go', () => {
    const straightIn = "You'll go straight in once there is something to see.";
    expect(rowNote('acme.crm.dev', 'nothing', true)).toBe(`Nothing is built here yet. ${straightIn}`);
    expect(rowNote('acme.crm.acct', 'nothing', true)).toBe(`This app isn't published yet. ${straightIn}`);
    expect(rowNote('acme.crm.acct', 'nothing', false)).toBe("This app isn't published yet.");
    expect(rowNote('acme.crm.dev', 'unknown', true)).toBe("We couldn't check this app just now.");
    expect([rowNote('acme.crm.dev', 'something', true), rowNote('acme.crm.dev', undefined, true)], 'an app with something to show, and one that has not answered yet').toEqual([undefined, undefined]);
  });
});

describe('which rows need a fresh login', () => {
  // A row's host mints from that membership's own cookie, or from an admin cookie at or above it —
  // the refresh's own pick. `held` is what Home's summary read: the scope and admin bit of every
  // cookie whose record was live.
  const row = (scope: string) => node({ scope, tier: scope.split('.').length === 1 ? 'universe' : 'star', accepted: true });

  it("a row whose own cookie is held needs none", () => {
    expect(needsFreshLogin(row('acme.crm.t1'), [{ scope: 'acme.crm.t1', scopeAdmin: false }])).toBe(false);
  });

  it('a row beneath a held ADMIN cookie needs none — that cookie mints on its host', () => {
    expect(needsFreshLogin(row('acme.crm.t1'), [{ scope: 'acme', scopeAdmin: true }])).toBe(false);
    expect(needsFreshLogin(row('acme.crm.t1'), [{ scope: PLATFORM_SCOPE, scopeAdmin: true }])).toBe(false);
  });

  it('a row beneath only a held PLAIN cookie needs one — a plain membership mints on its own host alone', () => {
    // Reds against covering by containment alone, which would send the person to a 401.
    expect(needsFreshLogin(row('acme.crm.t1'), [{ scope: 'acme', scopeAdmin: false }])).toBe(true);
  });

  it('a row no held cookie reaches needs one, and containment is by whole segments', () => {
    expect(needsFreshLogin(row('acme.crm.t1'), [])).toBe(true);
    // `acme` must not cover `acme-2` — the naive `startsWith` gets this wrong.
    expect(needsFreshLogin(row('acme-2.crm.t1'), [{ scope: 'acme', scopeAdmin: true }])).toBe(true);
  });
});

describe('where a person waits for a new app', () => {
  // The setup page is at the app's account, so it takes a cookie of this browser holding dominion
  // over the account. The plain wait is `undefined`. `waiting-page` drives one of each.
  const CRM = { account: 'acme', app: 'crm' };
  it.each([
    ["the account's admin, for an app of theirs", 'acme.crm', [{ scope: 'acme', scopeAdmin: true }], CRM],
    ['a superuser, for anyone\'s app', 'acme.crm', [{ scope: PLATFORM_SCOPE, scopeAdmin: true }], CRM],
    ['someone invited to the app alone', 'acme.crm', [{ scope: 'acme.crm', scopeAdmin: false }], undefined],
    ["the app's own admin", 'acme.crm', [{ scope: 'acme.crm', scopeAdmin: true }], undefined],
    ['a plain member of the account', 'acme.crm', [{ scope: 'acme', scopeAdmin: false }], undefined],
    ["the admin of an account whose name only begins alike", 'acme-2.crm', [{ scope: 'acme', scopeAdmin: true }], undefined],
    ["the account's admin, for its own page", 'acme', [{ scope: 'acme', scopeAdmin: true }], undefined],
    ["the account's admin, for a workspace or a tenant", 'acme.crm.dev', [{ scope: 'acme', scopeAdmin: true }], undefined],
  ])('%s', (_who, scope, held, expected) => {
    expect(setupAppFor(scope, held)).toEqual(expected);
  });
});

describe("which rows link to their account's page for adding an app and deleting the account", () => {
  // Home performs neither; the account's own page does both, and only for its accepted admin.
  it("an accepted admin's account offers both", () => {
    expect(offersAccountActions(node({ scope: 'acme', tier: 'universe', scopeAdmin: true, accepted: true }))).toBe(true);
  });

  it("a plain member's, an unaccepted, an app's or the platform's row offers neither", () => {
    expect(offersAccountActions(node({ scope: 'acme', tier: 'universe', scopeAdmin: false, accepted: true }))).toBe(false);
    expect(offersAccountActions(node({ scope: 'acme', tier: 'universe', scopeAdmin: true, accepted: false }))).toBe(false);
    expect(offersAccountActions(node({ scope: 'acme.crm', tier: 'galaxy', scopeAdmin: true, accepted: true }))).toBe(false);
    expect(offersAccountActions(node({ scope: PLATFORM_SCOPE, tier: 'universe', scopeAdmin: true, accepted: true }))).toBe(false);
  });
});

describe("which app rows link to the app's Studio for its delete", () => {
  const account = node({ scope: 'acme', tier: 'universe', scopeAdmin: true, accepted: true });

  it("an app beneath its account's accepted admin, or held as an accepted admin, offers it", () => {
    expect(offersAppDelete(node({ scope: 'acme.crm', tier: 'galaxy' }), account)).toBe(true);
    expect(offersAppDelete(node({ scope: 'acme.crm', tier: 'galaxy', scopeAdmin: true, accepted: true }))).toBe(true);
  });

  it("a plain or unaccepted app membership, an app beneath a plain account, or a tenant offers none", () => {
    expect(offersAppDelete(node({ scope: 'acme.crm', tier: 'galaxy', scopeAdmin: false, accepted: true }))).toBe(false);
    expect(offersAppDelete(node({ scope: 'acme.crm', tier: 'galaxy', scopeAdmin: true, accepted: false }))).toBe(false);
    expect(offersAppDelete(node({ scope: 'acme.crm', tier: 'galaxy' }),
      node({ scope: 'acme', tier: 'universe', scopeAdmin: false, accepted: true }))).toBe(false);
    expect(offersAppDelete(node({ scope: 'acme.crm.t1', tier: 'star' }), account)).toBe(false);
  });
});
