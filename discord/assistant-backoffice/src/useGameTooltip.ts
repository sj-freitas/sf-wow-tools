import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';

/** What has its tooltip shown: its key, the element it is placed against, and whether a tap pinned it. */
interface Shown {
  key: string;
  anchor: HTMLElement;
  pinned: boolean;
}

/**
 * Game-style tooltips for a list of things (items, stats, recipes): shown on hover or keyboard
 * focus, and on a tap on a phone, where it stays (pinned) until a press elsewhere, Escape or a
 * scroll. `anchor(key, kind)` gives the props for each thing's element: a `link` shows its tooltip
 * on a first tap and follows the link on a second one; a `button` opens and closes it.
 */
export function useGameTooltip(id: string) {
  const [shown, setShown] = useState<Shown | null>(null);
  // How the last press was made: a touch (or pen) shows the tooltip before anything else.
  const lastPointer = useRef('mouse');

  // A pinned tooltip closes on a press elsewhere, on Escape, or when the page scrolls (it is placed
  // against its element, which scrolling moves).
  const pinned = shown?.pinned ?? false;
  useEffect(() => {
    if (!pinned) return;
    const close = () => setShown(null);
    const onPointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target;
      // Its own tooltip and the things it is of keep it (another list's close it).
      const own = `#${CSS.escape(id)}, [data-tooltip-anchor="${CSS.escape(id)}"]`;
      if (target instanceof Element && target.closest(own)) return;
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
  }, [pinned, id]);

  const anchor = (key: string, kind: 'link' | 'button') => {
    const isShown = shown?.key === key;
    return {
      'data-tooltip-anchor': id,
      'aria-describedby': isShown ? id : undefined,
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        lastPointer.current = event.pointerType;
      },
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === 'mouse' && !shown?.pinned) {
          setShown({ key, anchor: event.currentTarget, pinned: false });
        }
      },
      onPointerLeave: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === 'mouse') {
          setShown((current) => (current?.pinned ? current : null));
        }
      },
      onFocus: (event: FocusEvent<HTMLElement>) => {
        const element = event.currentTarget;
        setShown((current) =>
          current?.pinned ? current : { key, anchor: element, pinned: false },
        );
      },
      onBlur: () => setShown((current) => (current?.pinned ? current : null)),
      onClick: (event: MouseEvent<HTMLElement>) => {
        const touch = lastPointer.current !== 'mouse';
        lastPointer.current = 'mouse';
        if (!touch) return;
        const isPinned = isShown && (shown?.pinned ?? false);
        if (kind === 'link') {
          // A first tap shows the tooltip; a second one on the same thing follows its link.
          if (isPinned) return;
          event.preventDefault();
          setShown({ key, anchor: event.currentTarget, pinned: true });
        } else {
          setShown(isPinned ? null : { key, anchor: event.currentTarget, pinned: true });
        }
      },
    };
  };

  return { shown, anchor };
}

/** The props `useGameTooltip`'s `anchor` gives an element. */
export type TooltipAnchor = ReturnType<ReturnType<typeof useGameTooltip>['anchor']>;
