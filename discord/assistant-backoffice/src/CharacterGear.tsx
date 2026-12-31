import { useEffect, useRef, useState } from 'react';
import { GameTooltip, TooltipLines } from './GameTooltip';
import { useGameTooltip, type TooltipAnchor } from './useGameTooltip';
import { ChevronIcon, ExternalIcon } from './Icons';
import { InlineSpinner } from './Loading';
import { timeAgo } from './time';
import {
  ROLE_LABELS,
  type CharacterEquipment,
  type CharacterSpecGear,
  type CharacterStat,
  type CharacterStatGroup,
} from './types';
import './gear.css';

/** The armory's paper doll: its left column, the character, its right column, then weapons. */
const LEFT = ['HEAD', 'NECK', 'SHOULDER', 'BACK', 'CHEST', 'SHIRT', 'TABARD', 'WRIST'];
const RIGHT = ['HANDS', 'WAIST', 'LEGS', 'FEET', 'FINGER_1', 'FINGER_2', 'TRINKET_1', 'TRINKET_2'];
const WEAPONS = ['MAIN_HAND', 'OFF_HAND', 'RANGED', 'AMMO'];

/** An empty slot's name (a worn item's comes from the armory). */
const SLOT_NAMES: Record<string, string> = {
  HEAD: 'Head',
  NECK: 'Neck',
  SHOULDER: 'Shoulder',
  BACK: 'Back',
  CHEST: 'Chest',
  SHIRT: 'Shirt',
  TABARD: 'Tabard',
  WRIST: 'Wrist',
  HANDS: 'Hands',
  WAIST: 'Waist',
  LEGS: 'Legs',
  FEET: 'Feet',
  FINGER_1: 'Ring',
  FINGER_2: 'Ring',
  TRINKET_1: 'Trinket',
  TRINKET_2: 'Trinket',
  MAIN_HAND: 'Main Hand',
  OFF_HAND: 'Off Hand',
  RANGED: 'Ranged',
  AMMO: 'Ammo',
};

/**
 * What a character is wearing, from Blizzard's armory (`useCharacterEquipment`, which the page
 * asks): each slot with its item's icon and name in its quality's colour (its enchantment under
 * it), linking to Wowhead, the character itself between the two columns, then its stats as the
 * game's character sheet groups them, folded until opened, each group folding too. Items and stats
 * have the game's tooltips: on hover or keyboard focus, or a first tap on a phone (a second tap on
 * an item follows its link, which the tooltip also has). Every slot is always there, empty or
 * loading, and so is the Stats heading and the row of specs, so nothing moves when the answer
 * arrives. `openStats` (the address's `?stats=open`, the roster's "Character") opens the stats
 * from the start and scrolls to them once the armory has answered, as a profession in the address
 * is.
 *
 * A character has a tab per spec it has been snapshotted in (the API keeps its gear each time it
 * reads the armory), newest first: the first is what it wears now, the others the gear it was last
 * seen in in that spec. One spec still shows its tab, so the panel says which spec the gear is for.
 */
