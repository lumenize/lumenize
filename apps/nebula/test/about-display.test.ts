/**
 * `aboutDisplay` is a pure function from a store entry and a slug to what a page shows, so this is
 * the tier for its table. Studio rendering it, live and in real browsers, is
 * `harness/scenarios/studio-shows-names.ts`.
 */
import { describe, it, expect } from 'vitest';
import { aboutDisplay } from '../src/about-display';

const PATH = '/pictures/3fa85f64-5717-4562-b3fc-2c963f66afa6.png';

describe('aboutDisplay', () => {
  it('shows the slug until a name arrives, when nothing holds the id, and when the read was refused', () => {
    expect(aboutDisplay(undefined, 'crm')).toEqual({ name: 'crm', named: false });
    expect(aboutDisplay(null, 'crm')).toEqual({ name: 'crm', named: false });
    expect(aboutDisplay({ readError: new Error('read permission required on node x') }, 'crm')).toEqual({ name: 'crm', named: false });
    expect(aboutDisplay({ value: {} }, 'crm')).toEqual({ name: 'crm', named: false });
    expect(aboutDisplay({ value: { name: '   ' } }, 'crm')).toEqual({ name: 'crm', named: false });
  });

  it('shows the name, the description and a picture the route returned', () => {
    expect(aboutDisplay({ value: { name: 'Customer Tracker', description: 'Leads and deals', picture: PATH } }, 'crm'))
      .toEqual({ name: 'Customer Tracker', named: true, description: 'Leads and deals', picture: PATH });
  });

  it('shows no picture for a value the route did not return', () => {
    expect(aboutDisplay({ value: { name: 'Acme', picture: 'https://pictures.example.invalid/logo.png' } }, 'acme'))
      .toEqual({ name: 'Acme', named: true });
  });

  it('keeps nothing from a refused entry, whatever it still holds', () => {
    expect(aboutDisplay({ readError: new Error('refused'), value: { name: 'Stale' } }, 'crm')).toEqual({ name: 'crm', named: false });
  });
});
