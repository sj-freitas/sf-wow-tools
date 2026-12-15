import type { Prisma } from '@prisma/client';
import type { CharacterName } from './character-name';

/**
 * A character renamed in game (a name change, or a name the game flagged and its player picked
 * anew) is renamed here by changing its name, on its page or through the MCP server
 * (CharactersService.update). Everything else points at the character by its id -- the roster, its
 * sign-ups and assignments, Officer notes, attributes, professions, attunements -- so all of that
 * follows by itself. What doesn't is text people wrote with the name in it, so that is rewritten
 * too, in the guilds the character is in (another realm can have a character of the same name):
 *
 * - the bios of the character and of its guildmates' characters,
 * - the guilds' Officer notes and home page,
 * - scheduled posts and plugins (every text in their settings; not a post's name, which other
 *   posts may point at),
 * - sign-up events (title, description), sign-ups' notes and assignments (title, tasks).
 *
 * Only the whole name is replaced, as it is shown ("Zya Milfred") or typed for the bot
 * ("Zya-Milfred"), and never inside a longer word. A first name alone isn't the character (two
 * can share one), so it is left as it is, unless the game has no last names. History is left as it
 * was: Officer conversations and what posts and plugins already did.
 */

/** The forms a name is written in, and what each becomes: "Zya Milfred", "Zya-Milfred". */
function forms(from: CharacterName, to: CharacterName): [RegExp, string][] {
  const separators = from.lastName === '' ? [''] : [' ', '-'];
  return separators.map((separator) => {
    const before =
      from.lastName === '' ? from.firstName : from.firstName + separator + from.lastName;
    const after = to.lastName === '' ? to.firstName : to.firstName + separator + to.lastName;
    // Names are letters and marks only (parseCharacterName), but escaped all the same.
    const pattern = before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return [new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${pattern}(?![\\p{L}\\p{M}\\p{N}])`, 'gu'), after];
  });
}

/** `text` with the character's old name replaced by the new one, wherever it is a whole name. */
export function replaceName(text: string, from: CharacterName, to: CharacterName): string {
  return forms(from, to).reduce(
    (result, [pattern, after]) => result.replace(pattern, () => after),
    text,
  );
}

/** The same for every string in a JSON value (a post's or plugin's settings, assignment lines). */
export function replaceNameInJson(value: unknown, from: CharacterName, to: CharacterName): unknown {
  if (typeof value === 'string') return replaceName(value, from, to);
  if (Array.isArray(value)) return value.map((item) => replaceNameInJson(item, from, to));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, replaceNameInJson(item, from, to)]),
    );
  }
  return value;
}

const changedJson = (before: unknown, after: unknown) =>
  JSON.stringify(before) !== JSON.stringify(after);

/**
 * Rewrites the old name in the text of `guildIds` and in the character's own bio (see above), in
 * `tx`, the transaction that renames the character. Returns how many texts changed.
 */
export async function rewriteMentions(
  tx: Prisma.TransactionClient,
  characterId: string,
  guildIds: string[],
  from: CharacterName,
  to: CharacterName,
): Promise<number> {
  const replace = (text: string) => replaceName(text, from, to);
  // Every form of the name has the first name in it: only texts with it are read.
  const mentions = { contains: from.firstName };
  const inGuilds = { in: guildIds };
  let changed = 0;

  const bios = await tx.character.findMany({
    where: {
      bio: mentions,
      OR: [{ id: characterId }, { guilds: { some: { guildId: inGuilds } } }],
    },
    select: { id: true, bio: true },
  });
  for (const { id, bio } of bios) {
    if (replace(bio) === bio) continue;
    await tx.character.update({ where: { id }, data: { bio: replace(bio) }, select: { id: true } });
    changed++;
  }

  const notes = await tx.characterOfficerNote.findMany({
    where: { guildId: inGuilds, markdown: mentions },
    select: { id: true, markdown: true },
  });
  for (const { id, markdown } of notes) {
    if (replace(markdown) === markdown) continue;
    await tx.characterOfficerNote.update({ where: { id }, data: { markdown: replace(markdown) } });
    changed++;
  }

  const homes = await tx.guild.findMany({
    where: { id: inGuilds, homeMarkdown: mentions },
    select: { id: true, homeMarkdown: true },
  });
  for (const { id, homeMarkdown } of homes) {
    if (homeMarkdown === null || replace(homeMarkdown) === homeMarkdown) continue;
    await tx.guild.update({ where: { id }, data: { homeMarkdown: replace(homeMarkdown) } });
    changed++;
  }

  const tasks = await tx.scheduledTask.findMany({
    where: { guildId: inGuilds },
    select: { id: true, config: true },
  });
  for (const { id, config } of tasks) {
    const rewritten = replaceNameInJson(config, from, to);
    if (!changedJson(config, rewritten)) continue;
    await tx.scheduledTask.update({
      where: { id },
      data: { config: rewritten as Prisma.InputJsonValue },
    });
    changed++;
  }

  const plugins = await tx.guildPlugin.findMany({
    where: { guildId: inGuilds },
    select: { id: true, config: true },
  });
  for (const { id, config } of plugins) {
    const rewritten = replaceNameInJson(config, from, to);
    if (!changedJson(config, rewritten)) continue;
    await tx.guildPlugin.update({
      where: { id },
      data: { config: rewritten as Prisma.InputJsonValue },
    });
    changed++;
  }

  const events = await tx.signupEvent.findMany({
    where: { guildId: inGuilds, OR: [{ title: mentions }, { description: mentions }] },
    select: { id: true, title: true, description: true },
  });
  for (const { id, title, description } of events) {
    if (replace(title) === title && replace(description) === description) continue;
    await tx.signupEvent.update({
      where: { id },
      data: { title: replace(title), description: replace(description) },
    });
    changed++;
  }

  const entries = await tx.signupEntry.findMany({
    where: { event: { guildId: inGuilds }, note: mentions },
    select: { id: true, note: true },
  });
  for (const { id, note } of entries) {
    if (replace(note) === note) continue;
    await tx.signupEntry.update({ where: { id }, data: { note: replace(note) } });
    changed++;
  }

  const assignments = await tx.signupAssignment.findMany({
    where: { event: { guildId: inGuilds } },
    select: { id: true, title: true, lines: true },
  });
  for (const { id, title, lines } of assignments) {
    const rewritten = replaceNameInJson(lines, from, to);
    if (replace(title) === title && !changedJson(lines, rewritten)) continue;
    await tx.signupAssignment.update({
      where: { id },
      data: { title: replace(title), lines: rewritten as Prisma.InputJsonValue },
    });
    changed++;
  }

  return changed;
}
