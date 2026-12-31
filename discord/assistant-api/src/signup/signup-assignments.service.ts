import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Role, SignupAssignment, SignupAssignmentScope } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { DiscordBotService, type BotFile } from '../discord/discord-bot.service';
import { describeDiscordError, isDiscordError, UNKNOWN_MESSAGE } from '../discord/discord-errors';
import { sniffImageType } from '../guilds/banner';
import { MAX_IMAGE_BYTES } from '../officer-requests/attachments';
import { RealtimeService } from '../realtime/realtime.service';
import {
  isMarker,
  MARKER_LABELS,
  parseLines,
  readLines,
  remapLines,
  namesByTask,
  type AssignmentLine,
  type Marker,
} from './assignment-lines';
import { emojiText, ClassEmojiService } from '../discord/class-emojis.service';
import { formatCharacterName } from '../characters/character-name';
import { getGame } from '../game/games';
import { raidKey } from '../game/game-config';
import {
  mapsFromNames,
  planRaidAssignments,
  RAID_ASSIGNMENT_PREFIX,
  sameStrategy,
  strategiesOf,
  type PlannedAssignment,
} from '../game/raid-scripts/raid-assignments';
import { drawPlannedMap } from '../game/raid-scripts/map-drawing';
import type { PlannedMap, RaidPlayer } from '../game/raid-scripts/scripts';
import {
  planTotems,
  TOTEMS_MARKER,
  TOTEMS_TITLE,
  type TotemPlan,
} from '../game/raid-scripts/totems';
import type { Placement } from './signup-rules';
import { tankHealthOf } from '../armory/armory-snapshot.service';
import { layoutOf } from './event-kinds';
import {
  characterRolesInGuild,
  SignupEventsService,
  toEntryView,
  type EventRow,
} from './signup-events.service';
import { renderAssignmentMessage } from './signup-messages';
import { eventOfRaid, findRaid, FIRST_RAID, gameRaidOf, raidNumberOf } from './raids';
import { teamCount } from './teams';

/** How many images of their own an officer can hang on an assignment. */
export const MAX_ASSIGNMENT_IMAGES = 4;
/** On top of those: the maps Autosort draws for a boss (`map`), which are its own. */
export const MAX_DRAWN_IMAGES = 2;
const MAX_ASSIGNMENT_TITLE = 100;
/** An assignment's notes (Markdown, Discord only): room for the lines too in one message. */
export const MAX_ASSIGNMENT_NOTES = 1000;
const MAX_SCOPE_LABEL = 60;
const SCOPES: readonly SignupAssignmentScope[] = ['GLOBAL', 'RAID', 'BOSS'];

/** What running a raid's scripts did (`runRaidAssignments`). */
export interface RaidAssignmentsDto {
  /** The raid the event's location (or name) names; null when it names none its version knows. */
  raid: string | null;
  /** How many assignments were written. */
  written: number;
  /** Those edited by hand, so kept as they are: "Council of Thorns: Tanks, poisons". */
  kept: string[];
  /** How many it wrote before went, having nothing to say now. */
  removed: number;
  /** What the scripts couldn't do: "Kathris the Haunted: Only 1 of 2 to interrupt …". */
  notes: string[];
  /**
   * The Totems assignment (`raid-scripts/totems.ts`): how many of the version's raid totems have
   * a shaman, and those nobody can drop. Null when the version has none.
   */
  totems: { assigned: number; missing: string[] } | null;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AssignmentInput {
  /**
   * The team it is for, in a split event (`teams.ts`); 1 otherwise. Set when it is created: an
   * edit keeps it where it is.
   */
  team: number;
  scope: SignupAssignmentScope;
  scopeLabel: string;
  title: string;
  lines: AssignmentLine[];
  /** Markdown said only in Discord, under the lines; '' for none. */
  notes: string;
  mentions: boolean;
  /** The raid marker after its name in the raid warning; null for none. */
  marker: Marker | null;
  imageIds: string[];
  /**
   * The way its boss is being fought, for a boss the raid's config gives more than one. Left out
   * entirely — as an edit by hand does — the one stored stays as it is.
   */
  strategy?: string | null;
}

type AssignmentRow = SignupAssignment & { images: { id: string }[] };

/**
 * Assignments Autosort writes and rewrites, by key (`SignupAssignment.pluginKey`): its Totems
 * assignment is "autosort-buffs" (the key from when it was every buff), so running it again
 * replaces that assignment instead of adding another. Like a plugin's, editing one by hand sets
 * `editedManually`, which the backoffice asks about before overwriting it.
 */
export const OWNED_ASSIGNMENT_KEYS = ['autosort-buffs'] as const;
/** The Totems assignment's key. */
export const TOTEMS_KEY = 'autosort-buffs' satisfies OwnedAssignmentKey;
export type OwnedAssignmentKey = (typeof OWNED_ASSIGNMENT_KEYS)[number];
export const isOwnedAssignmentKey = (value: unknown): value is OwnedAssignmentKey =>
  typeof value === 'string' && (OWNED_ASSIGNMENT_KEYS as readonly string[]).includes(value);

/**
 * The order assignments are posted in: raid by raid on an event with several (`raids.ts`), team by
 * team in a split one, and in each, everyone's first, then per raid, then per boss.
 */
export const byPostingOrder = (
  a: Pick<SignupAssignment, 'scope' | 'position'> & { raid?: number; team?: number },
  b: Pick<SignupAssignment, 'scope' | 'position'> & { raid?: number; team?: number },
): number =>
  (a.raid ?? FIRST_RAID) - (b.raid ?? FIRST_RAID) ||
  (a.team ?? 1) - (b.team ?? 1) ||
  SCOPES.indexOf(a.scope) - SCOPES.indexOf(b.scope) ||
  a.position - b.position;

/**
 * Assignments: tasks for some of the signed-up players, one Discord message each in the event's
 * channel. While an event's assignments are posted, saving one edits (or posts) its message and
 * deleting one deletes its message. "Remove from Discord" deletes every message but keeps the
 * assignments, which can be posted again.
 *
 * On an event with several raids, each has its own: `event` is seen as the raid they are for
 * (`eventOfRaid`), except where an assignment is named, which says its raid itself.
 */
@Injectable()
export class SignupAssignmentsService {
  private readonly logger = new Logger(SignupAssignmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly discord: DiscordBotService,
    private readonly events: SignupEventsService,
    private readonly realtime: RealtimeService,
    private readonly classEmojis: ClassEmojiService,
  ) {}

