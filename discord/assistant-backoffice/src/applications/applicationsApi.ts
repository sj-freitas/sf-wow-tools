import { request } from '../api';
import type { Role } from '../types';

export type ApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

/** An application to the guild, sent with `/apply` in Discord. */
export interface Application {
  id: string;
  status: ApplicationStatus;
  /** Only Officers get these. */
  isPrivate: boolean;
  /** As they were when it was sent. */
  characterName: string;
  characterClass: string;
  characterLevel: number;
  /** The character now; null when it isn't on the roster any more. */
  character: { id: string; firstName: string; lastName: string } | null;
  applicantName: string;
  primaryRole: Role;
  optionalRole: Role | null;
  referral: string | null;
  /** Null when the armory had no gear to score. */
  enchants: { points: number; max: number } | null;
  /** Its post or thread in Discord. */
  discordUrl: string;
  createdAt: string;
  decidedAt: string | null;
  /** Who decided; only Officers get it. */
  decidedByName: string | null;
}

export interface ChannelTarget {
  serverId: string;
  channelId: string;
}

export interface ApplicationSettings {
  /** A forum channel: each public application is a post in it. */
  publicChannel: ChannelTarget | null;
  /** A text channel: each private application is a message with a thread. */
  privateChannel: ChannelTarget | null;
  /** The attribute a character has while its application is open. */
  applicantAttributeId: string | null;
  /** The one it gets when it is rejected. */
  rejectedAttributeId: string | null;
}

/** The open ones first, then the newest. Members get the public ones only. */
export const fetchApplications = (guildId: string): Promise<{ applications: Application[] }> =>
  request('GET', `/api/guilds/${guildId}/applications`);

export const fetchApplicationSettings = (guildId: string): Promise<ApplicationSettings> =>
  request('GET', `/api/guilds/${guildId}/applications/settings`);

export const saveApplicationSettings = (
  guildId: string,
  settings: ApplicationSettings,
): Promise<void> => request('PUT', `/api/guilds/${guildId}/applications/settings`, settings);

/** `dmDelivered`: null when no message was asked for, false when the applicant takes none. */
export const approveApplication = (
  guildId: string,
  id: string,
  dm: { sendMessage: boolean; message: string },
): Promise<{ dmDelivered: boolean | null }> =>
  request('POST', `/api/guilds/${guildId}/applications/${id}/approve`, dm);

export const rejectApplication = (guildId: string, id: string): Promise<void> =>
  request('POST', `/api/guilds/${guildId}/applications/${id}/reject`);