export function CharacterGear({
  characterId,
  name,
  equipment,
  error,
  openStats = false,
}: {
  characterId: string;
  name: string;
  /** Open the stats, and scroll to them when the answer arrives (`?stats=open`). */
  openStats?: boolean;
  /** The armory's answer: null while it loads, or when it failed (`error`). */
  equipment: CharacterEquipment | null;
  error: string | null;
}) {
  const tooltipId = `game-tooltip-${characterId}`;
  const tooltip = useGameTooltip(tooltipId);

  const specs = equipment?.status === 'ok' ? equipment.specs : [];
  // Which spec's gear is shown; back to the newest when the page moves to another character.
  const [shownSpec, setShownSpec] = useState(0);
  useEffect(() => setShownSpec(0), [characterId]);
  const spec = specs[Math.min(shownSpec, Math.max(specs.length - 1, 0))] ?? null;

  const items = new Map((spec?.items ?? []).map((item) => [item.slot, item]));
  const stats = spec?.stats ?? null;
  const render = equipment?.status === 'ok' ? equipment.media.render : null;
  const loading = !equipment && !error;

  // Scrolled to once, when the page was opened at the stats (opening them by hand doesn't scroll).
  const statsRef = useRef<HTMLDetailsElement>(null);
  const scrollToStats = useRef(openStats);
  useEffect(() => {
    if (loading || !scrollToStats.current) return;
    scrollToStats.current = false;
    statsRef.current?.scrollIntoView({ block: 'start' });
  }, [loading]);

  // One line, always there: what the armory said when it isn't the gear itself.
  const status = loading ? (
    <InlineSpinner label="Loading from the armory…" />
  ) : error ? (
    <span className="status-error">Couldn’t reach the armory</span>
  ) : equipment?.status === 'not-found' ? (
    'Not in the armory yet'
  ) : equipment?.status === 'no-armory' ? (
    'No armory for this game version'
  ) : null;

  const slot = (name: string) => {
    const item = items.get(name);
    if (!item) {
      return (
        <li key={name}>
          <div className={loading ? 'gear-item gear-item-loading' : 'gear-item gear-item-empty'}>
            <span className="gear-icon" aria-hidden="true" />
            <span className="gear-text">
              <span className="gear-name">{loading ? '' : SLOT_NAMES[name]}</span>
              <span className="gear-sub">{loading ? '' : 'Empty'}</span>
            </span>
          </div>
        </li>
      );
    }
    return (
      <li key={name}>
        <a
          className={`gear-item gear-q-${item.quality}`}
          href={item.link}
          target="_blank"
          rel="noreferrer"
          {...tooltip.anchor(`item:${item.slot}`, 'link')}
        >
          <span className="gear-icon">
            {item.icon && (
              <img
                src={item.icon}
                alt=""
                loading="lazy"
                onError={(event) => {
                  event.currentTarget.hidden = true;
                }}
              />
            )}
          </span>
          <span className="gear-text">
            <span className="gear-name">{item.name}</span>
            {item.enchant ? (
              <span className="gear-sub gear-sub-enchant">{item.enchant}</span>
            ) : (
              <span className="gear-sub">{item.slotName}</span>
            )}
          </span>
        </a>
      </li>
    );
  };

  // What the shown tooltip is of: an item (`item:<slot>`) or a stat (`stat:<group>:<stat>`).
  const shown = tooltip.shown;
  const shownItem = shown?.key.startsWith('item:') ? items.get(shown.key.slice(5)) : undefined;
  const shownStat = shown?.key.startsWith('stat:')
    ? stats
        ?.flatMap((group) =>
          group.stats.map((stat) => [`stat:${group.key}:${stat.key}`, stat] as const),
        )
        .find(([key]) => key === shown.key)?.[1]
    : undefined;

  return (
    <section className="character-gear" aria-label="Gear">
      <div className="gear-head">
        <h3>Gear</h3>
        <span className="gear-status muted">{status}</span>
      </div>
      {/* One tab per spec, always here so the gear doesn't move when the answer arrives. The row
          wraps rather than scrolling sideways; a character has a handful of specs at most. */}
      <div className="gear-specs">
        <div className="gear-spec-tabs" role="tablist" aria-label="Specs">
          {specs.map((one, index) => (
            <button
              key={`${one.spec ?? 'unknown'}:${one.takenAt}`}
              id={`${tabId(characterId, index)}`}
              type="button"
              role="tab"
              aria-selected={one === spec}
              aria-controls={`gear-${characterId}`}
              onClick={() => setShownSpec(index)}
            >
              {one.spec ?? 'Unknown spec'}
            </button>
          ))}
        </div>
        <span className="gear-spec-when muted">{specWhen(spec)}</span>
      </div>
      <div
        className="gear"
        id={`gear-${characterId}`}
        role={spec ? 'tabpanel' : undefined}
        aria-labelledby={spec ? tabId(characterId, specs.indexOf(spec)) : undefined}
        aria-busy={loading}
      >
        <ul className="gear-column">{LEFT.map(slot)}</ul>
        <CharacterRender key={render ?? ''} name={name} src={render} />
        <ul className="gear-column">{RIGHT.map(slot)}</ul>
        <ul className="gear-weapons">{WEAPONS.map(slot)}</ul>
      </div>

      {/* Only the address opens it here: React leaves it alone after, so a click still folds it. */}
      <details ref={statsRef} className="character-stats" open={openStats || undefined}>
        <summary>
          <span className="stats-chevron" aria-hidden="true">
            <ChevronIcon />
          </span>
          <h3>Stats</h3>
        </summary>
        {stats && stats.length > 0 ? (
          <div className="stat-groups">
            {stats.map((group) => (
              <StatGroup
                key={group.key}
                group={group}
                anchor={(stat) => tooltip.anchor(`stat:${group.key}:${stat.key}`, 'button')}
              />
            ))}
          </div>
        ) : (
          !loading && <p className="muted stats-none">The armory gave no stats.</p>
        )}
      </details>

      {shown && (shownItem || shownStat) && (
        <GameTooltip
          id={tooltipId}
          anchor={shown.anchor}
          pinned={shown.pinned}
          contentKey={shown.key}
        >
          {shownItem ? (
            <>
              <div className={`game-tooltip-name tq-${shownItem.quality}`}>{shownItem.name}</div>
              <TooltipLines lines={shownItem.lines} />
              {/* On a phone the tooltip is what a tap opened: the link is here too. */}
              {shown.pinned && (
                <a
                  className="game-tooltip-link"
                  href={shownItem.link}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalIcon /> Wowhead
                </a>
              )}
            </>
          ) : (
            shownStat && (
              <>
                <div className="game-tooltip-line game-tooltip-name">
                  <span>{shownStat.name}</span>
                  <span className="game-tooltip-right">{shownStat.value}</span>
                </div>
                <TooltipLines lines={shownStat.lines} />
              </>
            )
          )}
        </GameTooltip>
      )}
    </section>
  );
}

