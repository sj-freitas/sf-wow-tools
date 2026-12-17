import type { GuildAttribute } from './types';

/**
 * The roster without the characters a hidden attribute ("PuG") is on. Picking a hidden attribute
 * in the filter (`picked`, attribute names) brings its characters back, even ones that also have
 * another hidden attribute.
 */
export function withoutHidden<Row extends { character: { id: string } }>(
  rows: readonly Row[],
  attributes: readonly GuildAttribute[],
  picked: readonly string[],
): Row[] {
  const hidden = attributes.filter((attribute) => attribute.hidden);
  if (hidden.length === 0) return [...rows];
  const shownAnyway = new Set(
    hidden
      .filter((attribute) => picked.includes(attribute.name))
      .flatMap((attribute) => attribute.characterIds),
  );
  const left = new Set(
    hidden
      .filter((attribute) => !picked.includes(attribute.name))
      .flatMap((attribute) => attribute.characterIds),
  );
  return rows.filter(({ character }) => !left.has(character.id) || shownAnyway.has(character.id));
}
