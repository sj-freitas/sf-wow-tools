import { useState } from 'react';

/**
 * Whether the image at `src` failed to load, and the `onError` that says so. It remembers the
 * address that failed rather than a flag: React reuses the same mark when what it shows changes
 * (the button of a marker or player picker), and the next image must still be tried instead of
 * staying as text because the one before it failed.
 */
export function useImageFailed(src: string): { failed: boolean; onError: () => void } {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return { failed: failedSrc === src, onError: () => setFailedSrc(src) };
}
