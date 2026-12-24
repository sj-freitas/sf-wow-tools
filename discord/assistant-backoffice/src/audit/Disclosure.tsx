import { type ReactNode, useId, useState } from 'react';
import { ChevronIcon } from '../Icons';

/**
 * A section that folds away, as the guild-problems banner does.
 *
 * The backoffice's third rule is that nothing which appears moves the layout. A fold is the one
 * thing it does not cover: the whole point of it is that opening it makes room, and the person
 * reading asked for that by pressing it. Everything that appears *without* being asked for —
 * tooltips, search results, errors, spinners — still goes over the page or in reserved space.
 */
export function Disclosure({
  title,
  detail,
  children,
  startOpen = false,
  tone,
}: {
  title: ReactNode;
  /** The line beside the title: a count, a score, whatever says if it is worth opening. */
  detail?: ReactNode;
  children: ReactNode;
  startOpen?: boolean;
  /** `warn` draws the title in the warning colour, for a fold that holds something to fix. */
  tone?: 'warn';
}) {
  const [open, setOpen] = useState(startOpen);
  const id = useId();
  return (
    <section className="audit-fold">
      <button
        type="button"
        className="audit-fold-head"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((was) => !was)}
      >
        <span className="select-chevron audit-fold-chevron" aria-hidden="true">
          <ChevronIcon />
        </span>
        <span className={tone === 'warn' ? 'audit-fold-title audit-fold-warn' : 'audit-fold-title'}>
          {title}
        </span>
        {detail ? <span className="audit-dim audit-fold-detail">{detail}</span> : null}
      </button>
      <div className="audit-fold-body" id={id} hidden={!open}>
        {open ? children : null}
      </div>
    </section>
  );
}
