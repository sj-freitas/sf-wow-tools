import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { FormStatus } from '../OneLine';
import { lootSiteOf, lootUrlOf, MAX_LOOT_TEXT, MAX_LOOT_URL } from './lootLink';
import type { LootLink } from './signupApi';

/**
 * "Add Loot URL": a raid's own link to its loot, such as an existing softres.it sheet, and the
 * text it has on the post. Over the page, so choosing it in the form moves nothing.
 */
export function LootUrlDialog({
  link,
  onDone,
  onCancel,
}: {
  /** The one it has, when changing it. */
  link: LootLink | null;
  onDone: (link: LootLink) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState(link?.url ?? '');
  const [text, setText] = useState(link?.text ?? '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // It is opened from the event's form, which React would submit too.
    event.stopPropagation();
    const address = lootUrlOf(url);
    if (!address) {
      // Short enough for its line on a phone: a note would open behind the dialog.
      setError('That isn’t a URL: paste the whole link.');
      return;
    }
    onDone({ url: address, text: text.trim() });
  };

  // Out of the event's form: a form can't hold another.
  return createPortal(
    <dialog
      ref={dialog}
      className="confirm-dialog"
      aria-labelledby="loot-url-title"
      onCancel={(event) => {
        // Escape. A click outside doesn't close it: a pasted link would be lost.
        event.preventDefault();
        onCancel();
      }}
    >
      <h3 id="loot-url-title">{link ? 'Change Loot URL' : 'Add Loot URL'}</h3>
      <form className="loot-url-form" onSubmit={submit}>
        <label className="field">
          URL
          <input
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            value={url}
            maxLength={MAX_LOOT_URL}
            placeholder="https://softres.it/raid/…"
            onChange={(event) => {
              setUrl(event.target.value);
              setError(null);
            }}
            required
          />
        </label>
        <label className="field">
          Text (optional)
          <input
            value={text}
            maxLength={MAX_LOOT_TEXT}
            placeholder={lootSiteOf(url) || 'e.g. Main raid SR'}
            onChange={(event) => setText(event.target.value)}
          />
          <small>What the link says on the post. Left empty, the site’s name.</small>
        </label>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            {link ? 'Change' : 'Add'}
          </button>
        </div>
        <FormStatus error={error} />
      </form>
    </dialog>,
    document.body,
  );
}
