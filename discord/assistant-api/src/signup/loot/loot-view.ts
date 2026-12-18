import type { SignupLootSheet } from '@prisma/client';
import { softresUrl } from './softres-client';

/** An event's soft-reserve sheet, as its sign-up post and its page show it. */
export interface EventLoot {
  raidName: string;
  /** The sheet on softres.it. */
  url: string;
  /** The link's text on the post: its Loot System's link text, or its name. */
  linkText: string;
  softReserves: number;
  closesAt: Date;
  closed: boolean;
}

/**
 * The sheet an event shows: once it uses a Loot System, the worker linked it to that plugin's
 * sheet for its raid's lockout, and softres.it made it. Null otherwise.
 */
export const eventLootView = (
  event: { lootPluginId: string | null; lootSheet: SignupLootSheet | null },
  now: Date = new Date(),
): EventLoot | null =>
  event.lootPluginId && event.lootSheet?.externalId
    ? {
        raidName: event.lootSheet.raidName,
        url: softresUrl(event.lootSheet.externalId),
        linkText: event.lootSheet.linkText,
        softReserves: event.lootSheet.softReserves,
        closesAt: event.lootSheet.closesAt,
        closed: event.lootSheet.closedShown || event.lootSheet.closesAt <= now,
      }
    : null;