/** A tab's id, so the gear below it can name which spec it is showing. */
const tabId = (characterId: string, index: number) => `gear-spec-${characterId}-${index}`;

/**
 * The one line under the tabs: the spec's role and when this gear was last seen worn. Always one
 * line, whichever tab is picked and while the armory is still answering, so nothing moves.
 */
function specWhen(spec: CharacterSpecGear | null): string {
  if (!spec) return '';
  const role = spec.role ? ROLE_LABELS[spec.role] : null;
  return [
    role && spec.guessed ? `${role} (assumed)` : role,
    `last seen ${timeAgo(spec.lastSeenAt)}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The character's whole body (Blizzard's render, in the original models) in a box that is always
 * there, empty while it loads or when there is none, so nothing moves when it arrives.
 */
export function CharacterRender({ name, src }: { name: string; src: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="gear-render">
      {src && !failed && <img src={src} alt={name} onError={() => setFailed(true)} />}
    </div>
  );
}

/**
 * One of the character sheet's groups, folding: a stat per row, its name and its value (green when
 * gear raises it, as the game writes it). A stat with more to say has a tooltip.
 */
function StatGroup({
  group,
  anchor,
}: {
  group: CharacterStatGroup;
  anchor: (stat: CharacterStat) => TooltipAnchor;
}) {
  return (
    <details className="stat-group" open>
      <summary>
        <span className="stats-chevron" aria-hidden="true">
          <ChevronIcon />
        </span>
        <span className="stat-group-name">{group.name}</span>
        {group.note && <span className="stat-group-note">{group.note}</span>}
      </summary>
      <ul className="stat-list">
        {group.stats.map((stat) => {
          const content = (
            <>
              <span className="stat-name">{stat.name}</span>
              <span className={stat.tone ? `stat-value stat-${stat.tone}` : 'stat-value'}>
                {stat.value}
              </span>
            </>
          );
          return (
            <li key={stat.key}>
              {stat.lines.length > 0 ? (
                <button type="button" className="stat-row stat-row-more" {...anchor(stat)}>
                  {content}
                </button>
              ) : (
                <div className="stat-row">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
