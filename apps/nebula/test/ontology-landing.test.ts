/**
 * The decisions behind "the `.dev` Star runs the last build the model previewed" (ADR-024), as
 * tables. `decideLanding` says whether a build lands on `.dev`, the model's preview call included;
 * `heldBackLine` says what a turn's reply adds when its last build did not; `isDevStarCall` says
 * which Star asked, and so whether the Galaxy answers with the `.dev` row or with the published one.
 *
 * In the vitest-plugin lane rather than `/live`: all three are pure functions of their arguments, so
 * no running system adds anything a table does not already pin. `dev-star-follows-the-build`
 * drives the landing through a real build and a real Star.
 */
import { describe, it, expect } from 'vitest';
import { decideLanding, isDevStarCall } from '../src/galaxy';
import { heldBackLine, stepLimitLine, unbuiltWrites } from '../src/studio-agent';
import { SKIPPED_FOR_ONTOLOGY, SKIPPED_FOR_SOURCE_CHECK } from '../src/build-report';
import type { BuildReport } from '../src/build-report';

const HELD_FOR_FINDINGS = 'type findings — held back, so .dev still serves the last previewed build; build again with { "preview": true } to land it anyway';
const NOT_ARRIVED = 'the built dist did not arrive back from the container (sync pull incomplete) — build again';
const VDOM = '[vdom-in-bundle] dist/assets/index-abc.js:1  dynamicChildren, shapeFlag\n  Write instead:  x\n  Why: y';
const refused = (r: string[]) => ({ ran: true as const, refusals: r });
const report = (over: Partial<BuildReport> = {}): BuildReport => ({
  container: { ran: true, ok: true },
  ontology: { ran: true, ok: true },
  typeCheck: { ran: true, checked: [], findings: [] },
  sourceCheck: { ran: true, refusals: [] },
  bundle: { ran: true, ok: true, indexSha256: 'abc' },
  preview: { refreshed: false, why: 'not decided at the build layer' },
  ...over,
});