  list(eventId: string): Promise<AssignmentRow[]> {
    return this.prisma.signupAssignment
      .findMany({
        where: { eventId },
        include: {
          images: { select: { id: true, generated: true }, orderBy: { createdAt: 'asc' } },
        },
      })
      .then((rows) => rows.sort(byPostingOrder));
  }

  /** Checks what the backoffice sent against the event; throws with what is wrong. */
  parseInput(event: EventRow, body: Record<string, unknown>): AssignmentInput {
    const scope = body.scope as SignupAssignmentScope;
    if (!SCOPES.includes(scope)) throw new BadRequestException('Pick who the assignment is for.');
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (title === '') throw new BadRequestException('Give the assignment a title.');
    if (title.length > MAX_ASSIGNMENT_TITLE) {
      throw new BadRequestException(`The title can be at most ${MAX_ASSIGNMENT_TITLE} characters.`);
    }
    const scopeLabel =
      scope === 'GLOBAL' ? '' : typeof body.scopeLabel === 'string' ? body.scopeLabel.trim() : '';
    if (scopeLabel.length > MAX_SCOPE_LABEL) {
      throw new BadRequestException(
        `The raid or boss name can be at most ${MAX_SCOPE_LABEL} characters.`,
      );
    }
    const lines = parseLines(body.lines, new Set(event.entries.map((entry) => entry.id)));
    if (typeof lines === 'string') throw new BadRequestException(lines);
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
    if (notes.length > MAX_ASSIGNMENT_NOTES) {
      throw new BadRequestException(
        `The Discord notes can be at most ${MAX_ASSIGNMENT_NOTES} characters.`,
      );
    }
    if (body.marker !== undefined && body.marker !== null && !isMarker(body.marker)) {
      throw new BadRequestException('The assignment’s marker is not a raid marker.');
    }
    const marker = isMarker(body.marker) ? body.marker : null;
    const imageIds = Array.isArray(body.imageIds)
      ? [
          ...new Set(
            (body.imageIds as unknown[]).filter((id): id is string => typeof id === 'string'),
          ),
        ]
      : [];
    // Only a bound on the list: the officer's own four are counted in `assertImagesUsable`,
    // which can tell them from the maps Autosort drew.
    if (imageIds.length > MAX_ASSIGNMENT_IMAGES + MAX_DRAWN_IMAGES) {
      throw new BadRequestException(
        `An assignment can have at most ${MAX_ASSIGNMENT_IMAGES} images.`,
      );
    }
    const team = body.team === undefined || body.team === null ? 1 : body.team;
    if (
      typeof team !== 'number' ||
      !Number.isInteger(team) ||
      team < 1 ||
      team > teamCount(event)
    ) {
      throw new BadRequestException('That team no longer exists. Reload the page.');
    }
    return {
      team,
      scope,
      scopeLabel,
      title,
      lines,
      notes,
      mentions: body.mentions === true,
      marker,
      imageIds,
    };
  }

  /** `pluginKey`: whose it is, for one the backoffice owns (saveOwned); null for one by hand. */
  async create(
    event: EventRow,
    input: AssignmentInput,
    pluginKey: string | null = null,
  ): Promise<void> {
    await this.assertImagesUsable(event.id, null, input.imageIds);
    const last = await this.prisma.signupAssignment.aggregate({
      where: { eventId: event.id },
      _max: { position: true },
    });
    const created = await this.prisma.signupAssignment.create({
      data: {
        eventId: event.id,
        raid: raidNumberOf(event),
        team: input.team,
        ...this.fields(input),
        pluginKey,
        position: (last._max.position ?? -1) + 1,
      },
    });
    await this.attachImages(event.id, created.id, input.imageIds);
    // While its team's assignments are in Discord, a new one goes there too.
    if (await this.anyPosted(event, input.team)) await this.post(event, created.id);
    this.realtime.publish(event.guildId, 'signup');
  }

  async update(event: EventRow, assignmentId: string, input: AssignmentInput): Promise<void> {
    const existing = await this.find(event.id, assignmentId);
    await this.assertImagesUsable(event.id, assignmentId, input.imageIds);
    await this.prisma.signupAssignment.update({
      where: { id: assignmentId },
      // An edit by hand stops a plugin from overwriting it (see plugins.ts).
      data: { ...this.fields(input), editedManually: existing.pluginKey !== null },
    });
    await this.attachImages(event.id, assignmentId, input.imageIds);
    if (existing.messageId) await this.post(event, assignmentId);
    this.realtime.publish(event.guildId, 'signup');
  }

