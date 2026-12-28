/**
 * What the signup page asks next, and which of its views it draws, for each set of answers
 * (`signup-logic.ts`). It is a table, and most of its rows need a browser with two people signed in or
 * a link that has expired, so it is held here; `whose-account-it-will-be` and `signup-one-email` drive
 * the rows a person meets.
 */
import { describe, expect, it } from 'vitest';
import { signupStep, type SignupAnswers, type SignupTicket } from '../../../nebula-studio-ui/src/auth/signup-logic';

const LARRY = 'larry@example.com';
const ROBIN = 'robin@example.com';
const ticket: SignupTicket = { email: ROBIN, accounts: [] };
const nobody = { held: [], pending: [] };
/** Robin alone, whose session is an app's; nothing here is an account of theirs. */
const robin = { held: [{ scope: 'acme.crm', scopeAdmin: false, email: ROBIN }], pending: [] };
/** Two people signed in, one of them twice. */
const both = {
  held: [{ scope: 'acme', scopeAdmin: true, email: LARRY }, { scope: 'globex.crm', scopeAdmin: false, email: LARRY }],
  pending: [{ scope: 'initech.web', email: ROBIN }],
};
const BOTH = [{ email: LARRY, scope: 'acme' }, { email: ROBIN, scope: 'initech.web' }];

describe('what the signup page does next', () => {
  it.each<[string, SignupAnswers, ReturnType<typeof signupStep>]>([
    // The order: the link, then the ticket, then who is signed in.
    ['opened by a link, it trades the link', { token: 't' }, { ask: '/auth/signup-ticket/from-link', token: 't' }],
    ['opened by a link, the link comes before whoever is signed in', { token: 't', home: robin }, { ask: '/auth/signup-ticket/from-link', token: 't' }],
    ['with no link, it reads the ticket', {}, { ask: '/auth/signup-ticket/read' }],
    ['the ticket comes before whoever is signed in', { home: robin }, { ask: '/auth/signup-ticket/read' }],
    ['with no ticket, it asks who is signed in', { ticket: null }, { ask: '/auth/home-summary' }],
    ['a ticket that founded its account counts as none', { ticket: { ...ticket, made: true } }, { ask: '/auth/home-summary' }],
    // The form.
    ['a ticket shows the form', { ticket }, { ticket }],
    ['a ticket shows the form for its own email, whoever is signed in', { ticket, home: both }, { ticket }],
    // Who is signed in.
    ['one email signed in is used at once', { ticket: null, home: robin }, { ask: '/auth/signup-ticket/from-session', scope: 'acme.crm' }],
    ['one email whose only membership is pending is used too', { ticket: null, home: { held: [], pending: both.pending } }, { ask: '/auth/signup-ticket/from-session', scope: 'initech.web' }],
    ['two emails are listed, and neither is picked', { ticket: null, home: both }, { dead: false, accounts: [], signedIn: BOTH }],
    ['nobody signed in leaves the email field', { ticket: null, home: nobody }, { dead: false, accounts: [], signedIn: [] }],
    ['"Use a different email" lists the one signed in and does not use it', { ticket: null, home: robin, asksForEmail: true },
      { dead: false, accounts: [], signedIn: [{ email: ROBIN, scope: 'acme.crm' }] }],
    // A link that no longer works.
    ['a dead link asks who is signed in', { ticket: null, dead: true }, { ask: '/auth/home-summary' }],
    ['a dead link opens the email field, and signs up nobody who is signed in', { ticket: null, dead: true, home: robin },
      { dead: true, accounts: [], signedIn: [{ email: ROBIN, scope: 'acme.crm' }] }],
    ['a dead link names the accounts its reader is signed in to', { ticket: null, dead: true, home: both },
      { dead: true, accounts: ['acme'], signedIn: BOTH }],
    ['a dead link names no app and no platform root as an account', { ticket: null, dead: true, home: {
      held: [{ scope: '_platform', scopeAdmin: true, email: LARRY }, { scope: 'acme.crm', scopeAdmin: true, email: LARRY }, { scope: 'globex', scopeAdmin: false, email: LARRY }],
      pending: [] } }, { dead: true, accounts: [], signedIn: [{ email: LARRY, scope: '_platform' }] }],
  ])('%s', (_when, answers, next) => {
    expect(signupStep(answers)).toEqual(next);
  });
});