describe('decideLanding', () => {
  const findings = ['src/App.vue(1,1): error TS2322: x'];
  const withFindings = report({ typeCheck: { ran: true, checked: ['src/App.vue'], findings } });
  // Mutations: drop the bundle, digest, arrival or compile conjunct, the `{ preview: false }` arm,
  // or the findings arm; each reds its own rows, on `refreshed` as well as on `why`.
  it.each([
    { name: 'a failed compile, whose bundle the job skipped',
      r: report({ ontology: { ran: true, ok: false, tail: 'x' }, bundle: { ran: false, why: SKIPPED_FOR_ONTOLOGY } }),
      arrived: false, version: 'v', preview: undefined, refreshed: false,
      why: `bundle did not run (${SKIPPED_FOR_ONTOLOGY}) — there is no new dist` },
    { name: 'a compile reported failed beside a bundle that ran',
      r: report({ ontology: { ran: true, ok: false, tail: 'x' } }),
      arrived: true, version: 'v', preview: undefined, refreshed: false, why: 'the ontology compile did not succeed' },
    { name: 'a compile that never ran, though the host passed a version',
      r: report({ ontology: { ran: false, why: 'the build job did not run' } }),
      arrived: true, version: 'v', preview: undefined, refreshed: false, why: 'the ontology compile did not succeed' },
    { name: 'a failed bundle, even on the model\'s { preview: true }',
      r: report({ bundle: { ran: true, ok: false, tail: 'rolldown died' } }),
      arrived: true, version: 'v', preview: true, refreshed: false, why: 'bundle failed — there is no dist to serve' },
    { name: 'a bundle that never ran, even on { preview: true }',
      r: report({ bundle: { ran: false, why: 'the build job did not run' } }),
      arrived: false, version: undefined, preview: true, refreshed: false,
      why: 'bundle did not run (the build job did not run) — there is no new dist' },
    { name: 'a successful bundle with no index.html digest',
      r: report({ bundle: { ran: true, ok: true } }),
      arrived: true, version: undefined, preview: true, refreshed: false,
      why: 'the bundle reported no digest of its index.html, so its arrival cannot be checked — build again' },
    { name: 'a bundle that did not arrive',
      r: report(), arrived: false, version: 'v', preview: undefined, refreshed: false, why: NOT_ARRIVED },
    { name: 'a bundle with findings that did not arrive, even on { preview: true }',
      r: withFindings, arrived: false, version: 'v', preview: true, refreshed: false, why: NOT_ARRIVED },
    { name: 'a clean build that arrived, with its ontology',
      r: report(), arrived: true, version: 'v', preview: undefined, refreshed: true, why: 'clean build, landed' },
    { name: 'a clean build that arrived, the ontology file unchanged',
      r: report({ ontology: { ran: false, why: 'no ontology change (host passed no version)' } }),
      arrived: true, version: undefined, preview: undefined, refreshed: true, why: 'clean build, landed' },
    { name: 'a clean build the model held back with { preview: false }',
      r: report(), arrived: true, version: 'v', preview: false, refreshed: false,
      why: 'held back on the model\'s { "preview": false }, so .dev still serves the last previewed build' },
    { name: 'a build with type findings, by default',
      r: withFindings, arrived: true, version: 'v', preview: undefined, refreshed: false, why: HELD_FOR_FINDINGS },
    { name: 'a build with type findings, on the model\'s { preview: true }',
      r: withFindings, arrived: true, version: 'v', preview: true, refreshed: true, why: 'landed on the model\'s { "preview": true }' },
    // The arm reads the refusal before `preview`, so `{ preview: true }` lands no refused build.
    // Mutation: delete the arm → all three refused rows land.
    { name: 'a vdom-in-bundle refusal over a clean bundle that arrived, on the model\'s { preview: true }',
      r: report({ sourceCheck: refused([VDOM]) }), arrived: true, version: undefined, preview: true, refreshed: false,
      why: 'refused by the source check ([vdom-in-bundle] dist/assets/index-abc.js:1  dynamicChildren, shapeFlag) — a refused build never lands, whatever preview says; fix each refusal and build again' },
    { name: 'two refusals over a bundle with findings, on { preview: true }',
      r: report({ sourceCheck: refused([VDOM, VDOM]), typeCheck: { ran: true, checked: ['src/App.vue'], findings } }),
      arrived: true, version: 'v', preview: true, refreshed: false,
      why: 'refused by the source check ([vdom-in-bundle] dist/assets/index-abc.js:1  dynamicChildren, shapeFlag, among others) — a refused build never lands, whatever preview says; fix each refusal and build again' },
    { name: 'a vdom-in-bundle refusal over a clean bundle that arrived, by default',
      r: report({ sourceCheck: refused([VDOM]) }), arrived: true, version: undefined, preview: undefined, refreshed: false,
      why: 'refused by the source check ([vdom-in-bundle] dist/assets/index-abc.js:1  dynamicChildren, shapeFlag) — a refused build never lands, whatever preview says; fix each refusal and build again' },
    { name: 'a source check that did not run, over a clean build that arrived',
      r: report({ sourceCheck: { ran: false, why: 'the build job reported no source check' } }),
      arrived: true, version: undefined, preview: undefined, refreshed: true, why: 'clean build, landed' },
    { name: 'a build with type findings, on { preview: false }',
      r: withFindings, arrived: true, version: 'v', preview: false, refreshed: false,
      why: 'held back on the model\'s { "preview": false }, so .dev still serves the last previewed build' },
  ])('$name', ({ r, arrived, version, preview, refreshed, why }) => {
    expect(decideLanding(r, { arrived, ontologyVersion: version, preview })).toEqual({ refreshed, why });
  });
});

