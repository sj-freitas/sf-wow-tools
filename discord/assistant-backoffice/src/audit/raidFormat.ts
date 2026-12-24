/**
 * How a raid audit's figures read, shared by the list of nights and one night's report.
 *
 * A combat log carries no timezone — the times in it are the clock of whoever was logging — so
 * they are formatted in UTC, which is what the API stored, and shown without a zone so nobody
 * reads them as their own.
 */

/** A log's clock, written out. */
export const whenOf = (iso: string): string =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** A pull's own clock reading, without the date the table already gives. */
export const clockOf = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en-GB', {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
  });

/** A fight's length as minutes and seconds. */
export const minutes = (ms: number | null): string => {
  if (ms === null) return '—';
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** A file's size, rounded: the only figure the upload line needs. */
export const megabytes = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(0)} MB`;
