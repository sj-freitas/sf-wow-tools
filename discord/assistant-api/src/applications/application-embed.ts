import type { Role } from '@prisma/client';
import type { APIEmbed } from 'discord-api-types/v10';
import type { EnchantScore } from '../audit/enchant-score';
import { ROLE_LABELS } from '../characters/role-labels';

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
  /** Null when the armory had no gear for it, or its game version has no enchants to score. */
  enchants: EnchantScore | null;
  applicantDiscordId: string;
  referral: string | null;
}

/** "82% (18 of 22 points)", and which slots have no enchant at all. */
export function enchantsText(score: EnchantScore | null): string {
  if (!score || score.max === 0) return 'No gear to score in the armory';
  const bare = score.slots.filter(({ verdict }) => verdict === 'bare');
  return [
    `${score.percent}% (${score.points} of ${score.max} points)`,
    ...(bare.length > 0
      ? [`Not enchanted: ${bare.map(({ slotName }) => slotName).join(', ')}`]
      : []),
  ].join('\n');
}

/** The embed an application is posted as. Nothing in it pings anyone (the bot's posts don't). */
export function applicationEmbed(post: ApplicationPost): APIEmbed {
  const field = (name: string, value: string, inline = true) => ({ name, value, inline });
  return {
    title: post.name,
    url: post.url,
    description: `Level ${post.level} ${post.race} ${post.class}`,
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
      field('Enchants', enchantsText(post.enchants), false),
      field('Applicant', `<@${post.applicantDiscordId}>`),
      ...(post.referral ? [field('Referral', post.referral)] : []),
    ],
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
