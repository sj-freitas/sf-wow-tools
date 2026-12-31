import type { Role } from '@prisma/client';
import type { APIEmbed } from 'discord-api-types/v10';
import { ROLE_LABELS } from '../characters/role-labels';
import { groupEquipment, type ApplicationItem } from './application-equipment';

/** Discord's limit for one field of an embed. */
const MAX_FIELD = 1024;

/** What an application says, for its post in Discord. */
export interface ApplicationPost {
  /** The character, and its page on the website. */
  name: string;
  url: string;
  level: number;
  race: string;
  class: string;
  primaryRole: Role;
  optionalRole: Role | null;
  /** The talent tree with the most points in the build it was logged out in; null when unknown. */
  spec: { talentTree: string; points: number | null } | null;
  /** What it was wearing; empty when the armory had nothing. */
  equipment: ApplicationItem[];
  /** The character's whole body, from the armory. */
  renderUrl: string | null;
  introduction: string | null;
  applicantDiscordId: string;
  referral: string | null;
}

/** The items' names, each a link to its page, as many as fit in a field. */
export function itemsText(items: readonly ApplicationItem[]): string {
  let text = '';
  for (const { name, link } of items) {
    const next = `${text}${text && ' · '}[${name}](${link})`;
    if (next.length > MAX_FIELD) break;
    text = next;
  }
  return text;
}

/** The embed an application is posted as. Nothing in it pings anyone (the bot's posts don't). */
export function applicationEmbed(post: ApplicationPost): APIEmbed {
  const field = (name: string, value: string, inline = true) => ({ name, value, inline });
  return {
    title: post.name,
    url: post.url,
    description: [`Level ${post.level} ${post.race} ${post.class}`, post.introduction]
      .filter(Boolean)
      .join('\n\n'),
    fields: [
      field('Primary role', ROLE_LABELS[post.primaryRole]),
      ...(post.optionalRole ? [field('Optional role', ROLE_LABELS[post.optionalRole])] : []),
      ...(post.spec
        ? [
            field(
              'Spec',
              post.spec.points === null
                ? post.spec.talentTree
                : `${post.spec.talentTree} (${post.spec.points} points)`,
            ),
          ]
        : []),
      field('Applicant', `<@${post.applicantDiscordId}>`),
      ...(post.referral ? [field('Referral', post.referral)] : []),
      ...(post.equipment.length > 0
        ? groupEquipment(post.equipment).map(({ name, items }) =>
            field(name, itemsText(items), false),
          )
        : [field('Equipment', 'None in the armory', false)]),
    ],
    ...(post.renderUrl ? { image: { url: post.renderUrl } } : {}),
  };
}

/** The post's (or thread's) name while the application is open: no emoji. */
export const threadName = (name: string, primaryRole: Role, optionalRole: Role | null): string =>
  `${name} (${[primaryRole, ...(optionalRole ? [optionalRole] : [])]
    .map((role) => ROLE_LABELS[role])
    .join(' / ')})`;

const APPROVED = '✅';
const REJECTED = '❌';

/** The post's name once decided: as it is, with a check or a cross in front. */
export const decidedThreadName = (current: string, approved: boolean): string =>
  `${approved ? APPROVED : REJECTED} ${current.replace(/^(?:✅|❌)\s*/u, '')}`;