  /**
   * Writes the event's assignment for `key` (OWNED_ASSIGNMENT_KEYS) in `input.team`: overwrites
   * the one it wrote before, whether or not it was edited by hand since (no longer counted as
   * edited), else adds it at the end. Only ever one per key, raid and team: any other with the same
   * key in that team goes, with its message.
   */
  async saveOwned(
    event: EventRow,
    key: OwnedAssignmentKey | `${typeof RAID_ASSIGNMENT_PREFIX}${string}`,
    input: AssignmentInput,
  ): Promise<void> {
    const owned = await this.prisma.signupAssignment.findMany({
      where: {
        eventId: event.id,
        pluginKey: key,
        raid: raidNumberOf(event),
        team: input.team,
      },
      orderBy: { position: 'asc' },
    });
    const [kept, ...extra] = owned;
    for (const duplicate of extra) {
      if (duplicate.messageId) {
        await this.events.deleteQuietly(event.channelId, duplicate.messageId);
      }
      await this.prisma.signupAssignment.delete({ where: { id: duplicate.id } });
    }
    if (!kept) {
      await this.create(event, input, key);
      return;
    }
    await this.assertImagesUsable(event.id, kept.id, input.imageIds);
    await this.prisma.signupAssignment.update({
      where: { id: kept.id },
      data: { ...this.fields(input), editedManually: false },
    });
    await this.attachImages(event.id, kept.id, input.imageIds);
    if (kept.messageId) await this.post(event, kept.id);
    this.realtime.publish(event.guildId, 'signup');
  }

  /**
   * The setup's Autosort, after arranging the groups (`placements`, already checked; maybe not
   * saved yet), and a sign-off that leaves a job behind (`signup-sign-off.service.ts`): writes the
   * Totems assignment from the version's raid totems (`raid-scripts/totems.ts`), then reads the
   * event's raid from its location, then its name (`gameRaidOf`), runs that raid's scripts on who is in the
   * raid's groups, and writes what they give (`saveRaidAssignments`). With no raid, no boss
   * assignment is written and what a raid wrote before goes (unless edited by hand). In a split
   * event it is one `team`'s: only who is in its groups, and only its assignments (each team runs
   * its own raid). Those already posted are edited in Discord.
   */
  async runRaidAssignments(
    event: EventRow,
    gameVersion: string,
    /** `role`: what Autosort just switched them to, which may not be saved yet. */
    placements: readonly (Placement & { role?: Role })[],
    replaceEdited: boolean,
    team = 1,
  ): Promise<RaidAssignmentsDto> {
    const game = getGame(gameVersion);
    const raid = gameRaidOf(game?.raids, event);
    const players = await this.raidPlayers(event, placements, team);
    const totemPlan = game?.raidTotems ? planTotems(players, game.raidTotems) : null;
    const totemsKept = totemPlan
      ? await this.saveTotems(event, totemPlan, replaceEdited, team)
      : [];
    const plan = raid
      ? planRaidAssignments(
          raid,
          players,
          { cures: game?.cures, cureTotems: game?.cureTotems, interrupts: game?.interrupts },
          // A boss fought a way an officer picked on its assignment keeps being fought that way.
          await this.chosenStrategies(event, team),
        )
      : { assignments: [], notes: [] };
    const saved = await this.saveRaidAssignments(
      event,
      plan.assignments,
      replaceEdited,
      team,
      gameVersion,
    );
    return {
      raid: raid?.name ?? null,
      ...saved,
      kept: [...totemsKept, ...saved.kept],
      notes: plan.notes,
      totems: totemPlan ? { assigned: totemPlan.lines.length, missing: totemPlan.missing } : null,
    };
  }

  /**
   * Writes the Totems assignment Autosort owns ("autosort-buffs"), over the one written before
   * (the notes, pinging and images set on it stay), unless that was edited by hand and
   * `replaceEdited` is false: then it is kept, and named in what this returns. With no shaman in
   * the groups, the one written before goes, unless edited by hand.
   */
  private async saveTotems(
    event: EventRow,
    plan: TotemPlan,
    replaceEdited: boolean,
    team: number,
  ): Promise<string[]> {
    const previous = await this.prisma.signupAssignment.findFirst({
      where: { eventId: event.id, pluginKey: TOTEMS_KEY, raid: raidNumberOf(event), team },
      include: { images: { select: { id: true }, orderBy: { createdAt: 'asc' } } },
    });
    if (plan.lines.length === 0) {
      if (previous && !previous.editedManually) {
        if (previous.messageId)
          await this.events.deleteQuietly(event.channelId, previous.messageId);
        await this.prisma.signupAssignment.delete({ where: { id: previous.id } });
        this.realtime.publish(event.guildId, 'signup');
      }
      return [];
    }
    if (previous?.editedManually && !replaceEdited) return [previous.title];
    await this.saveOwned(event, TOTEMS_KEY, {
      team,
      scope: 'GLOBAL',
      scopeLabel: '',
      title: TOTEMS_TITLE,
      lines: plan.lines,
      notes: previous?.notes ?? '',
      mentions: previous?.mentions ?? false,
      marker: TOTEMS_MARKER,
      imageIds: previous?.images.map((image) => image.id) ?? [],
    });
    return [];
  }

