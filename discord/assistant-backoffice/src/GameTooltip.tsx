import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { TooltipLine } from './types';
import './gameTooltip.css';

const GAP = 8;

/**
 * A tooltip over the page (in `<body>`, so nothing clips it and nothing moves), in the game's
 * look: beside its element when there is room, else under or over it, always inside the window.
 * `contentKey` names what it shows, so it is placed again when that changes.
 */
export function GameTooltip({
  id,
  anchor,
  pinned,
  contentKey,
  children,
}: {
  id: string;
  anchor: HTMLElement;
  pinned: boolean;
  contentKey: string;
  children: ReactNode;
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
    const place = () => {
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
      setPosition((current) =>
        current.left === left && current.top === top && current.visibility === undefined
          ? current
          : { left, top },
      );
    };
    place();
    // Placed again when what it shows grows (a recipe's lines arriving after "Loading…").
    const observer = new ResizeObserver(place);
    observer.observe(tooltip);
    return () => observer.disconnect();
  }, [anchor, contentKey, pinned]);

  return createPortal(
    <div
      ref={ref}
      id={id}
      role="tooltip"
      className={pinned ? 'game-tooltip game-tooltip-pinned' : 'game-tooltip'}
      style={position}
    >
      {children}
    </div>,
    document.body,
  );
}

/** A tooltip's lines, as the armory writes them: an empty `text` is a gap, `right` is right-aligned. */
export function TooltipLines({ lines }: { lines: TooltipLine[] }) {
  return lines.map((line, index) =>
    line.text === '' ? (
      <div key={index} className="game-tooltip-gap" />
    ) : (
      <div key={index} className={`game-tooltip-line tone-${line.tone ?? 'white'}`}>
        <span>{line.text}</span>
        {line.right && <span className="game-tooltip-right">{line.right}</span>}
      </div>
    ),
  );
}
