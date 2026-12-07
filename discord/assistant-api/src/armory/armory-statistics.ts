import type { TooltipLine } from './armory-equipment';

/**
 * A character's stats, as the armory's `/profile/wow/character/<slug>/statistics` answers (Forever's,
 * watched answering in December 2026), grouped and written the way the game's own character sheet
 * does: the groups, their order, which stat hides at 0 and Block only with a shield are from
 * Forever's client (`Blizzard_UIPanels_Game/Camelot/PaperDollFrameConstants.lua`,
 * `PAPERDOLL_STATCATEGORIES`), and the Avoidance group is the client's own maths against a higher
 * level attacker (`Camelot/PaperDollFrameStats.lua`: `GetEnemyChanceToMiss`,
 * `GetEnemyCritChance`, `GetEnemyCrushingBlowChance`). Retail's stats in the same answer
 * (mastery, versatility, its Avoidance rating, leech, speed) don't exist in Forever and are left out.
 */

/** One stat's line: its name, its value as the game writes it, and its tooltip. */
export interface StatDto {
  key: string;
  name: string;
  value: string;
  /** `up`: raised above its base (green in the game); `down`: lowered (red); `good`: a cap met. */
  tone?: 'up' | 'down' | 'good';
  /** The tooltip under the stat's name; an empty `text` is a gap. */
  lines: TooltipLine[];
}

export interface StatGroupDto {
  key: string;
  name: string;
  /** A short note beside the group's name ("vs a level 63 boss"). */
  note?: string;
  stats: StatDto[];
}

interface Rated {
  rating_bonus?: number;
  value?: number;
  rating_normalized?: number;
}
interface BaseEffective {
  base?: number;
  effective?: number;
}

/** The parts of Blizzard's answer the page uses. */
export interface StatisticsResponse {
  health?: number;
  power?: number;
  power_type?: { name?: string };
  strength?: BaseEffective;
  agility?: BaseEffective;
  stamina?: BaseEffective;
  intellect?: BaseEffective;
  spirit?: BaseEffective;
  attack_power?: number;
  ranged_attack_power?: number;
  main_hand_damage_min?: number;
  main_hand_damage_max?: number;
  main_hand_speed?: number;
  main_hand_dps?: number;
  off_hand_damage_min?: number;
  off_hand_damage_max?: number;
  off_hand_speed?: number;
  off_hand_dps?: number;
  ranged_damage_min?: number;
  ranged_damage_max?: number;
  melee_hit?: Rated;
  ranged_hit?: Rated;
  spell_hit?: Rated;
  melee_crit?: Rated;
  ranged_crit?: Rated;
  spell_crit?: Rated;
  melee_haste?: Rated;
  ranged_haste?: Rated;
  spell_haste?: Rated;
  expertise?: number;
  armor_penetration?: number;
  spell_power?: number;
  spell_healing?: number;
  spell_penetration?: number;
  defense?: BaseEffective;
  dodge?: Rated;
  parry?: Rated;
  block?: Rated;
  armor?: BaseEffective;
  fire_resistance?: BaseEffective;
  nature_resistance?: BaseEffective;
  frost_resistance?: BaseEffective;
  shadow_resistance?: BaseEffective;
  arcane_resistance?: BaseEffective;
}

/** The game's numbers: thousands with commas (`BreakUpLargeNumbers`), percentages to one decimal. */
const whole = (value: number): string => Math.round(value).toLocaleString('en-GB');
const percent = (value: number): string => `${value.toFixed(1)}%`;
const num = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

/** From the client: an attacker's weapon skill is 5 per level; 0.04% per point of difference. */
const SKILL_PER_LEVEL = 5;
const PER_SKILL_POINT = 0.04;
const BASE_ENEMY_MISS = 5;
const BASE_ENEMY_CRIT = 5;
const CRUSHING_MIN_SKILL_DIFF = 15;
/** A boss is three levels above: the level the client's tooltips mark with a skull. */
const BOSS_LEVELS_ABOVE = 3;
const clampPercent = (value: number) => Math.max(0, Math.min(100, value));

/** An attribute (or resistance): its effective value, green when gear or buffs raise it. */
function baseStat(key: string, name: string, stat: BaseEffective | undefined): StatDto | null {
  if (!stat || typeof stat.effective !== 'number') return null;
  const effective = num(stat.effective);
  const base = num(stat.base);
  const bonus = effective - base;
  return {
    key,
    name,
    value: whole(effective),
    ...(bonus > 0 ? { tone: 'up' as const } : bonus < 0 ? { tone: 'down' as const } : {}),
    lines:
      bonus === 0
        ? [{ text: `Base ${whole(base)}` }]
        : [
            { text: `Base ${whole(base)}` },
            {
              text: `${bonus > 0 ? '+' : '−'}${whole(Math.abs(bonus))} from gear and effects`,
              tone: bonus > 0 ? 'green' : 'red',
            },
          ],
  };
}