  /**
   * Writes a boss's assignment again, fought another way (`strategies` in the raid's config: the
   * Council of Thorns with four tanks or with three). Autosort's own rules, run on the groups as
   * they stand, so it is the same as pressing Autosort for that one boss — then the picture is
   * drawn again, since each way has its own. What the organiser set on it (pinging, the Discord
   * notes, images they uploaded) stays, and the assignment remembers the way it is now fought, so
   * a later Autosort run keeps it.
   */
  async applyStrategy(
    loaded: EventRow,
    assignmentId: string,
    strategy: string,
    gameVersion: string,
  ): Promise<{ notes: string[] }> {
    const assignment = await this.prisma.signupAssignment.findFirst({
      where: { id: assignmentId, eventId: loaded.id },
      include: { images: { select: { id: true, generated: true }, orderBy: { createdAt: 'asc' } } },
    });
    if (!assignment) throw new NotFoundException('Unknown assignment.');
    const event = eventOfRaid(loaded, assignment.raid);
    const game = getGame(gameVersion);
    const raid = gameRaidOf(game?.raids, event);
    if (!raid || assignment.scope !== 'BOSS' || !assignment.pluginKey) {
      throw new BadRequestException('This assignment is not a boss of a raid Autosort knows.');
    }
    const chosen = strategiesOf(raid, assignment.scopeLabel).find((name) =>
      sameStrategy(name, strategy),
    );
    if (!chosen) throw new BadRequestException('That is not a way this boss is fought.');

    const players = await this.raidPlayers(
      event,
      this.placementsOf(event, assignment.team),
      assignment.team,
    );
    const plan = planRaidAssignments(
      raid,
      players,
      { cures: game?.cures, cureTotems: game?.cureTotems, interrupts: game?.interrupts },
      new Map([[raidKey(assignment.scopeLabel), chosen]]),
    );
    const planned = plan.assignments.find((part) => part.key === assignment.pluginKey);
    if (!planned) throw new BadRequestException('There is nothing to assign for this boss.');

    const uploaded = assignment.images.filter((image) => !image.generated);
    const drawnBefore = assignment.images.filter((image) => image.generated);
    const drawn = await this.drawMaps(event.id, planned.maps, planned.scopeLabel, gameVersion);
    await this.saveOwned(
      event,
      assignment.pluginKey as `${typeof RAID_ASSIGNMENT_PREFIX}${string}`,
      {
        team: assignment.team,
        scope: planned.scope,
        scopeLabel: planned.scopeLabel,
        title: planned.title,
        lines: planned.lines,
        notes: assignment.notes,
        mentions: assignment.mentions,
        marker: planned.marker,
        strategy: planned.strategy,
        imageIds: [...drawn, ...uploaded.map((image) => image.id)],
      },
    );
    if (drawnBefore.length > 0) {
      await this.prisma.signupImage.deleteMany({
        where: { id: { in: drawnBefore.map((image) => image.id) } },
      });
    }
    this.realtime.publish(event.guildId, 'signup');
    return { notes: plan.notes.filter((note) => note.startsWith(`${planned.scopeLabel}:`)) };
  }

