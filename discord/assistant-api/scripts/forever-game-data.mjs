// Generates the Forever game data the raid audit reads, from the game's own data tables (its DB2
// files) as wago.tools exports them. Run it after a patch; it writes three files into
// src/game/forever/ and nothing else:
//
//  - enchant-names.ts    every enchantment's id and the text the armory shows for it, so a combat
//                        log's enchant ids can be read as the names enchants.ts is written in;
//  - consumables.ts      which spell a consumable item puts on you, and what kind of consumable it
//                        is, so a buff at the pull can be told from a class buff;
//  - held-in-off-hand.ts the items that take no off-hand enchant, so a caster's held item is not
//                        counted as a bare slot.
//
//   node scripts/forever-game-data.mjs
//
// Tables are cached in addons/.cache/wago next to the addon database's, and a build's tables never
// change, so a second run downloads nothing.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../../../addons/scripts/database/csv.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const OUT = join(HERE, '..', 'src', 'game', 'forever');
const CACHE = join(REPO, 'addons', '.cache', 'wago');
const PRODUCT = 'wowf';
const TABLES = [
  'SpellItemEnchantment',
  'SpellName',
  'SkillLineAbility',
  'Item',
  'ItemSparse',
  'ItemEffect',
  'ItemXItemEffect',
];

/** The build to read: the one already cached, or the latest wago.tools has. */
async function build() {
  const named = process.argv[2];
  if (named) return named;
  const response = await fetch('https://wago.tools/api/builds/latest');
  if (!response.ok) throw new Error(`wago.tools builds: HTTP ${response.status}`);
  const version = (await response.json())[PRODUCT]?.version;
  if (!version) throw new Error(`wago.tools has no build of ${PRODUCT}`);
  return version;
}

async function tables(version) {
  const dir = join(CACHE, `${PRODUCT}-${version}`);
  mkdirSync(dir, { recursive: true });
  const out = {};
  for (const table of TABLES) {
    const path = join(dir, `${table}.csv`);
    if (!existsSync(path)) {
      process.stderr.write(`  downloading ${table}…\n`);
      const response = await fetch(
        `https://wago.tools/db2/${table}/csv?product=${PRODUCT}&build=${version}`,
      );
      if (!response.ok) throw new Error(`wago.tools ${table}: HTTP ${response.status}`);
      writeFileSync(path, await response.text());
    }
    out[table] = parseCsv(readFileSync(path, 'utf8'));
  }
  return out;
}

/**
 * The text the armory shows for an enchantment: its name with the game's `$k1`/`$k2` placeholders
 * filled in from `EffectPointsMin_*`, which is what turns "+$k1 Agility" into "+9 Agility". Null
 * for a row the game still fills in at runtime, which can never match the armory's text.
 */
function shown(row) {
  let text = row.Name_lang ?? '';
  if (!text.trim()) return null;
  for (const i of [0, 1, 2])
    text = text.replaceAll(`$k${i + 1}`, row[`EffectPointsMin_${i}`] ?? '');
  text = text.trim();
  return text.includes('$') ? null : text;
}

/** Items the game only has for its own purposes, which no raider can bring. */
const JUNK = /deprecated|\(test\)|unused|^monster -|\[ph\]|test item/i;

// What a consumable's subclass makes it, as the game groups them.
const KINDS = { 1: 'potion', 2: 'elixir', 3: 'flask', 5: 'food', 6: 'weapon', 8: 'other' };

/**
 * Raid consumables the game does not class as consumables. The Jujus are quest items (class 12)
 * because of where they come from, but they are bought, carried and drunk like an elixir, and
 * raiders do use them — Juju Power was up on a raider through tonight's Hyjal. They come out as
 * `other`, so they show in a raider's drill-down without scoring: the guild's Consumables List
 * does not ask for them, so nobody is marked up for having one or down for not. Every other
 * quest item with a use effect is left out, because 675 of them are summoning scrolls and keys.
 */
const ALSO = /^Juju /;

const header = (what, version) =>
  `// Generated from Forever's own game data (build ${version}) by scripts/forever-game-data.mjs.\n` +
  `// ${what}\n// Do not edit by hand: run the script again instead.\n`;

const version = await build();
process.stderr.write(`Forever build ${version}\n`);
const db = await tables(version);

// ---- enchant-names.ts -------------------------------------------------------------------------
const names = new Map();
for (const row of db.SpellItemEnchantment) {
  const text = shown(row);
  if (text) names.set(Number(row.ID), text);
}
writeFileSync(
  join(OUT, 'enchant-names.ts'),
  header(
    "Every enchantment's id and the text the armory shows for it (SpellItemEnchantment: Name_lang\n" +
      '// with $k1/$k2 filled in from EffectPointsMin_*). A combat log gives the id, enchants.ts is\n' +
      '// written in the text, and this is the bridge.',
    version,
  ) +
    '\n/** An enchantment id, as a combat log gives it, to the text the armory shows for it. */\n' +
    'export const ENCHANT_NAMES: Readonly<Record<number, string>> = {\n' +
    [...names]
      .sort((a, b) => a[0] - b[0])
      .map(([id, text]) => `  ${id}: ${JSON.stringify(text)},`)
      .join('\n') +
    '\n};\n',
);
process.stderr.write(`  enchant-names.ts: ${names.size} enchantments\n`);

