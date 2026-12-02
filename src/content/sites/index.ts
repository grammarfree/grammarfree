import { docs } from './docs';
import { facebook } from './facebook';
import { gmail } from './gmail';
import type { SiteAdapter } from './types';

/** Add a site by writing a SiteAdapter and listing it here. */
const ADAPTERS: SiteAdapter[] = [gmail, facebook, docs];

export const adapterFor = (loc: { hostname: string; pathname: string } = location): SiteAdapter | null =>
  ADAPTERS.find((a) => a.matches(loc)) ?? null;
export type { SiteAdapter } from './types';
