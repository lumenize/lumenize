/**
 * The ontology the query tests share, compiled by the real extractor so the engine is driven by
 * the field model production hands it.
 */
import { extractTypeMetadata } from '@lumenize/ts-runtime-parser-validator/compile';
import type { FieldsMap } from '../../src/query';
import { PLATFORM_RESOURCE_TYPES } from '../../src/platform-types';

/** The platform's declarations lead, as a host's compile puts them, so a `meta.` path resolves. */
export const TYPES = `${PLATFORM_RESOURCE_TYPES.join('\n')}
type Stage = 'lead' | 'open' | 'won';
interface Person { name: string; }
interface Deal {
  title: string;
  stage: Stage;
  amount?: number;
  budget?: number | null;
  won: boolean;
  due?: Date;
  owner: Person;
  note?: string;
  address?: { city: string; geo?: { lat: number } };
  tags?: string[];
  scores?: Map<string, number>;
  big?: bigint;
  /**
   * Declared in an order the alphabet does not give, so a comparison by declared order and one
   * by the stored string disagree.
   * @deprecatedValues high
   */
  priority?: 'low' | 'high' | 'urgent' | 'blocker';
}
interface Task { title: string; stage: Stage; }
`;

let cached: FieldsMap | undefined;
export function fields(): FieldsMap {
  return (cached ??= extractTypeMetadata(TYPES).fields);
}
