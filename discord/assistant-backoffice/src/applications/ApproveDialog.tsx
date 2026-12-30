import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Application } from './applicationsApi';

/** The API's limit: it goes in one Discord message. */
const MAX_MESSAGE = 1500;

/**
 * Approving an application: whether to message the applicant on Discord (not unless the Officer
 * ticks it), and a few words of the Officer's to go with it, or none.
 */
export function ApproveDialog({
  application,
  guildName,
  onApprove,
  onCancel,
}: {
  application: Application;
  guildName: string;
  onApprove: (dm: { sendMessage: boolean; message: string }) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [sendMessage, setSendMessage] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onApprove({ sendMessage, message: sendMessage ? message.trim() : '' });
  };

  return (
    <dialog
      ref={dialog}
      className="confirm-dialog"
      aria-labelledby="approve-title"
      onCancel={(event) => {
        // Escape. A click outside doesn't close it: a message half written would be lost.
        event.preventDefault();
        onCancel();
      }}
    >
      <h3 id="approve-title">Approve {application.characterName}?</h3>
      <p>
        The post in Discord gets a check mark in its name and is locked, and the character loses the
        Applicant tag.
      </p>
      <form className="application-approve" onSubmit={submit}>
        <label className="field-toggle">
          <input
            type="checkbox"
            checked={sendMessage}
            onChange={(event) => setSendMessage(event.target.checked)}
          />
          <span>Message {application.applicantName} on Discord</span>
        </label>
        {/* Always there, usable once the box is ticked: ticking it moves nothing. */}
        <label className="field">
          Your message (optional)
          <textarea
            rows={4}
            value={message}
            maxLength={MAX_MESSAGE}
            disabled={!sendMessage}
            onChange={(event) => setMessage(event.target.value)}
          />
          <small>
            It goes under “Your application to {guildName} with {application.characterName} was
            approved.”
          </small>
        </label>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Approve
          </button>
        </div>
      </form>
    </dialog>
  );
}
