/**
 * What we call each thing a person makes or serves, and how we explain it. They stand together
 * because an explanation is written for its label, so a change to one is a change to both.
 */
export const WORDS = {
  account: {
    label: 'Account',
    explained: "Your account holds everything you build. Name it after your business or team, or after yourself if it's just you.",
  },
  app: {
    label: 'App',
    explained: 'An app is one thing you build. You can add more later.',
  },
  tenant: {
    label: 'Tenant',
    explained: 'A tenant is one customer, team or household that uses your app. Each has its own private data.',
  },
} as const;
