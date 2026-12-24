import { useEffect, useRef } from 'react';
import { XIcon } from './Icons';

/**
 * One picture, shown as large as the window allows, over the page. Esc, the ✕ or a tap anywhere
 * around it closes it. Opening it leaves the page where it was, which is the point: a fight's map
 * is read next to its assignment, not in another tab (Sérgio, 2026-12-21).
 *
 * On a phone it fills the screen, and the picture itself can still be pinched to zoom.
 */
export function Lightbox({
  src,
  alt = '',
  onClose,
}: {
  src: string;
  alt?: string;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    document.addEventListener('keydown', onKey);
    panel.current?.focus();
    // Behind it the page doesn't scroll.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  return (
    <div
      className="lightbox-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panel}
        className="lightbox"
        role="dialog"
        aria-modal="true"
        aria-label={alt || 'Picture'}
        tabIndex={-1}
      >
        <button type="button" className="lightbox-close" onClick={onClose} aria-label="Close">
          <XIcon />
        </button>
        <img className="lightbox-image" src={src} alt={alt} />
      </div>
    </div>
  );
}
