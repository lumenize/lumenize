/**
 * The address a form offers for a name as the person types it: "Inventory Counts" becomes
 * `inventory-counts`. Lower case, with each run of anything but a letter or digit made one hyphen
 * and none at either end, cut at the slug's cap. The person may still edit it, and the server
 * judges the slug they submit (`isValidSlug` in `@lumenize/mesh/client`).
 */
import { MAX_SLUG_LENGTH } from '@lumenize/mesh/client';

export function slugFromName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // the accents NFKD split off: "Crème" offers `creme`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/, '');
}
