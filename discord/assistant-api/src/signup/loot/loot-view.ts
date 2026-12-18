import type { SignupLootSheet } from '@prisma/client';
import { softresUrl } from './softres-client';

/** An event's soft-reserve sheet, as its sign-up post and its page show it. */
export interface EventLoot {
  raidName: string;
  /** The sheet on softres.it. */
  url: string;
  softReserves: number;
  closesAt: Date;
  closed: boolean;
}

/**
 * The sheet an event shows: with "Soft-reserve" ticked, once the worker linked it to its raid's
 * sheet for the lockout and softres.it made it. Null otherwise.
 */
export const eventLootView = (
  event: { lootEnabled: boolean; lootSheet: SignupLootSheet | null },
  now: Date = new Date(),
): EventLoot | null =>
  event.lootEnabled && event.lootSheet?.externalId
    ? {
        raidName: event.lootSheet.raidName,
        url: softresUrl(event.lootSheet.externalId),
        softReserves: event.lootSheet.softReserves,
        closesAt: event.lootSheet.closesAt,
        closed: event.lootSheet.closedShown || event.lootSheet.closesAt <= now,
      }
    : null;
