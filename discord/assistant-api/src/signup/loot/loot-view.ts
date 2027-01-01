import type { SignupLootSheet } from '@prisma/client';
import { lootLinkText, type LootLink } from './loot-rules';
import { softresUrl } from './softres-client';

/**
 * A raid's loot, as its sign-up post and its page show it: its Loot System's soft-reserve sheet, or
 * its own link, which has only a URL and a text (nobody tells us what is behind it).
 */
export interface EventLoot {
  raidName: string | null;
  /** The sheet on softres.it, or the raid's own link. */
  url: string;
  /** The link's text on the post: its Loot System's (its link text, or its name), or its own. */
  linkText: string;
  softReserves: number | null;
  closesAt: Date | null;
  closed: boolean;
}

/** A raid's own loot link ("Add Loot URL"); null when it has none. */
export const lootLinkOf = (raid: {
  lootUrl: string | null;
  lootUrlText: string;
}): LootLink | null => (raid.lootUrl ? { url: raid.lootUrl, text: raid.lootUrlText } : null);

/**
 * What an event shows: its own link, or its Loot System's sheet, once the worker linked it to that
 * plugin's sheet for its raid's lockout and softres.it made it. Null otherwise.
 */
export function eventLootView(
  event: {
    lootPluginId: string | null;
    lootSheet: SignupLootSheet | null;
    lootUrl: string | null;
    lootUrlText: string;
  },
  now: Date = new Date(),
): EventLoot | null {
  const link = lootLinkOf(event);
  if (link) {
    return {
      raidName: null,
      url: link.url,
      linkText: lootLinkText(link),
      softReserves: null,
      closesAt: null,
      closed: false,
    };
  }
  return event.lootPluginId && event.lootSheet?.externalId
    ? {
        raidName: event.lootSheet.raidName,
        url: softresUrl(event.lootSheet.externalId),
        linkText: event.lootSheet.linkText,
        softReserves: event.lootSheet.softReserves,
        closesAt: event.lootSheet.closesAt,
        closed: event.lootSheet.closedShown || event.lootSheet.closesAt <= now,
      }
    : null;
}
