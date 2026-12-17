import { EyeOffIcon } from './Icons';
import { ATTRIBUTE_COLORS, type AttributeColor } from './types';

/** A guild attribute: its name on its colour, after a struck-through eye when it is hidden. */
export function AttributeChip({
  name,
  color,
  hidden = false,
}: {
  name: string;
  color: AttributeColor;
  /** A hidden attribute ("PuG"): the roster leaves its characters out until it is picked. */
  hidden?: boolean;
}) {
  return (
    <span className="attribute-chip" style={{ background: ATTRIBUTE_COLORS[color] }}>
      {hidden && (
        <>
          <EyeOffIcon />{' '}
        </>
      )}
      {name}
    </span>
  );
}
