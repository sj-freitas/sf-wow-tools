import { useLayoutEffect, type RefObject } from 'react';

const MARGIN = 8;
const GAP = 4;

/** The nearest box around `element` that scrolls what's in it, if any. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (
    let node = element.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'hidden') return node;
  }
  return null;
}

/**
 * Keeps a menu whole when its button sits in a box that scrolls, such as the raid setup's bench
 * beside the groups. The menu is a `.dropdown-menu` placed under its button, inside the button's
 * wrapper. In such a box it would be cut off, or scroll inside it. So there it is placed `fixed`
 * against its button: under it, or over it when there's no room below. It follows the button as
 * anything scrolls, and `onGone` is called once the button scrolls out of the box. Outside such a
 * box nothing changes. `open` is what is shown; a falsy one is closed.
 *
 * Use it after `useKeepInView` on the same menu: this places it last.
 */
export function useMenuOverScroller(
  ref: RefObject<HTMLElement | null>,
  open: unknown,
  onGone: () => void,
) {
  useLayoutEffect(() => {
    const menu = ref.current;
    const anchor = menu?.parentElement;
    if (!open || !menu || !anchor) return;
    const scroller = scrollerOf(anchor);
    if (!scroller) return;
    const place = () => {
      const box = scroller.getBoundingClientRect();
      const at = anchor.getBoundingClientRect();
      if (at.bottom <= box.top || at.top >= box.bottom) {
        onGone();
        return;
      }
      // Fixed first, then measured: its width is its own once it's no longer held by the wrapper.
      menu.style.position = 'fixed';
      menu.style.right = 'auto';
      const below = at.bottom + GAP;
      const top =
        below + menu.offsetHeight > window.innerHeight - MARGIN
          ? Math.max(MARGIN, at.top - GAP - menu.offsetHeight)
          : below;
      const widest = document.documentElement.clientWidth - MARGIN - menu.offsetWidth;
      menu.style.top = `${top}px`;
      menu.style.left = `${Math.max(MARGIN, Math.min(at.left, widest))}px`;
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [ref, open, onGone]);
}
