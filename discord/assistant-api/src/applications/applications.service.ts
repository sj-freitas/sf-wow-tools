import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { ApplicationStatus, Role } from '@prisma/client';
import { CharacterLogService, tracked } from '../characters/character-log.service';
import { GuildAttributesService } from '../characters/guild-attributes.service';
import { PrismaService } from '../database/prisma.service';
import { DiscordBotService } from '../discord/discord-bot.service';
import { UNKNOWN_CHANNEL, describeDiscordError, isDiscordError } from '../discord/discord-errors';
import { ProblemsService } from '../problems/problems.service';
import { RealtimeService } from '../realtime/realtime.service';
import { decidedThreadName } from './application-embed';
import type { ApplicationItem } from './application-equipment';
import { ApplicationSettingsService } from './application-settings.service';
import { channelProblem } from './apply.service';

/** The longest message an Officer can add to an approval: it goes in one Discord message. */
export const MAX_APPROVAL_MESSAGE = 1500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ApplicationDto {
  id: string;
  status: ApplicationStatus;
  isPrivate: boolean;
  /** As they were when it was sent. */
  characterName: string;
  characterClass: string;
  characterLevel: number;
  /** The character now, for the link to its page; null when it isn't on the roster any more. */
  character: { id: string; firstName: string; lastName: string } | null;
  applicantName: string;
  primaryRole: Role;
  optionalRole: Role | null;
  referral: string | null;
  introduction: string | null;
  /** What it was wearing when it was sent; null when the armory had nothing. */
  equipment: ApplicationItem[] | null;
  /** The character's whole body, on Blizzard's site (it follows the character's gear). */
  renderUrl: string | null;
  /** Its post or thread in Discord. */
  discordUrl: string;
  createdAt: string;
  decidedAt: string | null;
  /** Only told to Officers. */
  decidedByName: string | null;
}

export interface Decision {
  approved: boolean;
  /** Who decides, by name. */
  by: string;
  /** For an approval: tell the applicant in a DM, with a few words of the Officer's or none. */
  dm: { message: string } | null;
}

/**
 * A guild's applications as the website shows them, and what an Officer decides about each. Who may
 * do what is the caller's check.
 */
@Injectable()
export class ApplicationsService {
  private readonly logger = new Logger(ApplicationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: ApplicationSettingsService,
    private readonly attributes: GuildAttributesService,
    private readonly bot: DiscordBotService,
    private readonly realtime: RealtimeService,
    @Optional() private readonly log?: CharacterLogService,
    @Optional() private readonly problems?: ProblemsService,
  ) {}

  /** The newest first, the open ones before the decided. Private ones only for Officers. */
  async list(guildId: string, forOfficer: boolean): Promise<ApplicationDto[]> {
    const rows = await this.prisma.guildApplication.findMany({
      where: { guildId, ...(forOfficer ? {} : { isPrivate: false }) },
      orderBy: { createdAt: 'desc' },
      include: {
        character: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            guilds: { where: { guildId }, select: { id: true } },
          },
        },
      },
    });
    const applications = rows.map((row): ApplicationDto => ({
      id: row.id,
      status: row.status,
      isPrivate: row.isPrivate,
      characterName: row.characterName,
      characterClass: row.characterClass,
      characterLevel: row.characterLevel,
      character:
        row.character && row.character.guilds.length > 0
          ? {
              id: row.character.id,
              firstName: row.character.firstName,
              lastName: row.character.lastName,
            }
          : null,
      applicantName: row.applicantName,
      primaryRole: row.primaryRole,
      optionalRole: row.optionalRole,
      referral: row.referral,
      introduction: row.introduction,
      // Only ever written by ApplyService.
      equipment: row.equipment as ApplicationItem[] | null,
      renderUrl: row.renderUrl,
      discordUrl: `https://discord.com/channels/${row.serverId}/${row.threadId}`,
      createdAt: row.createdAt.toISOString(),
      decidedAt: row.decidedAt?.toISOString() ?? null,
      decidedByName: forOfficer ? row.decidedByName : null,
    }));
    const open = ({ status }: ApplicationDto) => status === 'PENDING';
    return [...applications.filter(open), ...applications.filter((one) => !open(one))];
  }

  /**
   * Approves or rejects an open application: its post in Discord gets a check or a cross in front
   * of its name and is locked, and the character loses the Applicant tag; a rejected one stays on
   * the roster with the Rejected tag. Discord comes first: when the post can't be changed, nothing
   * is, and the Officer is told what to fix. A post someone deleted is no obstacle.
   *
   * `dmDelivered`: null when no message was asked for, false when the applicant takes none.
   */
  async decide(
    guildId: string,
    applicationId: string,
    { approved, by, dm }: Decision,
  ): Promise<{ dmDelivered: boolean | null }> {
    if (dm && dm.message.length > MAX_APPROVAL_MESSAGE) {
      throw new BadRequestException(
        `The message can be at most ${MAX_APPROVAL_MESSAGE} characters.`,
      );
    }
    const application = UUID.test(applicationId)
      ? await this.prisma.guildApplication.findFirst({
          where: { id: applicationId, guildId },
          include: { guild: { select: { name: true } } },
        })
      : null;
    if (!application) throw new NotFoundException('That application no longer exists.');

    // Taken only while it is still open: of two Officers deciding at once, the first one does.
    const { count } = await this.prisma.guildApplication.updateMany({
      where: { id: applicationId, status: 'PENDING' },
      data: {
        status: approved ? 'APPROVED' : 'REJECTED',
        decidedAt: new Date(),
        decidedByName: by,
      },
    });
    if (count === 0) {
      throw new ConflictException('Someone already decided this application. Reload the page.');
    }
    const problem = channelProblem(guildId, application.isPrivate);
    try {
      await this.bot.lockThread(application.threadId, (name) => decidedThreadName(name, approved));
    } catch (error) {
      if (!isDiscordError(error, UNKNOWN_CHANNEL)) {
        await this.prisma.guildApplication.updateMany({
          where: { id: applicationId },
          data: { status: 'PENDING', decidedAt: null, decidedByName: null },
        });
        await this.problems?.report({ ...problem, channelId: application.channelId }, error);
        throw new BadGatewayException(
          `The post in Discord could not be renamed and locked, so nothing was decided: ${describeDiscordError(error)}`,
        );
      }
    }
    await this.problems?.clear(problem);

    const { characterId } = application;
    if (characterId) {
      const { applicantAttributeId, rejectedAttributeId } = await this.settings.get(guildId);
      await tracked(this.log, guildId, characterId, by, () =>
        this.attributes.change(guildId, characterId, {
          add: approved ? null : rejectedAttributeId,
          remove: [applicantAttributeId],
        }),
      );
      await this.log?.record(
        guildId,
        characterId,
        { kind: 'APPLICATION', text: `Application ${approved ? 'approved' : 'rejected'}` },
        by,
      );
    }
    this.realtime.publish(guildId, 'applications');

    if (!approved || !dm) return { dmDelivered: null };
    return {
      dmDelivered: await this.tell(
        application.applicantDiscordId,
        [
          `Your application to **${application.guild.name}** with **${application.characterName}** was approved.`,
          ...(dm.message ? [dm.message] : []),
        ].join('\n\n'),
      ),
    };
  }

  private async tell(discordUserId: string, text: string): Promise<boolean> {
    try {
      await this.bot.sendDirectText(discordUserId, text);
      return true;
    } catch (error) {
      this.logger.warn(`Could not tell an applicant: ${describeDiscordError(error)}`);
      return false;
    }
  }
}
