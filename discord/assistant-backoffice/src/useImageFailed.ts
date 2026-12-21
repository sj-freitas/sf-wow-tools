import { useState } from 'react';

/** A second go at the same picture, as a different address, so a cached failure isn't the end. */
const retryOf = (src: string): string => `${src}${src.includes('?') ? '&' : '?'}retry=1`;

/**
 * Which address to load a game icon from, whether it has given up, and the `onError` that moves
 * it on. It remembers the address rather than a flag: React reuses the same mark when what it
 * shows changes (the button of a marker or player picker), and the next image must still be
 * tried instead of staying as text because the one before it failed.
 *
 * A failure is tried **once more at `?retry=1`** before the icon turns to text. The API serves
 * an icon with a day's caching and a missing one with `no-store`, but a browser that asked for an
 * icon in the hours before it was added holds that 404 for the whole day — which is how Circle
 * stayed "[Circle]" on the website after its file was there (Sérgio, 2026-12-21). The retry is a
 * different address, so the browser fetches it instead of answering from what it kept.
 */
export function useImageFailed(src: string): { src: string; failed: boolean; onError: () => void } {
  const [at, setAt] = useState<{ src: string; tries: number }>({ src, tries: 1 });
  // A different image starts again: this mark is being reused for another one.
  const tries = at.src === src ? at.tries : 1;
  return {
    src: tries > 1 ? retryOf(src) : src,
    failed: tries > 2,
    onError: () => setAt({ src, tries: tries + 1 }),
  };
}
