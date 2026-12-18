import { useState, type FormEvent } from 'react';
import { createAttribute, deleteAttribute, setCharacterAttributes, updateAttribute } from './api';
import { AttributeChip } from './AttributeChip';
import { Drawer } from './Drawer';
import { InlineSpinner } from './Loading';
import { FormStatus } from './OneLine';
import { showToast } from './toast';
import { ATTRIBUTE_COLORS, type AttributeColor, type Guild, type GuildAttribute } from './types';
import { useConfirm } from './useConfirm';

const COLORS = Object.keys(ATTRIBUTE_COLORS) as AttributeColor[];
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The twelve colours as round buttons; one is picked. */
function ColorPicker({
  value,
  onChange,
}: {
  value: AttributeColor;
  onChange: (color: AttributeColor) => void;
}) {
  return (
    <div className="color-picker" role="radiogroup" aria-label="Colour">
      {COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={color}
          title={color}
          className={value === color ? 'color-swatch color-swatch-active' : 'color-swatch'}
          style={{ background: ATTRIBUTE_COLORS[color] }}
          onClick={() => onChange(color)}
        />
      ))}
    </div>
  );
}

/** One of an attribute's switches: hidden on the roster, or given to characters as they join. */
function FlagToggle({
  value,
  onChange,
  text,
}: {
  value: boolean;
  onChange: (on: boolean) => void;
  text: string;
}) {
  return (
    <label className="field-toggle">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span>{text}</span>
    </label>
  );
}

const HIDDEN_TEXT = 'Hidden: the roster shows its characters only when it is picked in the filter';
const ON_JOIN_TEXT = 'Given to every character added from Discord (someone signing up without one)';

/** An attribute's two switches, which its row in the list shows and changes at once. */
type Flag = 'hidden' | 'givenOnJoin';
const ROW_FLAGS: { flag: Flag; text: string }[] = [
  { flag: 'hidden', text: 'Hidden on the roster until filtered' },
  { flag: 'givenOnJoin', text: 'Given to characters added from Discord' },
];

/**
 * Officers: the guild's attributes — add one (name, colour, hidden or not, given on join or not),
 * switch one's flags right on its row, rename or recolour one, delete one (it comes off every
 * character).
 */
