import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { fetchCharacterEquipment } from './api';
import { ExternalIcon } from './Icons';
import { InlineSpinner } from './Loading';
import type { CharacterEquipment, EquippedItem } from './types';
import './gear.css';

/** The armory's paper doll, without the character: its left column, its right one, then weapons. */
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

/** The item whose tooltip is shown, next to its row; pinned when a tap (or a click) opened it. */
interface Shown {
  item: EquippedItem;
  anchor: HTMLElement;
  pinned: boolean;
}

/**
 * What a character is wearing, from Blizzard's armory: each slot with its item's icon and name in
 * its quality's colour (its enchantment under it), linking to Wowhead. Its stats are in a tooltip,
 * as the armory draws it: on hover or keyboard focus, or a first tap on a phone (a second tap
 * follows the link, which the tooltip also has). Every slot is always there, empty or loading, so
 * nothing below moves when the answer arrives.
 */
export function CharacterGear({ characterId }: { characterId: string }) {
  const [equipment, setEquipment] = useState<CharacterEquipment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  // How the last press on a row was made: a touch (or pen) shows the tooltip before the link.
  const lastPointer = useRef('mouse');

  useEffect(() => {
    setEquipment(null);
    setError(null);
    fetchCharacterEquipment(characterId)
      .then(setEquipment)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [characterId]);

  // A pinned tooltip closes on a press elsewhere, on Escape, or when the page scrolls (it is
  // placed against its row, which scrolling moves).
  const pinned = shown?.pinned ?? false;
  useEffect(() => {
    if (!pinned) return;
    const close = () => setShown(null);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (target instanceof Element && target.closest('.item-tooltip, .gear-item')) return;
      close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, { capture: true, passive: true });
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, { capture: true });
      window.removeEventListener('resize', close);
    };
  }, [pinned]);

  const items = new Map(
    (equipment?.status === 'ok' ? equipment.items : []).map((item) => [item.slot, item]),
  );
  const loading = !equipment && !error;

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
    const isShown = shown?.item === item;
    return (
      <li key={name}>
        <a
          className={`gear-item gear-q-${item.quality}`}
          href={item.link}
          target="_blank"
          rel="noreferrer"
          aria-describedby={isShown ? `item-tooltip-${characterId}` : undefined}
          onPointerDown={(event) => {
            lastPointer.current = event.pointerType;
          }}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse' && !shown?.pinned) {
              setShown({ item, anchor: event.currentTarget, pinned: false });
            }
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') {
              setShown((current) => (current?.pinned ? current : null));
            }
          }}
          onFocus={(event) => {
            const anchor = event.currentTarget;
            setShown((current) => (current?.pinned ? current : { item, anchor, pinned: false }));
          }}
          onBlur={() => setShown((current) => (current?.pinned ? current : null))}
          onClick={(event) => {
            // A tap shows the tooltip first; a second tap on the same item opens Wowhead.
            if (lastPointer.current !== 'mouse' && !(isShown && shown?.pinned)) {
              event.preventDefault();
              setShown({ item, anchor: event.currentTarget, pinned: true });
            }
            lastPointer.current = 'mouse';
          }}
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

  return (
    <section className="character-gear" aria-label="Gear">
      <div className="gear-head">
        <h3>Gear</h3>
        <span className="gear-status muted">{status}</span>
      </div>
      <div className="gear" aria-busy={loading}>
        <ul className="gear-column">{LEFT.map(slot)}</ul>
        <ul className="gear-column">{RIGHT.map(slot)}</ul>
        <ul className="gear-weapons">{WEAPONS.map(slot)}</ul>
      </div>
      {shown && (
        <ItemTooltip
          id={`item-tooltip-${characterId}`}
          item={shown.item}
          anchor={shown.anchor}
          pinned={shown.pinned}
        />
      )}
    </section>
  );
}

const GAP = 8;

/**
 * An item's tooltip, over the page (in `<body>`, so nothing clips it and nothing moves): beside its
 * row when there is room, else under or over it, always inside the window.
 */
function ItemTooltip({
  id,
  item,
  anchor,
  pinned,
}: {
  id: string;
  item: EquippedItem;
  anchor: HTMLElement;
  pinned: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<CSSProperties>({
    left: 0,
    top: 0,
    visibility: 'hidden',
  });

  useLayoutEffect(() => {
    const tooltip = ref.current;
    if (!tooltip) return;
    const row = anchor.getBoundingClientRect();
    const { width, height } = tooltip.getBoundingClientRect();
    const viewWidth = document.documentElement.clientWidth;
    const viewHeight = window.innerHeight;
    const clamp = (value: number, max: number) => Math.max(GAP, Math.min(value, max));
    let left: number;
    let top: number;
    if (row.right + GAP + width <= viewWidth - GAP) {
      left = row.right + GAP;
      top = clamp(row.top, viewHeight - height - GAP);
    } else if (row.left - GAP - width >= GAP) {
      left = row.left - GAP - width;
      top = clamp(row.top, viewHeight - height - GAP);
    } else {
      left = clamp(row.left, viewWidth - width - GAP);
      top =
        row.bottom + GAP + height <= viewHeight - GAP
          ? row.bottom + GAP
          : clamp(row.top - GAP - height, viewHeight - height - GAP);
    }
    setPosition({ left, top });
  }, [anchor, item, pinned]);

  return createPortal(
    <div
      ref={ref}
      id={id}
      role="tooltip"
      className={pinned ? 'item-tooltip item-tooltip-pinned' : 'item-tooltip'}
      style={position}
    >
      <div className={`item-tooltip-name tq-${item.quality}`}>{item.name}</div>
      {item.lines.map((line, index) =>
        line.text === '' ? (
          <div key={index} className="item-tooltip-gap" />
        ) : (
          <div key={index} className={`item-tooltip-line tone-${line.tone ?? 'white'}`}>
            <span>{line.text}</span>
            {line.right && <span className="item-tooltip-right">{line.right}</span>}
          </div>
        ),
      )}
      {/* On a phone the tooltip is what a tap opened: the link is here too. */}
      {pinned && (
        <a className="item-tooltip-link" href={item.link} target="_blank" rel="noreferrer">
          <ExternalIcon /> Wowhead
        </a>
      )}
    </div>,
    document.body,
  );
}