describe('heldBackLine', () => {
  const landed = { refreshed: true, why: 'clean build, landed' };
  // Mutations: key the predicate on `typeCheck.findings` alone and the `{ preview: false }` row reds;
  // drop the container arm and its row reads as "did not bundle"; key it on nothing and the landed
  // rows red.
  it.each([
    { name: 'no build this turn', r: undefined, line: undefined },
    { name: 'a build that landed', r: report({ preview: landed }), line: undefined },
    { name: 'a build with findings that landed on { preview: true }',
      r: report({ typeCheck: { ran: true, checked: [], findings: ['x'] }, preview: { refreshed: true, why: 'landed on override' } }),
      line: undefined },
    { name: 'a build held back for its type findings',
      r: report({ typeCheck: { ran: true, checked: [], findings: ['x'] }, preview: { refreshed: false, why: HELD_FOR_FINDINGS } }),
      line: 'The preview was not updated: the last build was held back for its type findings.' },
    { name: 'a build with findings refused for another reason names that reason, not the findings',
      r: report({ typeCheck: { ran: true, checked: [], findings: ['x'] }, preview: { refreshed: false, why: NOT_ARRIVED } }),
      line: `The preview was not updated: the last build did not land (${NOT_ARRIVED}).` },
    { name: 'a clean build held back on { preview: false }',
      r: report({ preview: { refreshed: false, why: 'held back on the model\'s { "preview": false }' } }),
      line: 'The preview was not updated: the last build did not land (held back on the model\'s { "preview": false }).' },
    { name: 'a bundle that failed',
      r: report({ bundle: { ran: true, ok: false, tail: 'x' }, preview: { refreshed: false, why: 'bundle failed' } }),
      line: 'The preview was not updated: the last build did not bundle.' },
    { name: 'a build the box could not run',
      r: report({ container: { ran: true, ok: false, tail: 'x' }, bundle: { ran: false, why: 'the build job did not run' },
        preview: { refreshed: false, why: 'bundle did not run' } }),
      line: 'The preview was not updated: the build box could not run the last build.' },
    // Mutation: drop the refusal arm → this row reads as "did not bundle".
    { name: 'a build the source check refused',
      r: report({ sourceCheck: refused([VDOM.replace('vdom-in-bundle', 'v-memo')]), bundle: { ran: false, why: SKIPPED_FOR_SOURCE_CHECK },
        preview: { refreshed: false, why: 'bundle did not run' } }),
      line: 'The preview was not updated: the source check refused the last build.' },
    { name: 'a refused row',
      r: report({ preview: { refreshed: false, why: 'the compiled types do not match the version the build was asked for — build again' } }),
      line: 'The preview was not updated: the last build did not land (the compiled types do not match the version the build was asked for — build again).' },
  ])('$name', ({ r, line }) => {
    expect(heldBackLine(r)).toBe(line);
  });
});

const WRITE = { name: 'write_file', args: { path: 'src/App.vue' }, result: { written: 'src/App.vue' } };
const BUILD = { name: 'build', args: {}, result: {} };