// ---- held-in-off-hand.ts ----------------------------------------------------------------------
const itemName = new Map(db.ItemSparse.map((row) => [row.ID, row.Display_lang ?? '']));
// Named or not: this list only answers "does this item take an off-hand enchant", and plenty of
// real items are in Item without being in ItemSparse — 11904 is one, and a druid was holding it in
// tonight's raid. Requiring a name here marked its owner down for a slot they cannot enchant.
const held = db.Item.filter((row) => row.InventoryType === '23').map((row) => Number(row.ID));
held.sort((a, b) => a - b);
writeFileSync(
  join(OUT, 'held-in-off-hand.ts'),
  header(
    'The items worn in the off hand that take no enchant (inventory type 23, "Held In Off-hand"):\n' +
      "// a caster's wand-hand book, orb or totem. A combat log says what is worn, not what kind of\n" +
      '// item it is, so without this list an off hand that cannot be enchanted would be counted as a\n' +
      '// bare slot and mark its owner down.',
    version,
  ) +
    '\n/** Item ids that take no off-hand enchant. */\n' +
    `export const HELD_IN_OFF_HAND: ReadonlySet<number> = new Set([\n${held
      .map((id) => `  ${id},`)
      .join('\n')}\n]);\n`,
);
process.stderr.write(`  held-in-off-hand.ts: ${held.length} items\n`);

// ---- consumables.ts ---------------------------------------------------------------------------
// A class ability can share a spell id with an item's effect (Forever's "Magic Candle" carries the
// mage's Fireball), and a class spell is never a consumable, so those are dropped.
const classAbilities = new Set(db.SkillLineAbility.map((row) => row.Spell));
const effectSpell = new Map(db.ItemEffect.map((row) => [row.ID, row.SpellID]));
const subclass = new Map(db.Item.map((row) => [row.ID, [row.ClassID, row.SubclassID]]));
const spells = new Map();
for (const row of db.ItemXItemEffect) {
  const spell = effectSpell.get(row.ItemEffectID);
  if (!spell || spell === '0' || classAbilities.has(spell)) continue;
  const [itemClass, itemSubclass] = subclass.get(row.ItemID) ?? [];
  const name = itemName.get(row.ItemID) ?? '';
  if (!name || JUNK.test(name)) continue;
  const kind = itemClass === '0' ? KINDS[itemSubclass] : ALSO.test(name) ? 'other' : undefined;
  if (!kind) continue;
  // The first item wins, so a consumable keeps the name of the lowest id that grants it.
  const id = Number(spell);
  if (!spells.has(id) || Number(row.ItemID) < spells.get(id).itemId) {
    spells.set(id, { kind, item: name, itemId: Number(row.ItemID) });
  }
}

// Food is the exception: eating does not apply the food's own spell but a "Well Fed" aura, and
// nothing in the data joins the two back up. Every "Well Fed" counts as food, whatever the dish.
const wellFed = db.SpellName.filter((row) => row.Name_lang === 'Well Fed').map((row) =>
  Number(row.ID),
);
wellFed.sort((a, b) => a - b);

writeFileSync(
  join(OUT, 'consumables.ts'),
  header(
    'What each consumable item puts on you, so a buff seen at a pull can be told from a class\n' +
      '// buff: ItemXItemEffect to ItemEffect.SpellID, kept to items the game classes as consumables\n' +
      "// (class 0) and named by the game's own subclass for them (Potion, Elixir, Flask, Food &\n" +
      '// Drink, Item Enhancement). A class buff resolves to no item and so is simply absent.',
    version,
  ) +
    "\nimport { defineConsumables } from '../game-config';\n" +
    '\n/**\n * Every "Well Fed" aura. Eating applies one of these rather than the food\'s own spell, and the\n' +
    ' * data does not join it back to the dish, so the audit asks whether a raider was fed, not what\n * on.\n */\n' +
    `export const WELL_FED: ReadonlySet<number> = new Set([${wellFed.join(', ')}]);\n` +
    '\nexport default defineConsumables({\n' +
    [...spells]
      .sort((a, b) => a[0] - b[0])
      .map(([id, { kind, item }]) => `  ${id}: { kind: '${kind}', item: ${JSON.stringify(item)} },`)
      .join('\n') +
    '\n});\n',
);
process.stderr.write(`  consumables.ts: ${spells.size} spells, ${wellFed.length} Well Fed auras\n`);

// Written by hand these would be thousands of lint errors: the repo's Prettier decides how long an
// array of ids wraps, so let it, and a run of this script leaves the checks clean.
const files = ['enchant-names.ts', 'consumables.ts', 'held-in-off-hand.ts'].map((name) =>
  join(OUT, name),
);
const prettier = spawnSync('npx', ['prettier', '--write', ...files], {
  cwd: join(HERE, '..'),
  encoding: 'utf8',
});
if (prettier.status !== 0) {
  process.stderr.write(`  could not run Prettier: ${prettier.stderr ?? ''}\n`);
  process.exitCode = 1;
} else {
  process.stderr.write('  formatted\n');
}
