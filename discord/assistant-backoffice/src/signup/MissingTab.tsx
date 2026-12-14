import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { InlineSpinner, SkeletonLines } from '../Loading';
import { OneLine } from '../OneLine';
import { showToast } from '../toast';
import { timeAgo } from '../time';
import type { Guild } from '../types';
import { useConfirm } from '../useConfirm';
import { errorText } from './labels';
import {
  fetchMissing,
  sendReminder,
  type Missing,
  type MissingPerson,
  type SignupEvent,
} from './signupApi';

/**
 * Everyone in the guild's Discord servers who hasn't answered the event, characters or not. For
 * Officers, a button to remind them by DM (as often as needed; each reminder is recorded), "Remind
 * all" (the list one by one); the event's owner (an EventCreator) only sees the list. Signing someone
 * up is "+ Sign up a player" on the event's page.
 *
 * Who is listed by default: on a characters event, those with a character that could sign up (one
 * of the event's flags, such as Main, and its level; any character when it asks for neither), each
 * with just those characters. On a members event, which has no characters to go by, the Raiders
 * (the guild's Raider role in Discord). Either filter can be turned off for everyone.
 */
export function MissingTab({ guild, event }: { guild: Guild; event: SignupEvent }) {
  const [missing, setMissing] = useState<Missing | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The filter (who could sign up, or Raiders on a members event) is on unless the address says
  // `who=all`, so the list can be linked to either way.
  const [params, setParams] = useSearchParams();
  const filtered = params.get('who') !== 'all';
  const setFiltered = (on: boolean) => {
    const next = new URLSearchParams(params);
    if (on) next.delete('who');
    else next.set('who', 'all');
    setParams(next, { replace: true });
  };
  const usesCharacters = event.layout.usesCharacters;
  const [query, setQuery] = useState('');
  const [sending, setSending] = useState<string | null>(null);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const stopBulk = useRef(false);
  const { confirm, dialog } = useConfirm();

  const answered = event.entries.length;
  const load = useCallback(() => {
    fetchMissing(guild.id, event.id)
      .then(setMissing)
      .catch((err: unknown) => setError(errorText(err)));
  }, [guild.id, event.id]);
  // Reloaded whenever someone answers, so they drop off the list.
  useEffect(load, [load, answered]);

  // The characters a card shows: only those that could sign up while the filter is on.
  const charactersOf = (person: MissingPerson): string[] =>
    usesCharacters && filtered ? person.eligible : person.characters;
  const passes = (person: MissingPerson): boolean =>
    !filtered ||
    (usesCharacters
      ? person.eligible.length > 0
      : // Without a Raider role set for the guild there is nothing to filter on.
        !missing?.hasRaiderRole || person.isRaider);
  const shown = (missing?.people ?? []).filter(
    (person) =>
      passes(person) &&
      (query.trim() === '' ||
        `${person.name} ${charactersOf(person).join(' ')}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())),
  );
  // The filter's label: the event's criteria ("Main, level 60 or higher") or any character.
  const criteria = event.criteria.summary;
  const filterLabel = usesCharacters
    ? criteria
      ? `Can sign up: ${criteria}`
      : 'With a character in the guild'
    : 'Raiders only';
  const showFilter = usesCharacters || missing?.hasRaiderRole;

  const remind = async (person: MissingPerson): Promise<void> => {
    setSending(person.discordUserId);
    try {
      const result = await sendReminder(guild.id, event.id, person.discordUserId);
      setMissing(
        (current) =>
          current && {
            ...current,
            people: current.people.map((p) =>
              p.discordUserId === person.discordUserId
                ? {
                    ...p,
                    reminders: p.reminders + 1,
                    lastReminderAt: result.sentAt,
                    lastDelivered: result.delivered,
                  }
                : p,
            ),
          },
      );
    } catch (err) {
      // A note over the page: a line above the list would push it down.
      showToast(errorText(err), 8000);
      throw err;
    } finally {
      setSending(null);
    }
  };

  const remindAll = async () => {
    const people = shown;
    const ok = await confirm({
      title: `Remind ${people.length} people?`,
      message:
        'The bot sends each of them a DM with a link to the event, one after the other. You can stop it midway.',
      confirmLabel: 'Send reminders',
    });
    if (!ok) return;
    stopBulk.current = false;
    setBulk({ done: 0, total: people.length });
    for (const [index, person] of people.entries()) {
      if (stopBulk.current) break;
      try {
        await remind(person);
      } catch {
        break;
      }
      setBulk({ done: index + 1, total: people.length });
    }
    setBulk(null);
  };

  if (!missing) {
    return (
      <div className="tasks">
        {error ? <p className="status-error">{error}</p> : <SkeletonLines count={5} />}
      </div>
    );
  }

  const officer = event.permissions.isOfficer;
  return (
    <div className="tasks">
      {dialog}
      <div className="tasks-head">
        <div>
          <strong>{missing.people.length} haven’t answered</strong>
          <div className="muted">
            {missing.source === 'servers'
              ? 'Everyone in the guild’s Discord servers without a sign-up.'
              : 'Discord would not list the servers’ members, so this only shows people with characters in the guild.'}
          </div>
        </div>
        {!officer ? null : bulk ? (
          <button type="button" className="btn" onClick={() => (stopBulk.current = true)}>
            <InlineSpinner label={`Reminding ${bulk.done}/${bulk.total}… Stop`} />
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            disabled={shown.length === 0 || !event.postUrl || sending !== null}
            onClick={() => void remindAll()}
          >
            Remind all {shown.length}
          </button>
        )}
      </div>
      {officer && !event.postUrl && (
        <p className="status-error">
          {event.publishAt
            ? 'The event isn’t posted yet: reminders can be sent once it is.'
            : 'The event is not in Discord; post it again to send reminders.'}
        </p>
      )}

      <div className="signup-filters">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name or character"
          aria-label="Search"
        />
        {showFilter && (
          <label className="field-toggle">
            <input
              type="checkbox"
              checked={filtered}
              onChange={(e) => setFiltered(e.target.checked)}
            />
            {filterLabel}
          </label>
        )}
      </div>

      {shown.length === 0 ? (
        <p className="empty">Nobody here.</p>
      ) : (
        <ul className="signup-people signup-people-wide">
          {shown.map((person) => (
            /* The sign-ups' card: the name (to their Discord) with Remind in its corner, their
               characters, then the reminders sent (the line kept when there are none). */
            <li key={person.discordUserId} className="signup-person signup-card">
              <span className="signup-card-top">
                <a
                  className="signup-card-name"
                  href={`https://discord.com/users/${person.discordUserId}`}
                  target="_blank"
                  rel="noreferrer"
                  title={person.name}
                >
                  {person.name}
                </a>
                {person.isRaider && <span className="badge">Raider</span>}
                {/* Reminding: Officers only. */}
                {officer && (
                  <span className="signup-card-actions">
                    <button
                      type="button"
                      className="btn btn-sm signup-card-button"
                      disabled={sending !== null || bulk !== null || !event.postUrl}
                      onClick={() => void remind(person).catch(() => undefined)}
                    >
                      {sending === person.discordUserId ? (
                        <InlineSpinner label="Sending…" />
                      ) : person.reminders > 0 ? (
                        'Remind again'
                      ) : (
                        'Remind'
                      )}
                    </button>
                  </span>
                )}
              </span>
              {/* Cut short when long: a tap shows them all. */}
              {charactersOf(person).length > 0 ? (
                <OneLine className="signup-card-sub" text={charactersOf(person).join(', ')} />
              ) : (
                <span className="signup-card-sub">No characters</span>
              )}
              <span
                className={
                  person.lastDelivered === false
                    ? 'signup-card-sub status-error'
                    : 'signup-card-sub'
                }
              >
                {person.lastReminderAt
                  ? `Reminded ${person.reminders}× · ${timeAgo(person.lastReminderAt)}${person.lastDelivered === false ? ' · DMs closed' : ''}`
                  : '\u00a0'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
