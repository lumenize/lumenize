/**
 * Guard enforcement tests
 *
 * Tests the checks a call meets: a member refused an admin-only write and admitted a read,
 * lifecycle ordering (a call with no passage is refused before any guard runs),
 * and cross-admin access.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import {
  adminClientAt, universeAdminClient, createInvitedClient, foundAndLogin, createSubject, ownerOf,
} from '../../test-helpers';
import { NebulaClientTest } from './index';
import { ABOUT_NODE_ID } from '@lumenize/resources';
import type { OrgNodes } from '@lumenize/resources';

describe('guard enforcement', () => {

  describe('star-level guards', () => {
    // A Star's dominion probe relabels its `about` node, which needs `write` there and no ontology.
    // Anyone with passage reads its `_About`, which the `about` node grants anyone.
    it('a member is refused a relabel of the Star\'s about node, and reads its _About and calls whoAmI', async () => {
      const browser = new Browser();
      const star = `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;

      // Bootstrap admin
      const { accessToken: adminToken } = await foundAndLogin(browser, star, ownerOf('admin@example.com'));

      // Create non-admin subject
      const userBrowser = new Browser();
      await createSubject(browser, star, adminToken, 'user@example.com');
      const { client: userClient } = await createInvitedClient(
        NebulaClientTest, userBrowser, star, star, 'user@example.com',
      );

      // The tree refuses the member: no dominion, and no grant of `write` at `about`.
      userClient.callStarRelabelAbout(star, 'About us');
      await vi.waitFor(() => { expect(userClient.callCompleted).toBe(true); });
      expect(userClient.lastError).toBe(`write permission required on node ${ABOUT_NODE_ID}`);

      // The read passes on passage alone, and finds the empty `_About` the plane writes.
      userClient.callReadAbout('STAR', star);
      await vi.waitFor(() => { expect(userClient.callCompleted).toBe(true); });
      expect(userClient.lastError).toBeUndefined();
      expect((userClient.lastResult as { value?: unknown } | undefined)?.value).toEqual({});

      // Non-admin calls whoAmI → succeeds
      userClient.callStarWhoAmI(star);
      await vi.waitFor(() => {
        expect(userClient.lastResult).toContain('You are');
      });

      userClient[Symbol.dispose]();
    });

    it('a star-level admin relabels the Star\'s about node', async () => {
      const browser = new Browser();
      const star = `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;

      // Bootstrap admin and create client
      const { client: adminClient } = await adminClientAt(
        NebulaClientTest, browser, star, star, 'admin@example.com',
      );

      adminClient.callStarRelabelAbout(star, 'About us');
      await vi.waitFor(() => { expect(adminClient.callCompleted).toBe(true); });
      expect(adminClient.lastError).toBeUndefined();

      // Read it back from the tree
      adminClient.callStarOrgTreeGetState(star);
      await vi.waitFor(() => { expect(adminClient.callCompleted).toBe(true); });
      expect((adminClient.lastResult as OrgNodes)[ABOUT_NODE_ID]!.value.label).toBe('About us');

      adminClient[Symbol.dispose]();
    });

    // The second client holds aud = the UNIVERSE while calling a STAR DO, so admission comes from
    // the *dominion* branch (its host's scope sits above the callee) rather than the tenant branch,
    // which is what "universe admin reaches a Star's admin-only writes" means.
    it('a universe admin relabels a Star\'s about node (cross-tier dominion)', async () => {
      const browser = new Browser();
      const universe = `uni-${crypto.randomUUID().slice(0, 8)}`;
      const star = `${universe}.app.tenant-a`;

      // Universe admin (pattern `{universe}.*`) at the star aud — creates the Star DO.
      const starBrowser = new Browser();
      const { client: starClient } = await adminClientAt(
        NebulaClientTest, starBrowser, star, star, 'admin@example.com',
      );
      starClient.callStarWhoAmI(star);
      await vi.waitFor(() => {
        expect(starClient.callCompleted).toBe(true);
      });
      starClient[Symbol.dispose]();

      // The universe's own admin — who founded it above the star admin — with aud = the UNIVERSE,
      // reaching down into the Star.
      const { client: universeAdmin, payload } = await universeAdminClient(
        NebulaClientTest, browser, universe, universe, ownerOf('admin@example.com'),
      );
      // Guard the fixture: aud must be the universe, or this stops testing cross-tier dominion.
      expect(payload.aud).toBe(universe);
      expect(payload.access?.authScope).toBe(`${universe}`);

      universeAdmin.callStarRelabelAbout(star, 'cross');
      await vi.waitFor(() => { expect(universeAdmin.callCompleted).toBe(true); });
      expect(universeAdmin.lastError).toBeUndefined();

      // Read it back
      universeAdmin.callStarOrgTreeGetState(star);
      await vi.waitFor(() => { expect(universeAdmin.callCompleted).toBe(true); });
      expect((universeAdmin.lastResult as OrgNodes)[ABOUT_NODE_ID]!.value.label).toBe('cross');

      universeAdmin[Symbol.dispose]();
    });
  });

  describe('lifecycle ordering', () => {
    it('a call from another Star\'s host is refused for lack of passage before any guard runs', async () => {
      const browser = new Browser();
      const starA = `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-a`;
      const starB = `acme-${crypto.randomUUID().slice(0, 8)}.app.tenant-b`;

      // Create Star A with admin
      const { client: clientA } = await adminClientAt(
        NebulaClientTest, browser, starA, starA, 'admin@example.com',
      );
      clientA.callStarWhoAmI(starA); // Initialize Star A binding
      await vi.waitFor(() => {
        expect(clientA.callCompleted).toBe(true);
      });
      clientA[Symbol.dispose]();

      // Create client B with different active scope
      const browserB = new Browser();
      const { client: clientB } = await adminClientAt(
        NebulaClientTest, browserB, starB, starB, 'bob@example.com',
      );

      // Client B calls whoAmI on Star A → refused at Client B's own Gateway for lack of passage,
      // before Star A wakes, NOT by a guard (whoAmI has none)
      clientB.callStarWhoAmI(starA);
      await vi.waitFor(() => {
        expect(clientB.lastError).toContain('No passage from');
      });

      clientB[Symbol.dispose]();
    });
  });

  // The no-aud (branch c) and missing-callee (branch a) fail-closed paths of
  // onBeforeCall are covered by T5 in scope-isolation.test.ts (driven below the
  // public API via a hand-built envelope, since the normal client path always
  // carries an aud and callee metadata).
});