  /**
   * **Redraw**: draws a boss's picture again from the assignment's **own lines**, so a tank
   * swapped there by hand is the one on the map. Each spot takes whoever the line "Tank
   * <what is tanked>" names first; a spot with no such line, or whose player has gone, is left
   * off. Replaces the picture drawn before and edits the message where it is posted.
   */
  async redrawMap(loaded: EventRow, assignmentId: string, gameVersion: string): Promise<void> {
    const assignment = await this.prisma.signupAssignment.findFirst({
      where: { id: assignmentId, eventId: loaded.id },
      include: {
        images: { select: { id: true, generated: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!assignment) throw new NotFoundException('Unknown assignment.');
    const event = eventOfRaid(loaded, assignment.raid);
    const raid = gameRaidOf(getGame(gameVersion)?.raids, event);
    if (!raid) throw new BadRequestException('This event names no raid, so it has no map.');
    const byId = new Map(event.entries.map((entry) => [entry.id, entry]));
    // What each line says, by its task: "tank baelin ashleaf" → the players still signed up.
    const named = namesByTask(readLines(assignment.lines), (id) => {
      const entry = byId.get(id);
      if (!entry) return null;
      return entry.character ? formatCharacterName(entry.character) : entry.discordName;
    });
    const maps = mapsFromNames(
      raid,
      assignment.scopeLabel,
      (task) => named.get(task.toLowerCase()) ?? [],
      // The picture of the way this boss is being fought, not of the default one.
      assignment.strategy,
    );
    if (maps.length === 0) {
      throw new BadRequestException(
        'Nothing to draw: the lines name nobody the map has a place for.',
      );
    }
    const drawn = await this.drawMaps(event.id, maps, assignment.scopeLabel, gameVersion);
    if (drawn.length === 0) throw new BadRequestException('The map could not be drawn.');
    const before = assignment.images.filter((image) => image.generated).map((image) => image.id);
    await this.attachImages(event.id, assignmentId, [
      ...assignment.images.filter((image) => !image.generated).map((image) => image.id),
      ...drawn,
    ]);
    if (before.length > 0) {
      await this.prisma.signupImage.deleteMany({ where: { id: { in: before } } });
    }
    if (assignment.messageId) await this.post(event, assignmentId);
    this.realtime.publish(event.guildId, 'signup');
  }

  /**
   * Draws the pictures a boss's `map` assignments asked for (the fight's map with the tanks'
   * names on their spots) and keeps them as images of the event, ready to be hung on the
   * assignment. Returns their ids, in the order they were planned. Only ever called for an
   * assignment that has no picture yet. A map that can't be drawn is left out rather than
   * failing Autosort: the lines still say who tanks what.
   */
  private async drawMaps(
    eventId: string,
    maps: readonly PlannedMap[],
    /** Only for the log, when one can't be drawn: the boss's name. */
    where: string,
    gameVersion: string | undefined,
  ): Promise<string[]> {
    if (maps.length === 0 || !gameVersion) return [];
    const ids: string[] = [];
    for (const plan of maps.slice(0, MAX_DRAWN_IMAGES)) {
      let data: Buffer | null = null;
      try {
        data = drawPlannedMap(gameVersion, plan);
      } catch (error) {
        this.logger.warn(`Drawing ${plan.image} for ${where} failed: ${String(error)}`);
      }
      if (!data || data.length > MAX_IMAGE_BYTES) continue;
      const image = await this.prisma.signupImage.create({
        data: {
          eventId,
          contentType: 'image/png',
          size: data.length,
          data: new Uint8Array(data),
          generated: true,
        },
        select: { id: true },
      });
      ids.push(image.id);
    }
    return ids;
  }

  /**
   * Who is in a team's groups, as a script sees them: in group and slot order, with their
   * character's guild attributes so a script can ask for one by name ("Tranq Shot"), and the
   * health of its best tanking set so a tank spot can ask for the beefiest (`tankHealthOf`).
   * `placements` may be what Autosort just arranged and hasn't saved yet.
   */
  private async raidPlayers(
    event: EventRow,
    placements: readonly (Placement & { role?: Role })[],
    team: number,
  ): Promise<RaidPlayer[]> {
    const byId = new Map(event.entries.map((entry) => [entry.id, entry]));
    const groups = layoutOf(event).groupCount;
    const attributeNames = new Map(
      (
        await this.prisma.guildAttribute.findMany({
          where: { guildId: event.guildId },
          select: { id: true, name: true },
        })
      ).map((attribute) => [attribute.id, attribute.name]),
    );
    // Unbuffed, from the armory snapshots: null for anyone never seen in a tank spec, which the
    // scripts read as "nothing known" rather than as nobody.
    const health = await tankHealthOf(
      this.prisma,
      event.entries.flatMap((entry) => (entry.character ? [entry.character.id] : [])),
    );
    return placements
      .filter(
        (place) =>
          place.group !== null &&
          place.group <= groups &&
          (place.team ?? 1) === team &&
          byId.has(place.entryId),
      )
      .sort((a, b) => a.group! - b.group! || (a.slot ?? 0) - (b.slot ?? 0))
      .map((place) => {
        const entry = byId.get(place.entryId)!;
        return {
          entryId: entry.id,
          name: entry.character ? formatCharacterName(entry.character) : entry.discordName,
          characterClass: entry.character?.class ?? null,
          role: place.role ?? entry.role,
          characterRoles: characterRolesInGuild(entry.character, event.guildId),
          group: place.group!,
          slot: place.slot ?? 0,
          health: entry.character ? (health.get(entry.character.id) ?? null) : null,
          attributes: (entry.character?.attributes ?? []).flatMap((given) => {
            const name = attributeNames.get(given.attributeId);
            return name ? [name] : [];
          }),
        };
      });
  }

  /** Where everyone in a team's groups stands now, as saved. */
  private placementsOf(event: EventRow, team: number): Placement[] {
    return event.entries
      .filter((entry) => entry.groupNumber !== null && (entry.team ?? 1) === team)
      .map((entry) => ({
        entryId: entry.id,
        group: entry.groupNumber,
        slot: entry.groupSlot,
        team: entry.team,
      }));
  }

  /** The boss assignments Autosort wrote for a team of the raid the event is seen as. */
  private raidAssignments(event: EventRow, team: number) {
    return {
      eventId: event.id,
      raid: raidNumberOf(event),
      team,
      pluginKey: { startsWith: RAID_ASSIGNMENT_PREFIX },
    };
  }

  /** The way each boss is being fought, by the boss's name, from the assignments as they stand. */
  private async chosenStrategies(event: EventRow, team: number): Promise<Map<string, string>> {
    const rows = await this.prisma.signupAssignment.findMany({
      where: this.raidAssignments(event, team),
      select: { scopeLabel: true, strategy: true },
    });
    return new Map(
      rows.flatMap((row) => (row.strategy ? [[raidKey(row.scopeLabel), row.strategy]] : [])),
    );
  }

  /**
   * Writes a raid's assignments (the setup's Autosort, `raid-assignments.ts`), each as one it owns
   * under its key: the one written before is replaced, unless it was edited by hand since and
   * `replaceEdited` is false (then it is kept, and its title returned in `kept`). One a raid wrote
   * before that this run has nothing for (another raid, a boss nobody can do anything for now)
   * goes, unless edited by hand.
   */
  async saveRaidAssignments(
    event: EventRow,
    planned: readonly PlannedAssignment[],
    replaceEdited: boolean,
    team = 1,
    gameVersion?: string,
  ): Promise<{ written: number; kept: string[]; removed: number }> {
    const before = await this.prisma.signupAssignment.findMany({
      where: this.raidAssignments(event, team),
      include: {
        images: { select: { id: true, generated: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    const kept: string[] = [];
    let written = 0;
    for (const assignment of planned) {
      const previous = before.find((row) => row.pluginKey === assignment.key);
      if (previous?.editedManually && !replaceEdited) {
        kept.push(`${previous.scopeLabel}: ${previous.title}`);
        continue;
      }
      const uploaded = (previous?.images ?? []).filter((image) => !image.generated);
      const drawnBefore = (previous?.images ?? []).filter((image) => image.generated);
      // Drawn once and left alone (Sérgio, 2026-12-20): a later run keeps the picture that is
      // there, whoever is in the groups by then. Remove it on the assignment and run Autosort
      // again for a new one. One for a map the boss no longer asks for goes, and so does one
      // from another way of fighting the boss: that is a different picture altogether.
      const sameWay = (previous?.strategy ?? null) === assignment.strategy;
      const keptMaps =
        assignment.maps.length > 0 && sameWay ? drawnBefore.map((image) => image.id) : [];
      const drawn =
        keptMaps.length > 0
          ? keptMaps
          : await this.drawMaps(event.id, assignment.maps, assignment.scopeLabel, gameVersion);
      await this.saveOwned(event, assignment.key as `${typeof RAID_ASSIGNMENT_PREFIX}${string}`, {
        team,
        scope: assignment.scope,
        scopeLabel: assignment.scopeLabel,
        title: assignment.title,
        lines: assignment.lines,
        // What the organiser set on it stays: pinging, the Discord notes and the images.
        notes: previous?.notes ?? '',
        mentions: previous?.mentions ?? false,
        marker: assignment.marker,
        strategy: assignment.strategy,
        // The picture and whatever the organiser put there; they show in the order they were
        // added, oldest first, which is the order Discord gets them in.
        imageIds: [...drawn, ...uploaded.map((image) => image.id)],
      });
      const gone = drawnBefore.filter((image) => !drawn.includes(image.id));
      if (gone.length > 0) {
        await this.prisma.signupImage.deleteMany({
          where: { id: { in: gone.map((image) => image.id) } },
        });
      }
      written++;
    }
    const planned1 = new Set(planned.map((assignment) => assignment.key));
    const stale = before.filter((row) => !planned1.has(row.pluginKey!) && !row.editedManually);
    for (const row of stale) {
      if (row.messageId) await this.events.deleteQuietly(event.channelId, row.messageId);
      await this.prisma.signupAssignment.delete({ where: { id: row.id } });
    }
    const moved = await this.inPlanOrder(event, planned, team);
    if (stale.length > 0 || moved) this.realtime.publish(event.guildId, 'signup');
    return { written, kept, removed: stale.length };
  }

  /**
   * Puts the raid's assignments in the order of its plan (the bosses as the raid file lists them),
   * in the places they already hold among the event's others: one written by an earlier run keeps
   * its place otherwise, so a boss added to the file later would end up last. True when any moved.
   */
  private async inPlanOrder(
    event: EventRow,
    planned: readonly PlannedAssignment[],
    team: number,
  ): Promise<boolean> {
    const rows = await this.prisma.signupAssignment.findMany({
      where: this.raidAssignments(event, team),
      select: { id: true, pluginKey: true, position: true },
    });
    const ordered = planned
      .map((assignment) => rows.find((row) => row.pluginKey === assignment.key))
      .filter((row): row is (typeof rows)[number] => row !== undefined);
    const places = ordered.map((row) => row.position).sort((a, b) => a - b);
    let moved = false;
    for (const [i, row] of ordered.entries()) {
      if (row.position === places[i]) continue;
      await this.prisma.signupAssignment.update({
        where: { id: row.id },
        data: { position: places[i] },
      });
      moved = true;
    }
    return moved;
  }

  async delete(event: EventRow, assignmentId: string): Promise<void> {
    const existing = await this.find(event.id, assignmentId);
    if (existing.messageId) await this.events.deleteQuietly(event.channelId, existing.messageId);
    await this.prisma.signupAssignment.delete({ where: { id: assignmentId } });
    this.realtime.publish(event.guildId, 'signup');
  }

  /** New positions, in the given order (ids of the event's assignments). */
  async reorder(event: EventRow, ids: readonly string[]): Promise<void> {
    const existing = await this.prisma.signupAssignment.findMany({
      where: { eventId: event.id },
      select: { id: true },
    });
    const known = new Set(existing.map((row) => row.id));
    if (ids.length !== known.size || ids.some((id) => !known.has(id))) {
      throw new BadRequestException('The assignments changed meanwhile. Reload the page.');
    }
    await this.prisma.$transaction(
      ids.map((id, position) =>
        this.prisma.signupAssignment.update({ where: { id }, data: { position } }),
      ),
    );
    this.realtime.publish(event.guildId, 'signup');
  }

  /** The guild's other events that have assignments, newest first: what can be copied here. */
  async sources(event: EventRow) {
    const events = await this.prisma.signupEvent.findMany({
      where: {
        guildId: event.guildId,
        id: { not: event.id },
        kind: 'CHARACTERS',
        assignments: { some: {} },
      },
      orderBy: { startsAt: 'desc' },
      take: 20,
      select: {
        id: true,
        title: true,
        startsAt: true,
        timezone: true,
        assignments: {
          select: {
            id: true,
            title: true,
            scope: true,
            scopeLabel: true,
            position: true,
            raid: true,
            team: true,
          },
        },
      },
    });
    return events.map((source) => ({
      id: source.id,
      title: source.title,
      startsAt: source.startsAt.toISOString(),
      timezone: source.timezone,
      assignments: [...source.assignments].sort(byPostingOrder).map((assignment) => ({
        id: assignment.id,
        title: assignment.title,
        scope: assignment.scope,
        scopeLabel: assignment.scopeLabel,
      })),
    }));
  }

  /**
   * Copies some of another event's assignments here, at the end, images included, for `team` (in
   * a split event; 1 otherwise). People are matched to this event's sign-ups by the same
   * character, else the same Discord account (the absent don't count); anyone not signed up here
   * is left out, and `dropped` says how many such mentions there were. While that team's
   * assignments are posted, the copies are posted too.
   */
  async copyFrom(
    event: EventRow,
    sourceEventId: string,
    assignmentIds: readonly string[],
    team = 1,
  ): Promise<{ copied: number; dropped: number }> {
    if (!Number.isInteger(team) || team < 1 || team > teamCount(event)) {
      throw new BadRequestException('That team no longer exists. Reload the page.');
    }
    const source = UUID.test(sourceEventId)
      ? await this.prisma.signupEvent.findFirst({
          where: { id: sourceEventId, guildId: event.guildId },
          include: {
            entries: { select: { id: true, characterId: true, discordUserId: true } },
            assignments: { include: { images: { orderBy: { createdAt: 'asc' } } } },
          },
        })
      : null;
    if (!source || source.id === event.id)
      throw new NotFoundException('That event no longer exists.');
    const chosen = source.assignments
      .filter((assignment) => assignmentIds.includes(assignment.id))
      .sort(byPostingOrder);
    if (chosen.length === 0) throw new BadRequestException('Pick at least one assignment to copy.');

    const here = event.entries.filter((entry) => entry.status !== 'ABSENT');
    const byCharacter = new Map(
      here.filter((entry) => entry.characterId).map((entry) => [entry.characterId, entry.id]),
    );
    const byPerson = new Map(here.map((entry) => [entry.discordUserId, entry.id]));
    const before = new Map(source.entries.map((entry) => [entry.id, entry]));
    const mapEntry = (entryId: string): string | null => {
      const old = before.get(entryId);
      if (!old) return null;
      return (
        (old.characterId ? byCharacter.get(old.characterId) : undefined) ??
        byPerson.get(old.discordUserId) ??
        null
      );
    };

    const posted = await this.anyPosted(event, team);
    const last = await this.prisma.signupAssignment.aggregate({
      where: { eventId: event.id },
      _max: { position: true },
    });
    let position = (last._max.position ?? -1) + 1;
    let dropped = 0;
    const created: string[] = [];
    for (const assignment of chosen) {
      const remapped = remapLines(readLines(assignment.lines), mapEntry);
      dropped += remapped.dropped;
      const copy = await this.prisma.signupAssignment.create({
        data: {
          eventId: event.id,
          raid: raidNumberOf(event),
          team,
          ...this.fields({
            team,
            scope: assignment.scope,
            scopeLabel: assignment.scopeLabel,
            title: assignment.title,
            lines: remapped.lines,
            notes: assignment.notes,
            mentions: assignment.mentions,
            marker: isMarker(assignment.marker) ? assignment.marker : null,
            imageIds: [],
          }),
          position: position++,
        },
      });
      for (const image of assignment.images) {
        await this.prisma.signupImage.create({
          data: {
            eventId: event.id,
            assignmentId: copy.id,
            contentType: image.contentType,
            size: image.size,
            data: image.data,
          },
        });
      }
      created.push(copy.id);
    }
    if (posted) {
      for (const id of created) await this.post(event, id);
    }
    this.realtime.publish(event.guildId, 'signup');
    return { copied: created.length, dropped };
  }

  /**
   * Posts every assignment that isn't in Discord yet, in posting order: one team's (`team`, of the
   * raid the event is seen as) in a split event, else all.
   */
  async postAll(event: EventRow, team?: number): Promise<void> {
    const assignments = await this.list(event.id);
    for (const assignment of assignments) {
      const theirs = assignment.team === team && assignment.raid === raidNumberOf(event);
      if (team !== undefined && !theirs) continue;
      if (!assignment.messageId) await this.post(event, assignment.id);
    }
    this.realtime.publish(event.guildId, 'signup');
  }

  /**
   * Deletes every assignment message from Discord (one team's, of the raid the event is seen as,
   * when `team` is given); the assignments themselves stay.
   */
  async removeMessages(event: EventRow, team?: number): Promise<void> {
    const which = { eventId: event.id, ...(team ? { raid: raidNumberOf(event), team } : {}) };
    const posted = await this.prisma.signupAssignment.findMany({
      where: { ...which, messageId: { not: null } },
      select: { id: true, messageId: true },
    });
    for (const assignment of posted) {
      await this.events.deleteQuietly(event.channelId, assignment.messageId as string);
    }
    await this.prisma.signupAssignment.updateMany({
      where: which,
      data: { messageId: null },
    });
    this.realtime.publish(event.guildId, 'signup');
  }

  /** Stores an uploaded image for one of the event's assignments, checking it really is one. */
  async uploadImage(event: EventRow, data: Buffer): Promise<{ id: string; contentType: string }> {
    if (data.length === 0) throw new BadRequestException('No image was sent.');
    if (data.length > MAX_IMAGE_BYTES) {
      throw new BadRequestException(
        `The image can be at most ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`,
      );
    }
    const contentType = sniffImageType(data);
    if (!contentType)
      throw new BadRequestException('The image must be a PNG, JPEG, GIF or WebP file.');
    return this.prisma.signupImage.create({
      data: { eventId: event.id, contentType, size: data.length, data: new Uint8Array(data) },
      select: { id: true, contentType: true },
    });
  }

  async getImage(eventId: string, imageId: string) {
    if (!UUID.test(imageId)) return null;
    const image = await this.prisma.signupImage.findFirst({ where: { id: imageId, eventId } });
    return image ? { contentType: image.contentType, data: Buffer.from(image.data) } : null;
  }

  private fields(input: AssignmentInput) {
    return {
      scope: input.scope,
      scopeLabel: input.scopeLabel,
      title: input.title,
      lines: input.lines as unknown as object,
      notes: input.notes,
      mentions: input.mentions,
      marker: input.marker,
      // Only when it is said, so editing an assignment by hand doesn't forget which way its boss
      // is being fought.
      ...(input.strategy === undefined ? {} : { strategy: input.strategy }),
    };
  }

  private async find(eventId: string, assignmentId: string): Promise<SignupAssignment> {
    const assignment = UUID.test(assignmentId)
      ? await this.prisma.signupAssignment.findFirst({ where: { id: assignmentId, eventId } })
      : null;
    if (!assignment) throw new NotFoundException('That assignment no longer exists.');
    return assignment;
  }

  private async anyPosted(event: EventRow, team: number): Promise<boolean> {
    const count = await this.prisma.signupAssignment.count({
      where: { eventId: event.id, raid: raidNumberOf(event), team, messageId: { not: null } },
    });
    return count > 0;
  }

  private async assertImagesUsable(
    eventId: string,
    assignmentId: string | null,
    imageIds: readonly string[],
  ): Promise<void> {
    if (imageIds.length === 0) return;
    if (imageIds.some((id) => !UUID.test(id))) throw new BadRequestException('Unknown image.');
    const found = await this.prisma.signupImage.findMany({
      where: { id: { in: [...imageIds] }, eventId },
      select: { assignmentId: true, generated: true },
    });
    const usable = found.filter(
      (image) => image.assignmentId === null || image.assignmentId === assignmentId,
    );
    if (usable.length !== imageIds.length) {
      throw new BadRequestException(
        'One of the images is not available any more. Upload it again.',
      );
    }
    // The maps Autosort drew don't count: they are its, and they come and go with every run.
    if (found.filter((image) => !image.generated).length > MAX_ASSIGNMENT_IMAGES) {
      throw new BadRequestException(
        `An assignment can have at most ${MAX_ASSIGNMENT_IMAGES} images.`,
      );
    }
  }

  /** The assignment owns exactly these images; ones it dropped are left for the worker to remove. */
  private async attachImages(
    eventId: string,
    assignmentId: string,
    imageIds: readonly string[],
  ): Promise<void> {
    await this.prisma.signupImage.updateMany({
      where: { eventId, assignmentId, id: { notIn: [...imageIds] } },
      data: { assignmentId: null },
    });
    if (imageIds.length > 0) {
      await this.prisma.signupImage.updateMany({
        where: { eventId, id: { in: [...imageIds] } },
        data: { assignmentId },
      });
    }
  }

  /**
   * Writes a raid marker as the guild's own emoji (`<:m_diamond:123>`), for the sentences a
   * boss's assignment reads as. Nothing when Discord hasn't the emojis (it is uploading them, or
   * refused): a marker is the sentence's decoration, not what it says.
   */
  private async markerText(guildId: string): Promise<(marker: Marker) => string> {
    const guild = await this.prisma.guild.findUnique({
      where: { id: guildId },
      select: { gameVersion: true },
    });
    if (!guild) return () => '';
    const markers = await this.classEmojis.markersFor(guild.gameVersion);
    return (marker) => emojiText(markers(MARKER_LABELS[marker]));
  }

  /** Posts the assignment's message, or replaces it (text and images) when it is posted. */
  private async post(event: EventRow, assignmentId: string): Promise<void> {
    const [assignment, now] = await Promise.all([
      this.prisma.signupAssignment.findUniqueOrThrow({
        where: { id: assignmentId },
        include: { images: { orderBy: { createdAt: 'asc' } } },
      }),
      this.events.loadById(event.id),
    ]);
    const seen = (now && findRaid(now, assignment.raid)) ?? event;
    const message = renderAssignmentMessage(
      { ...assignment, lines: readLines(assignment.lines) },
      (now?.entries ?? []).map(toEntryView),
      // Its team, in a split event, and its raid, on one with several ("## Totems · Team 2").
      { number: assignment.team, count: teamCount(seen), raid: seen.raidName },
      // The raid markers as the guild's own emojis, in front of a sentence's subject.
      await this.markerText(event.guildId),
    );
    const files: BotFile[] = assignment.images.map((image, index) => ({
      name: `assignment-${index + 1}.${image.contentType.split('/')[1] ?? 'png'}`,
      data: Buffer.from(image.data),
      contentType: image.contentType,
    }));
    try {
      if (assignment.messageId) {
        try {
          await this.discord.editRichMessage(event.channelId, assignment.messageId, message, files);
          return;
        } catch (error) {
          // Deleted in Discord meanwhile: post it again below.
          if (!isDiscordError(error, UNKNOWN_MESSAGE)) throw error;
        }
      }
      const messageId = await this.discord.sendRichMessage(event.channelId, message, files);
      await this.prisma.signupAssignment.update({
        where: { id: assignmentId },
        data: { messageId },
      });
    } catch (error) {
      throw new BadRequestException(
        `Could not post “${assignment.title}”: ${describeDiscordError(error)}`,
      );
    }
  }
}
