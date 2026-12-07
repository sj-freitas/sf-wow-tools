import { QUALITIES, type TooltipLine } from './armory-equipment';

/**
 * A recipe as Wowhead's tooltip for its spell writes it (`nether.wowhead.com/<path>/tooltip/spell/<id>`,
 * not an official API, watched answering for Forever in December 2026): what it requires, its tools,
 * its reagents with their counts, its description, and the item it makes with how many. The HTML is
 * Wowhead's own; anything it doesn't have is left empty.
 */
export interface WowheadRecipe {
  /** "Requires Cloak" (an enchantment's target). */
  requires: string | null;
  tools: string[];
  /** `id` null when Wowhead only names it ("Item #234010"). */
  reagents: { id: number | null; name: string; count: number }[];
  description: string | null;
  creates: { id: number; name: string; quality: string; count: number } | null;
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** HTML as plain text: tags out, entities decoded, spaces collapsed. */
export function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|[a-z]+);/gi, (entity, name: string) =>
      name.startsWith('#')
        ? String.fromCodePoint(Number(name.slice(1)))
        : (ENTITIES[name.toLowerCase()] ?? entity),
    )
    .replace(/\s+/g, ' ')
    .trim();
}

/** The `<div class="indent …">` after a heading ("Tools:", "Reagents:"): its inner HTML. */
const section = (html: string, heading: string): string | null =>
  new RegExp(`${heading}:<br\\s*/?>\\s*<div class="indent[^"]*">(.*?)</div>`, 's').exec(
    html,
  )?.[1] ?? null;

export function parseWowheadRecipe(html: string): WowheadRecipe {
  // The item made: the first linked item in a quality's colour, outside the reagents' list.
  const made =
    /<span class="q(\d)"><a href="[^"]*?item=(\d+)[^"]*">(.*?)<\/a><\/span>(?:\s*\((\d+)\))?/s.exec(
      html,
    );
  const spellPart = made ? html.slice(0, made.index) : html;

  const requires = /<span class="wowhead-tooltip-requirements">(.*?)<\/span>/s.exec(spellPart)?.[1];
  const tools = section(spellPart, 'Tools');
  const reagents = section(spellPart, 'Reagents');
  const description = /<div class="q">(.*?)<\/div>/s.exec(spellPart)?.[1];

  return {
    requires: requires ? plainText(requires) || null : null,
    tools: tools
      ? plainText(tools)
          .split(/\s*,\s*/)
          .filter(Boolean)
      : [],
    reagents: reagents
      ? [
          ...reagents.matchAll(
            /<a href="[^"]*?item=(\d+)[^"]*">(.*?)<\/a>(?:&nbsp;\((\d+)\))?|Item #(\d+)(?:&nbsp;\((\d+)\))?/gs,
          ),
        ].map((match) =>
          match[1]
            ? { id: Number(match[1]), name: plainText(match[2]), count: Number(match[3] ?? 1) }
            : { id: null, name: `Item #${match[4]}`, count: Number(match[5] ?? 1) },
        )
      : [],
    description: description ? plainText(description) || null : null,
    creates: made
      ? {
          id: Number(made[2]),
          name: plainText(made[3]),
          quality: QUALITIES[Number(made[1])] ?? 'common',
          count: Math.max(1, Number(made[4] ?? 1)),
        }
      : null,
  };
}

/**
 * A recipe's tooltip for the page: the item it makes (its stats, as the armory writes an item's
 * tooltip: `itemLines`, empty when the armory doesn't have it), what the spell says, then what
 * it takes. `name` is the recipe's; the item made is named under it when it is called otherwise or
 * comes more than one at a time ("Smelt Bronze" makes two Bronze Bars).
 */
export function recipeLines(
  name: string,
  recipe: WowheadRecipe,
  itemLines: TooltipLine[],
): TooltipLine[] {
  const lines: TooltipLine[] = [];
  const gap = () => {
    if (lines.length > 0 && lines[lines.length - 1].text !== '') lines.push({ text: '' });
  };
  const { creates } = recipe;
  if (creates && (creates.name !== name || creates.count > 1)) {
    lines.push({
      text: `Creates ${creates.name}${creates.count > 1 ? ` (${creates.count})` : ''}`,
    });
  }
  lines.push(...itemLines);
  if (recipe.description) {
    gap();
    lines.push({ text: recipe.description, tone: 'gold' });
  }
  if (recipe.requires || recipe.tools.length > 0 || recipe.reagents.length > 0) gap();
  if (recipe.requires) lines.push({ text: recipe.requires });
  if (recipe.tools.length > 0) lines.push({ text: `Tools: ${recipe.tools.join(', ')}` });
  if (recipe.reagents.length > 0) {
    lines.push({ text: 'Reagents', tone: 'gold' });
    for (const reagent of recipe.reagents) {
      lines.push({ text: reagent.name, right: String(reagent.count), tone: 'reagent' });
    }
  }
  return lines;
}