/** A percentage the game shows as the best of melee, ranged and spell, each in the tooltip. */
function bestOf(key: string, name: string, parts: [string, Rated | undefined][]): StatDto | null {
  const values = parts.map(([label, rated]) => [label, num(rated?.value), rated] as const);
  const best = Math.max(...values.map(([, value]) => value));
  if (best <= 0) return null;
  return {
    key,
    name,
    value: percent(best),
    lines: values.map(([label, value, rated]) => {
      const rating = num(rated?.rating_normalized);
      return {
        text: label,
        right: rating > 0 ? `${percent(value)} (${whole(rating)} rating)` : percent(value),
      };
    }),
  };
}

/** A number that hides at 0, like most of the game's Enhancements. */
function plain(
  key: string,
  name: string,
  value: number | undefined,
  text?: string,
): StatDto | null {
  const amount = num(value);
  if (amount <= 0) return null;
  return { key, name, value: whole(amount), lines: text ? [{ text }] : [] };
}

/** A weapon's damage range, with its speed and damage per second in the tooltip. */
function damage(
  key: string,
  name: string,
  min: number | undefined,
  max: number | undefined,
  speed?: number,
  dps?: number,
): StatDto | null {
  if (num(max) <= 0) return null;
  const lines: TooltipLine[] = [];
  if (num(speed) > 0) lines.push({ text: 'Attack speed', right: num(speed).toFixed(2) });
  if (num(dps) > 0) lines.push({ text: 'Damage per second', right: num(dps).toFixed(1) });
  return { key, name, value: `${whole(num(min))} – ${whole(num(max))}`, lines };
}

const present = <T>(values: (T | null)[]): T[] =>
  values.filter((value): value is T => value !== null);

/**
 * The stat groups of the game's character sheet, plus Avoidance and Resistances. `level` is the
 * character's (its defense cap and a boss's level), `hasShield` whether it wears one (Block).
 */
