import type { LootLink } from './signupApi';

/**
 * A raid's own loot link ("Add Loot URL"), read as the API does (its loot/loot-rules.ts
 * `parseLootLink`, which has the last word).
 */

/** The API's limits. */
export const MAX_LOOT_URL = 512;
export const MAX_LOOT_TEXT = 80;

/** A URL's site, as people call it: "softres.it". */
const siteOf = (url: URL): string => url.hostname.replace(/^www\./, '');

/**
 * What was typed as a web address, or null when it isn't one: "https://" may be left out. A
 * softres.it manage link loses its admin token, so it is never shown or posted.
 */
export function lootUrlOf(typed: string): string | null {
  const text = typed.trim();
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return null;
    if (siteOf(url) === 'softres.it') url.searchParams.delete('adminToken');
    return url.href;
  } catch {
    return null;
  }
}

/** The site of a typed URL, "softres.it"; '' while it isn't one yet. */
export function lootSiteOf(typed: string): string {
  const url = lootUrlOf(typed);
  return url ? siteOf(new URL(url)) : '';
}

/** A link's text on the post: the one it was given, or its site's name. */
export const lootLinkText = (link: LootLink): string => link.text.trim() || lootSiteOf(link.url);
