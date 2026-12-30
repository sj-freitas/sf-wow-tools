import type { Role } from '../types';
import type { Application, ApplicationStatus } from './applicationsApi';

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  PENDING: 'Open',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

/** "Healer", or "Healer, or Ranged DPS" with an optional role. */
export const rolesText = (
  { primaryRole, optionalRole }: Pick<Application, 'primaryRole' | 'optionalRole'>,
  labels: Record<Role, string>,
): string =>
  optionalRole ? `${labels[primaryRole]}, or ${labels[optionalRole]}` : labels[primaryRole];

/** "Enchants 82% (18 of 22 points)": as the post in Discord says it. */
export const enchantsText = (enchants: Application['enchants']): string =>
  enchants && enchants.max > 0
    ? `Enchants ${Math.round((enchants.points / enchants.max) * 100)}% (${enchants.points} of ${enchants.max} points)`
    : 'No gear to score in the armory';

/** What the Officer is told after approving: whether the applicant got the message, if any. */
export function approvedNote(
  { characterName, applicantName }: Pick<Application, 'characterName' | 'applicantName'>,
  dmDelivered: boolean | null,
): string {
  if (dmDelivered === null) return `${characterName} approved`;
  return dmDelivered
    ? `${characterName} approved, and ${applicantName} was told`
    : `${characterName} approved, but the bot could not message ${applicantName}: they don't take direct messages from it. Tell them yourself.`;
}
