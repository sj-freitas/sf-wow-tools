import { Injectable, Logger } from '@nestjs/common';
import type { SignupEntry } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { RAID_ASSIGNMENT_PREFIX } from '../game/raid-scripts/raid-assignments';
import { RealtimeService } from '../realtime/realtime.service';
import { readLines } from './assignment-lines';
import { EVENT_KINDS } from './event-kinds';
import { FIRST_RAID, findRaid, raidNumberOf } from './raids';
import { hasJob, pickStandIn } from './sign-off';
import { SignupAccessService } from './signup-access.service';
import { SignupAssignmentsService, TOTEMS_KEY } from './signup-assignments.service';
import { GUILD_SELECT, SignupEventsService, type EventRow } from './signup-events.service';

/** Where someone was before signing off (their team's group and place), and what they played. */
export type Leaver = Pick<
  SignupEntry,
  'id' | 'groupNumber' | 'groupSlot' | 'team' | 'role' | 'status'
> & {
  characterClass: string | null;
};

/**
 * Someone in the raid signs off (Absent) after Autosort wrote the assignments: if they had a job
 * in them (a totem, a dispel, an interrupt, any job), someone from the bench who plays the same
 * role takes their place in the group (`pickStandIn`), and Autosort's assignments are worked out
 * again on the groups as they are now (`runRaidAssignments`): those posted are edited in Discord,
 * and the setup post follows the groups. Assignments edited by hand are left as they are. In a
 * split event, all of it is the leaver's team's: its assignments, its groups; the bench is
 * shared. On an event with several raids it is done for each they were in. Runs after the sign-off is answered, one event at a time.
 */
@Injectable()
export class SignupSignOffService {
  private readonly logger = new Logger(SignupSignOffService.name);
  private readonly running = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SignupEventsService,
    private readonly assignments: SignupAssignmentsService,
    private readonly access: SignupAccessService,
    private readonly realtime: RealtimeService,
  ) {}

  /**
   * After `before`'s sign-up turned Absent: starts the redo when they were in the raid `event` is
   * seen as (`eventOfRaid`).
   */
  signedOff(event: EventRow, before: Leaver): void {
    const kind = EVENT_KINDS[event.kind];
    if (!kind.hasAssignments || before.status === 'ABSENT' || before.groupNumber === null) return;
    const run = (this.running.get(event.id) ?? Promise.resolve())
      .then(async () => {
        await this.redo(event.id, before, raidNumberOf(event));
      })
      .catch((error: unknown) =>
        this.logger.warn(`Redoing the assignments of event ${event.id} failed: ${String(error)}`),
      );
    this.running.set(event.id, run);
    void run.finally(() => {
      if (this.running.get(event.id) === run) this.running.delete(event.id);
    });
  }

  /** Waits for the event's redo, if one is running (tests). */
  async settled(eventId: string): Promise<void> {
    await this.running.get(eventId);
  }

  /**
   * The redo itself. Returns who stood in (their entry id), null when nobody did; undefined when
   * there was nothing to redo (no assignment of Autosort's gave them a job).
   */
  async redo(
    eventId: string,
    leaver: Leaver,
    raid = FIRST_RAID,
  ): Promise<string | null | undefined> {
    const event = await this.load(eventId, raid);
    if (!event || event.archivedAt) return undefined;
    const owned = await this.prisma.signupAssignment.findMany({
      where: {
        eventId,
        raid,
        team: leaver.team,
        OR: [{ pluginKey: TOTEMS_KEY }, { pluginKey: { startsWith: RAID_ASSIGNMENT_PREFIX } }],
      },
      select: { lines: true },
    });
    const jobs = owned.map((assignment) => ({ lines: readLines(assignment.lines) }));
    if (!hasJob(leaver.id, jobs)) return undefined;
    const guild = await this.prisma.guild.findUnique({
      where: { id: event.guildId },
      select: GUILD_SELECT,
    });
    if (!guild) return undefined;

    const kind = EVENT_KINDS[event.kind];
    const officers = await this.access.officersAmong(
      guild,
      event.entries.map((entry) => entry.discordUserId),
    );
    const standIn = pickStandIn(
      leaver,
      event.entries.map((entry) => ({
        id: entry.id,
        discordUserId: entry.discordUserId,
        status: entry.status,
        role: entry.role,
        characterClass: entry.character?.class ?? null,
        groupNumber: entry.groupNumber,
      })),
      officers,
      event.id,
    );
    const slot = standIn ? this.freeSlot(event, leaver, kind.groupSize) : null;
    if (standIn && slot !== null && leaver.groupNumber !== null) {
      await this.events.place(event, standIn.id, {
        groupNumber: leaver.groupNumber,
        groupSlot: slot,
        team: leaver.team,
      });
    }
    const stoodIn = standIn && slot !== null ? standIn.id : null;

    const now = (await this.load(eventId, raid)) ?? event;
    const placements = now.entries
      .filter((entry) => entry.status !== 'ABSENT')
      .map((entry) => ({
        entryId: entry.id,
        group: entry.groupNumber,
        slot: entry.groupSlot,
        team: entry.team,
      }));
    await this.assignments.runRaidAssignments(
      now,
      guild.gameVersion,
      placements,
      false,
      leaver.team,
    );
    if (stoodIn) this.events.refresh(eventId);
    this.realtime.publish(event.guildId, 'signup');
    this.logger.log(
      `Event ${eventId}: ${leaver.id} signed off with a job; ${stoodIn ? `${stoodIn} stands in` : 'nobody on the bench stands in'}, assignments redone.`,
    );
    return stoodIn;
  }

  /** The event as it is now, seen as that raid; null when either is gone. */
  private async load(eventId: string, raid: number): Promise<EventRow | null> {
    const event = await this.events.loadById(eventId);
    return event && findRaid(event, raid);
  }

  /** The leaver's place, if still free, else the first free one in their group; null if full. */
  private freeSlot(event: EventRow, leaver: Leaver, groupSize: number | null): number | null {
    const taken = new Set(
      event.entries
        .filter(
          (entry) =>
            entry.id !== leaver.id &&
            entry.status !== 'ABSENT' &&
            entry.groupNumber === leaver.groupNumber &&
            entry.team === leaver.team,
        )
        .map((entry) => entry.groupSlot),
    );
    if (leaver.groupSlot !== null && !taken.has(leaver.groupSlot)) return leaver.groupSlot;
    const size = groupSize ?? 5;
    for (let slot = 0; slot < size; slot++) if (!taken.has(slot)) return slot;
    return null;
  }
}