describe('stepLimitLine', () => {
  // What a turn stopped at the step limit says when the model wrote nothing. Pure, so it needs no
  // running system. Mutations: drop the unbuilt arm and its row claims the preview is current.
  const landed = report({ preview: { refreshed: true, why: 'clean build, landed' } });
  const git = (args: string[], exitCode = 0) => ({ name: 'git', args: { args }, result: { stdout: '', stderr: '', exitCode } });
  it.each([
    { name: 'nothing written', calls: [], r: undefined, state: 'I changed no files.' },
    { name: 'files written and never built', calls: [WRITE, WRITE], r: undefined, state: 'My changes are saved and not yet built, so the preview is unchanged.' },
    { name: 'a write after the last build', calls: [WRITE, BUILD, WRITE], r: landed, state: 'My last changes are saved and not yet built, so the preview shows the build before them.' },
    { name: 'a landed build with nothing after it', calls: [WRITE, BUILD], r: landed, state: 'The preview shows my last build.' },
    { name: 'a held-back build, whose own line says why', calls: [WRITE, BUILD], r: report({ preview: { refreshed: false, why: HELD_FOR_FINDINGS } }), state: 'My changes are saved.' },
    // Mutation: count no git command as a write → each of the next two says it changed no files.
    { name: 'only a git command that moved the head', calls: [git(['reset', '--hard', 'abc1234'])], r: undefined, state: 'My changes are saved and not yet built, so the preview is unchanged.' },
    { name: 'a git command in a folder of the workspace', calls: [git(['-C', 'src', 'commit', '-m', 'x'])], r: undefined, state: 'My changes are saved and not yet built, so the preview is unchanged.' },
    // Mutation: count every git command → each of these claims a change.
    { name: 'a git command that only reads', calls: [git(['log', '-n', '1'])], r: undefined, state: 'I changed no files.' },
    { name: 'git commands that list, and leave every file as it was', calls: [git(['branch']), git(['remote', '-v']), git(['config', 'user.name'])], r: undefined, state: 'I changed no files.' },
    { name: 'a git command that failed', calls: [git(['reset', '--hard', 'nosuch'], 128)], r: undefined, state: 'I changed no files.' },
    { name: 'a clone into a reference', calls: [git(['clone', 'https://host.invalid/a', '.references/a'])], r: undefined, state: 'I changed no files.' },
    { name: 'a pull in a reference', calls: [git(['-C', '.references/a', 'pull'])], r: undefined, state: 'I changed no files.' },
  ])('$name', ({ calls, r, state }) => {
    expect(stepLimitLine(calls, r)).toBe(`I reached my step limit before I could sum up. ${state} Ask me to continue and I will pick up from here.`);
  });

  it('a write counts as unbuilt only when it follows the last build and did not fail', () => {
    expect(unbuiltWrites([WRITE, BUILD])).toBe(false);
    expect(unbuiltWrites([BUILD, { ...WRITE, name: 'edit_file' }])).toBe(true);
    expect(unbuiltWrites([BUILD, { ...WRITE, error: 'malformed' }])).toBe(false);
    expect(unbuiltWrites([WRITE])).toBe(true);
    expect(unbuiltWrites([])).toBe(false);
  });
});

describe('isDevStarCall', () => {
  const star = (instanceName: string) => ({ type: 'LumenizeDO', bindingName: 'STAR', instanceName });
  const client = { type: 'LumenizeClient', bindingName: 'STAR', instanceName: 'acme.crm.dev/alice.x' };
  // Mutations: a prefix match (`startsWith`) reds the `devops` row; reading `callChain[0]` reds the
  // two rows whose origin and last hop differ; dropping the binding check reds the GALAXY row.
  it.each([
    { name: 'the Galaxy\'s own .dev Star', chain: [star('acme.crm.dev')], dev: true },
    { name: 'its .dev Star, asking for a Client\'s op', chain: [client, star('acme.crm.dev')], dev: true },
    { name: 'a Star founded as acme.crm.devops', chain: [star('acme.crm.devops')], dev: false },
    { name: 'a Client at acme.crm.dev/alice.x', chain: [client], dev: false },
    { name: 'another Galaxy\'s .dev Star', chain: [star('acme.other.dev')], dev: false },
    { name: 'a tenant Star', chain: [star('acme.crm.tenant1')], dev: false },
    { name: 'a chain whose last hop is a Client', chain: [star('acme.crm.dev'), client], dev: false },
    { name: 'the .dev name on another binding', chain: [{ ...star('acme.crm.dev'), bindingName: 'GALAXY' }], dev: false },
    { name: 'an empty chain', chain: [], dev: false },
    { name: 'no call context', chain: undefined, dev: false },
  ])('$name', ({ chain, dev }) => {
    expect(isDevStarCall(chain, 'acme.crm')).toBe(dev);
  });
});
