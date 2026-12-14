import { useEffect, useRef, useState } from 'react';
import { ClassMark } from '../ClassMark';
import type { Role } from '../types';
import { ROLE_NAME, entryName } from './labels';
import type { Entry } from './signupApi';

/**
 * Asks before Autosort switches anyone's role: the tank or healer seats nobody signed up as one
 * is left for, and who could take them (their character plays it). Everyone is ticked; unticking
 * someone goes with fewer, which is a fine answer ("we go with one tank"). Continue goes on with
 * the ticked ones, Cancel stops Autosort altogether.
 */
export function RoleSwitchDialog({
  gameVersion,
  switches,
  onDone,
}: {
  gameVersion: string;
  switches: readonly { entry: Entry; to: Role }[];
  /** The ids of the switches kept, or null for Cancel. */
  onDone: (accepted: string[] | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [ticked, setTicked] = useState(() => switches.map((s) => s.entry.id));
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const roles = [...new Set(switches.map((s) => s.to))];
  const short = roles.map((role) => `${ROLE_NAME[role].toLowerCase()}s`).join(' and ');

  return (
    <dialog
      ref={dialog}
      className="confirm-dialog"
      aria-labelledby="role-switch-title"
      onCancel={(event) => {
        event.preventDefault();
        onDone(null);
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onDone(null);
      }}
    >
      <h3 id="role-switch-title">Short of {short}</h3>
      <p>
        Nobody signed up as one is left for these places. Switch these players to a role their
        character also plays? Untick anyone to go without; their place goes to a DPS.
      </p>
      <div className="role-switch-list">
        {switches.map(({ entry, to }) => (
          <label key={entry.id} className="field-toggle role-switch-row">
            <input
              type="checkbox"
              checked={ticked.includes(entry.id)}
              onChange={(e) =>
                setTicked((current) =>
                  e.target.checked
                    ? [...current, entry.id]
                    : current.filter((id) => id !== entry.id),
                )
              }
            />
            <ClassMark gameVersion={gameVersion} className={entry.characterClass} />
            <span className="role-switch-name">
              {entryName(entry)}: {entry.role ? ROLE_NAME[entry.role] : 'no role'} to{' '}
              {ROLE_NAME[to]}
            </span>
          </label>
        ))}
      </div>
      <div className="form-actions">
        <button type="button" className="btn" onClick={() => onDone(null)}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" onClick={() => onDone(ticked)} autoFocus>
          {ticked.length === 0 ? 'Continue without' : 'Switch and continue'}
        </button>
      </div>
    </dialog>
  );
}