export function ManageAttributesDrawer({
  guild,
  attributes,
  onClose,
  onChanged,
}: {
  guild: Guild;
  attributes: GuildAttribute[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState<AttributeColor>('blue');
  const [hidden, setHidden] = useState(false);
  const [onJoin, setOnJoin] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState<AttributeColor>('blue');
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirm();
  // A row's switch shows its new state while it saves, until the reloaded list (a new `attributes`)
  // has it; a failure puts it back.
  const [pending, setPending] = useState<{
    from: GuildAttribute[];
    flags: Record<string, Partial<Record<Flag, boolean>>>;
  }>(() => ({ from: attributes, flags: {} }));
  const pendingFlags = pending.from === attributes ? pending.flags : {};
  const flagOf = (attribute: GuildAttribute, flag: Flag) =>
    pendingFlags[attribute.id]?.[flag] ?? attribute[flag];
  const setFlag = (attribute: GuildAttribute, flag: Flag, on: boolean) => {
    const withFlag = (value: boolean | undefined) => {
      setPending((current) => {
        const flags = current.from === attributes ? current.flags : {};
        return {
          from: attributes,
          flags: { ...flags, [attribute.id]: { ...flags[attribute.id], [flag]: value } },
        };
      });
    };
    withFlag(on);
    updateAttribute(guild.id, attribute.id, { [flag]: on })
      .then(onChanged)
      .catch((err: unknown) => {
        withFlag(undefined);
        showToast(errorText(err), 8000);
      });
  };

  const run = (action: () => Promise<void>, after?: () => void) => {
    setBusy(true);
    // A failure is a note over the page: a line between the form and the list would push it down.
    action()
      .then(() => {
        after?.();
        onChanged();
      })
      .catch((err: unknown) => showToast(errorText(err), 8000))
      .finally(() => setBusy(false));
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    run(
      () => createAttribute(guild.id, { name, color, hidden, givenOnJoin: onJoin }),
      () => {
        setName('');
        setHidden(false);
        setOnJoin(false);
      },
    );
  };

  return (
    <Drawer title="Attributes" onClose={onClose}>
      {dialog}
      <div className="attribute-manager">
        <p className="muted">
          Labels you give characters on the roster, like “Switcher”. Everyone in the guild sees
          them; posts can use them (<code>roster[i].attributes</code>). A label can also be given by
          itself to every character someone adds from Discord, which is how a guild marks its PuGs.
        </p>
        <form className="attribute-form" onSubmit={add}>
          <label className="field">
            New attribute
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={32}
              placeholder="e.g. Switcher"
              required
            />
          </label>
          <ColorPicker value={color} onChange={setColor} />
          <FlagToggle value={hidden} onChange={setHidden} text={HIDDEN_TEXT} />
          <FlagToggle value={onJoin} onChange={setOnJoin} text={ON_JOIN_TEXT} />
          <div className="attribute-form-row">
            {name.trim() && <AttributeChip name={name.trim()} color={color} hidden={hidden} />}
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              Add
            </button>
          </div>
        </form>

        {attributes.length === 0 ? (
          <p className="muted">No attributes yet.</p>
        ) : (
          <ul className="attribute-list">
            {attributes.map((attribute) =>
              editing === attribute.id ? (
                <li key={attribute.id} className="attribute-form">
                  <input
                    className="attribute-input"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    maxLength={32}
                    aria-label="Name"
                  />
                  <ColorPicker value={editColor} onChange={setEditColor} />
                  <div className="attribute-form-row">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() =>
                        run(
                          () =>
                            updateAttribute(guild.id, attribute.id, {
                              name: editName,
                              color: editColor,
                            }),
                          () => setEditing(null),
                        )
                      }
                    >
                      Save
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                </li>
              ) : (
                <li key={attribute.id} className="attribute-row">
                  <AttributeChip
                    name={attribute.name}
                    color={attribute.color}
                    hidden={flagOf(attribute, 'hidden')}
                  />
                  <span className="muted">
                    {attribute.characterIds.length} character
                    {attribute.characterIds.length === 1 ? '' : 's'}
                  </span>
                  <span className="attribute-row-actions">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setEditing(attribute.id);
                        setEditName(attribute.name);
                        setEditColor(attribute.color);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      disabled={busy}
                      onClick={() =>
                        void confirm({
                          title: `Delete “${attribute.name}”?`,
                          message:
                            'It comes off every character that has it, and posts that use it stop finding them.',
                          confirmLabel: 'Delete',
                          danger: true,
                        }).then((ok) => ok && run(() => deleteAttribute(guild.id, attribute.id)))
                      }
                    >
                      Delete
                    </button>
                  </span>
                  <div className="checks attribute-row-flags">
                    {ROW_FLAGS.map(({ flag, text }) => (
                      <label key={flag}>
                        <input
                          type="checkbox"
                          checked={flagOf(attribute, flag)}
                          onChange={(e) => setFlag(attribute, flag, e.target.checked)}
                        />
                        <span>{text}</span>
                      </label>
                    ))}
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
      </div>
    </Drawer>
  );
}

/** Officers: tick which of the guild's attributes one character has. */
export function CharacterAttributesDrawer({
  guild,
  character,
  attributes,
  onClose,
  onChanged,
  onManage,
}: {
  guild: Guild;
  character: { id: string; name: string };
  attributes: GuildAttribute[];
  onClose: () => void;
  onChanged: () => void;
  onManage: () => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(attributes.filter((a) => a.characterIds.includes(character.id)).map((a) => a.id)),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = () => {
    setBusy(true);
    setError(null);
    setCharacterAttributes(guild.id, character.id, [...picked])
      .then(() => {
        onChanged();
        onClose();
      })
      .catch((err: unknown) => {
        setError(errorText(err));
        setBusy(false);
      });
  };

  return (
    <Drawer title={`Attributes of ${character.name}`} onClose={onClose}>
      <div className="attribute-manager">
        {attributes.length === 0 ? (
          <p className="muted">The guild has no attributes yet.</p>
        ) : (
          <ul className="attribute-list">
            {attributes.map((attribute) => (
              <li key={attribute.id}>
                <label className="attribute-check">
                  <input
                    type="checkbox"
                    checked={picked.has(attribute.id)}
                    onChange={() => toggle(attribute.id)}
                  />
                  <AttributeChip name={attribute.name} color={attribute.color} />
                </label>
              </li>
            ))}
          </ul>
        )}
        <div className="form-actions">
          {attributes.length > 0 && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
              {busy ? <InlineSpinner label="Saving…" /> : 'Save'}
            </button>
          )}
          <button type="button" className="btn" onClick={onManage}>
            {attributes.length === 0 ? 'Create attributes' : 'Manage attributes'}
          </button>
        </div>
        <FormStatus error={error} />
      </div>
    </Drawer>
  );
}
