import type { SignupEvent, SignupTeam } from '@prisma/client';

/**
 * Splitting an event into teams (Sérgio, 2026-12-17: "there can be multiple setups from the same
 * sign up event … 'Split this Event' … we can announce 2 rosters. The bench is shared between them
 * and so is the player pool, but … if a player is set on one group it can't be set on another. The
 * event size dictates the size of each team"). Each team is a raid of its own: its groups (as
 * many as the raid size takes), its setup post, its leader and master looter, and its
 * assignments. The sign-ups and the bench are the event's.
 */

/** The most teams an event can be split into. */
export const MAX_TEAMS = 4;

/** A team's setup post and raid roles: team 1's are the event's own fields, later ones a row. */
export interface TeamSetup {
  number: number;
  setupMessageId: string | null;
  setupMentions: boolean;
  setupShowsBench: boolean;
  /** Team 1: its creator unless changed. A later team: null until someone is picked. */
  leaderDiscordUserId: string | null;
  masterLooterDiscordUserId: string | null;
}

/** Rows of `signup_teams`, and which raid the event is seen as (`raids.ts`): its first, as loaded. */
interface WithTeams {
  raid?: number;
  teams?: readonly { raid?: number }[];
}

/** The later teams of the raid the event is seen as; the rows are every raid's. */
const laterTeams = <T extends { raid?: number }>(event: {
  raid?: number;
  teams?: readonly T[];
}): T[] => (event.teams ?? []).filter((team) => (team.raid ?? 1) === (event.raid ?? 1));

type TeamFields = Pick<
  SignupEvent,
  | 'setupMessageId'
  | 'setupMentions'
  | 'setupShowsBench'
  | 'leaderDiscordUserId'
  | 'masterLooterDiscordUserId'
  | 'createdByDiscordId'
> & { raid?: number; teams?: readonly SignupTeam[] };

/**
 * Every team of the event, in order: one for an event that isn't split. Of an event with several
 * raids, the teams of the one it is seen as.
 */
export function teamsOf(event: TeamFields): TeamSetup[] {
  return [
    {
      number: 1,
      setupMessageId: event.setupMessageId,
      setupMentions: event.setupMentions,
      setupShowsBench: event.setupShowsBench,
      leaderDiscordUserId: event.leaderDiscordUserId ?? event.createdByDiscordId,
      masterLooterDiscordUserId: event.masterLooterDiscordUserId,
    },
    ...laterTeams(event)
      .sort((a, b) => a.number - b.number)
      .map((team) => ({
        number: team.number,
        setupMessageId: team.setupMessageId,
        setupMentions: team.setupMentions,
        setupShowsBench: team.setupShowsBench,
        leaderDiscordUserId: team.leaderDiscordUserId,
        masterLooterDiscordUserId: team.masterLooterDiscordUserId,
      })),
  ];
}

/** How many teams the event (the raid it is seen as) has: 1 unless it was split. */
export const teamCount = (event: WithTeams): number => 1 + laterTeams(event).length;

/** "Team 2", as the setup and the posts name a team. */
export const teamLabel = (team: number): string => `Team ${team}`;

/** Whether a sign-up is in that team's groups (the bench is no team's). */
export const inTeam = (
  entry: { groupNumber: number | null; team: number },
  team: number,
): boolean => entry.groupNumber !== null && entry.team === team;
