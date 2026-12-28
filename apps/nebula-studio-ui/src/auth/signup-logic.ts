/**
 * What the signup page does next, as one pure function over what the server has answered so far.
 *
 * The page's order of questions is a decision: whichever proof of an email comes first in it is whose
 * account the form founds. So the order lives here, where a test can hold it, and the page asks what
 * this says to ask and draws what it says to draw.
 */
import { accountsHeld, signedInEmails, type HomeSummary, type Session } from './home-logic';

/** The browser's signup ticket, as the server tells of it: whose it is, and what that person has. */
export interface SignupTicket {
  email: string;
  /** The accounts this email founded, such as `acme`. */
  accounts: string[];
  /** The ticket has founded its account, so it founds no other. */
  made?: true;
  nickname?: string;
  /** The token of the link the page traded for it, which the page adds: what a report needs. */
  link?: string;
}

/** What the page has learned. A field is absent until its question has been answered. */
export interface SignupAnswers {
  /** The token of the signup link the page was opened with, until it has been traded for a ticket. */
  token?: string;
  /** That link founds nothing: it expired, was used, or is no signup link. */
  dead?: true;
  /** The browser's ticket, or `null` when it holds none that works. */
  ticket?: SignupTicket | null;
  home?: Pick<HomeSummary, 'held' | 'pending'>;
  /** "Use a different email" was pressed, or the one signed-in email could not be used. */
  asksForEmail?: true;
}

export type SignupStep =
  /** The route to ask, and its body. */
  | { ask: '/auth/signup-ticket/from-link'; token: string }
  | { ask: '/auth/signup-ticket/read' }
  | { ask: '/auth/home-summary' }
  | { ask: '/auth/signup-ticket/from-session'; scope: string }
  /** The form, for the person the ticket belongs to. */
  | { ticket: SignupTicket }
  /** No proof of an email yet. `accounts` are the ones a dead link's reader is signed in to. */
  | { dead: boolean; accounts: string[]; signedIn: Session[] };

/**
 * The link comes first, then the ticket, then who is signed in, so the last thing the person did
 * decides which email the account is for. A signed-in email is used without asking only when it is the
 * one there is, and only when the person has not just asked for another or followed a link that failed.
 */
export function signupStep({ token, dead, ticket, home, asksForEmail }: SignupAnswers): SignupStep {
  if (token !== undefined) return { ask: '/auth/signup-ticket/from-link', token };
  if (ticket === undefined) return { ask: '/auth/signup-ticket/read' };
  if (ticket && !ticket.made) return { ticket };
  if (!home) return { ask: '/auth/home-summary' };
  const signedIn = signedInEmails(home);
  if (!dead && !asksForEmail && signedIn.length === 1) return { ask: '/auth/signup-ticket/from-session', scope: signedIn[0].scope };
  return { dead: dead === true, accounts: dead ? accountsHeld(home) : [], signedIn };
}