export function statGroups(
  body: StatisticsResponse,
  { level, hasShield }: { level: number; hasShield: boolean },
): StatGroupDto[] {
  const powerName = body.power_type?.name?.trim();
  const general = present([
    typeof body.health === 'number'
      ? { key: 'health', name: 'Health', value: whole(body.health), lines: [] }
      : null,
    powerName && num(body.power) > 0
      ? { key: 'power', name: powerName, value: whole(num(body.power)), lines: [] }
      : null,
  ]);

  const attributes = present([
    baseStat('strength', 'Strength', body.strength),
    baseStat('agility', 'Agility', body.agility),
    baseStat('stamina', 'Stamina', body.stamina),
    baseStat('intellect', 'Intellect', body.intellect),
    baseStat('spirit', 'Spirit', body.spirit),
  ]);

  const weapons = present([
    damage(
      'main-hand',
      'Main Hand',
      body.main_hand_damage_min,
      body.main_hand_damage_max,
      body.main_hand_speed,
      body.main_hand_dps,
    ),
    damage(
      'off-hand',
      'Off Hand',
      body.off_hand_damage_min,
      body.off_hand_damage_max,
      body.off_hand_speed,
      body.off_hand_dps,
    ),
    damage('ranged', 'Ranged', body.ranged_damage_min, body.ranged_damage_max),
    plain('attack-power', 'Attack Power', body.attack_power),
    plain('ranged-attack-power', 'Ranged Attack Power', body.ranged_attack_power),
  ]);

  const enhancements = present([
    bestOf('hit', 'Hit Chance', [
      ['Melee', body.melee_hit],
      ['Ranged', body.ranged_hit],
      ['Spell', body.spell_hit],
    ]),
    bestOf('crit', 'Critical Strike', [
      ['Melee', body.melee_crit],
      ['Ranged', body.ranged_crit],
      ['Spell', body.spell_crit],
    ]),
    bestOf('haste', 'Haste', [
      ['Melee', body.melee_haste],
      ['Ranged', body.ranged_haste],
      ['Spell', body.spell_haste],
    ]),
    plain('expertise', 'Expertise', body.expertise),
    plain('armor-penetration', 'Armor Penetration', body.armor_penetration),
    plain('spell-power', 'Spell Power', body.spell_power),
    plain('healing', 'Bonus Healing', body.spell_healing),
    plain('spell-penetration', 'Spell Penetration', body.spell_penetration),
  ]);

  // Defense: above the level's cap (5 per level) it adds 0.04% dodge, block and parry per point,
  // and takes as much off the chance to be hit and crit (the game's Defense tooltip).
  const defenseCap = level * SKILL_PER_LEVEL;
  const defenseSkill = num(body.defense?.effective);
  const aboveCap = Math.max(0, defenseSkill - defenseCap) * PER_SKILL_POINT;
  const dodge = num(body.dodge?.value);
  const parry = num(body.parry?.value);
  const block = hasShield ? num(body.block?.value) : 0;
  const defenseStat = baseStat('defense', 'Defense', body.defense);
  const defense = present([
    defenseStat && {
      ...defenseStat,
      lines: [
        ...defenseStat.lines,
        { text: '' },
        {
          text: `+${aboveCap.toFixed(2)}% chance to dodge, block and parry`,
          tone: 'gold' as const,
        },
        {
          text: `−${aboveCap.toFixed(2)}% chance to be hit and critically hit`,
          tone: 'gold' as const,
        },
      ],
    },
    dodge > 0 ? { key: 'dodge', name: 'Dodge', value: percent(dodge), lines: [] } : null,
    block > 0 ? { key: 'block', name: 'Block', value: percent(block), lines: [] } : null,
    parry > 0 ? { key: 'parry', name: 'Parry', value: percent(parry), lines: [] } : null,
    typeof body.armor?.effective === 'number'
      ? { key: 'armor', name: 'Armor', value: whole(body.armor.effective), lines: [] }
      : null,
  ]);

  // Against a boss (three levels up): its weapon skill against the character's defense.
  const bossLevel = level + BOSS_LEVELS_ABOVE;
  const skillDiff = bossLevel * SKILL_PER_LEVEL - defenseSkill;
  const miss = clampPercent(BASE_ENEMY_MISS - skillDiff * PER_SKILL_POINT);
  const critTaken = clampPercent(BASE_ENEMY_CRIT + skillDiff * PER_SKILL_POINT);
  // Crushing blows only count defense up to the level's cap.
  const crushDiff = bossLevel * SKILL_PER_LEVEL - Math.min(defenseSkill, defenseCap);
  const crushing = crushDiff < CRUSHING_MIN_SKILL_DIFF ? 0 : clampPercent(crushDiff * 2 - 15);
  const avoidance = miss + dodge + parry;
  const withBlock = avoidance + block;
  const avoidanceGroup: StatDto[] =
    defenseSkill > 0
      ? [
          {
            key: 'miss',
            name: 'Chance to be missed',
            value: percent(miss),
            lines: [
              {
                text: `5% − 0.04% per point of the boss's ${bossLevel * 5} weapon skill`,
                tone: 'gold',
              },
              { text: `over your ${whole(defenseSkill)} defense`, tone: 'gold' },
            ],
          },
          {
            key: 'avoidance',
            name: 'Avoidance',
            value: percent(avoidance),
            lines: [
              { text: 'Missed', right: percent(miss) },
              { text: 'Dodge', right: percent(dodge) },
              { text: 'Parry', right: percent(parry) },
            ],
          },
          ...(block > 0
            ? [
                {
                  key: 'avoidance-block',
                  name: 'With block',
                  value: percent(withBlock),
                  lines: [
                    { text: 'Avoidance', right: percent(avoidance) },
                    { text: 'Block', right: percent(block) },
                  ],
                },
              ]
            : []),
          {
            key: 'crit-taken',
            name: 'Chance to be crit',
            value: percent(critTaken),
            ...(critTaken === 0 ? { tone: 'good' as const } : {}),
            lines:
              critTaken === 0
                ? [{ text: 'Uncrittable by a boss.', tone: 'green' }]
                : [
                    {
                      text: `${whole(Math.ceil(critTaken / PER_SKILL_POINT - 1e-9))} more defense to be uncrittable.`,
                      tone: 'gold',
                    },
                  ],
          },
          {
            key: 'crushing',
            name: 'Crushing blows',
            value: percent(crushing),
            lines: [
              {
                text: `2% per point of the boss's ${bossLevel * 5} weapon skill over ${defenseCap}, less 15%`,
                tone: 'gold',
              },
              { text: 'Defense above the cap doesn’t lower it.', tone: 'gold' },
            ],
          },
        ]
      : [];

  const resistances = present([
    baseStat('fire', 'Fire', body.fire_resistance),
    baseStat('nature', 'Nature', body.nature_resistance),
    baseStat('frost', 'Frost', body.frost_resistance),
    baseStat('shadow', 'Shadow', body.shadow_resistance),
    baseStat('arcane', 'Arcane', body.arcane_resistance),
  ]);

  return [
    { key: 'general', name: 'General', stats: general },
    { key: 'attributes', name: 'Attributes', stats: attributes },
    { key: 'weapons', name: 'Weapons', stats: weapons },
    { key: 'enhancements', name: 'Enhancements', stats: enhancements },
    { key: 'defense', name: 'Defense', stats: defense },
    {
      key: 'avoidance',
      name: 'Avoidance',
      note: `vs a level ${bossLevel} boss`,
      stats: avoidanceGroup,
    },
    { key: 'resistances', name: 'Resistances', stats: resistances },
  ].filter((group) => group.stats.length > 0);
}
