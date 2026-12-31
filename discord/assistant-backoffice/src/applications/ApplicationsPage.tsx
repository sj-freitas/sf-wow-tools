import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ClassMark } from '../ClassMark';
import { subscribeEvents } from '../events';
import { characterPath } from '../format';
import { characterPagePath } from '../guildPath';
import { Help } from '../Help';
import { CheckCircleIcon, ClockIcon, ExternalIcon, LockIcon, XCircleIcon } from '../Icons';
import { SkeletonLines } from '../Loading';
import { formatWhen, timeAgo } from '../time';
import { showToast } from '../toast';
import { ROLE_LABELS, type Guild } from '../types';
import { useConfirm } from '../useConfirm';
import { ApplicationEquipment } from './ApplicationEquipment';
import { ApplicationSettingsCard } from './ApplicationSettingsCard';
import { ApproveDialog } from './ApproveDialog';
import { APPLICATION_STATUS_LABELS, approvedNote, rolesText } from './applicationText';
import {
  approveApplication,
  fetchApplications,
  fetchApplicationSettings,
  rejectApplication,
  type Application,
  type ApplicationSettings,
  type ApplicationStatus,
} from './applicationsApi';
import './applications.css';

const STATUS_ICONS: Record<ApplicationStatus, ReactNode> = {
  PENDING: <ClockIcon />,
  APPROVED: <CheckCircleIcon />,
  REJECTED: <XCircleIcon />,
};

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * `/applications`: who applied to the guild with `/apply`. Everyone in the guild sees the public
 * ones; Officers also the private ones, the settings, and Approve and Reject.
 */
export function ApplicationsPage({ guild, timezone }: { guild: Guild; timezone: string }) {
  const [applications, setApplications] = useState<Application[] | null>(null);
  const [settings, setSettings] = useState<ApplicationSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState<Application | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  const { id: guildId, isOfficer } = guild;

  const load = useCallback(
    () =>
      fetchApplications(guildId)
        .then((loaded) => {
          setApplications(loaded.applications);
          setError(null);
        })
        .catch((err: unknown) => setError(errorText(err))),
    [guildId],
  );
  const loadSettings = useCallback(() => {
    if (!isOfficer) return;
    fetchApplicationSettings(guildId)
      .then(setSettings)
      .catch((err: unknown) => setError(errorText(err)));
  }, [guildId, isOfficer]);

  useEffect(() => void load(), [load]);
  useEffect(loadSettings, [loadSettings]);
  useEffect(() => subscribeEvents('applications', () => void load()), [load]);

  // What came of it is a note over the page, so nothing in the list moves for it.
  const act = (application: Application, action: () => Promise<string>) => {
    setBusyId(application.id);
    action()
      .then((note) => showToast(note, 6000))
      .catch((err: unknown) => showToast(errorText(err), 10_000))
      .then(load)
      .finally(() => setBusyId(null));
  };

  const reject = (application: Application) =>
    void confirm({
      title: `Reject ${application.characterName}?`,
      message:
        'The post in Discord gets a cross in its name and is locked. The character stays on the roster, with the Rejected tag instead of the Applicant one. The applicant isn’t messaged.',
      confirmLabel: 'Reject',
      danger: true,
    }).then((ok) => {
      if (!ok) return;
      act(application, () =>
        rejectApplication(guildId, application.id).then(
          () => `${application.characterName} rejected`,
        ),
      );
    });

  return (
    <div className="tasks">
      {dialog}
      {approving && (
        <ApproveDialog
          application={approving}
          guildName={guild.name}
          onCancel={() => setApproving(null)}
          onApprove={(dm) => {
            setApproving(null);
            act(approving, () =>
              approveApplication(guildId, approving.id, dm).then(({ dmDelivered }) =>
                approvedNote(approving, dmDelivered),
              ),
            );
          }}
        />
      )}
      <div className="tasks-head">
        <div>
          <h3 className="field-label">
            Applications
            <Help>
              Players apply with <code>/apply</code> in Discord. Each application has a thread there
              to talk about it.
            </Help>
          </h3>
        </div>
      </div>

      {!applications ? (
        error ? (
          <p className="status-error">{error}</p>
        ) : (
          <SkeletonLines count={4} />
        )
      ) : applications.length === 0 ? (
        <p className="empty">No one has applied yet.</p>
      ) : (
        applications.map((application) => (
          <ApplicationCard
            key={application.id}
            application={application}
            guild={guild}
            timezone={timezone}
            busy={busyId === application.id}
            // One at a time: the others wait for the one being decided.
            disabled={busyId !== null}
            onApprove={() => setApproving(application)}
            onReject={() => reject(application)}
          />
        ))
      )}

      {settings && (
        <ApplicationSettingsCard guild={guild} settings={settings} onSaved={loadSettings} />
      )}
    </div>
  );
}

function ApplicationCard({
  application,
  guild,
  timezone,
  busy,
  disabled,
  onApprove,
  onReject,
}: {
  application: Application;
  guild: Guild;
  timezone: string;
  busy: boolean;
  disabled: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  const { status, character, decidedAt, decidedByName } = application;
  const label = APPLICATION_STATUS_LABELS[status];
  return (
    <div className={busy ? 'task-card application-card row-pending' : 'task-card application-card'}>
      <div className="card-info">
        <span className="card-head">
          <strong className="card-name">
            <ClassMark gameVersion={guild.gameVersion} className={application.characterClass} />
            {character ? (
              <Link to={characterPagePath(guild, characterPath(character))}>
                {application.characterName}
              </Link>
            ) : (
              application.characterName
            )}
          </strong>
          <span className="badge">
            <span className={`application-status application-status-${status.toLowerCase()}`}>
              {STATUS_ICONS[status]}
            </span>{' '}
            {label}
          </span>
          {application.isPrivate && (
            <span className="badge">
              <LockIcon /> Private
            </span>
          )}
        </span>
        <span className="application-facts">
          Level {application.characterLevel} {application.characterClass} ·{' '}
          {rolesText(application, ROLE_LABELS)}
        </span>
        {application.referral && (
          <span className="application-facts">Referral: {application.referral}</span>
        )}
        {application.introduction && (
          <p className="application-introduction">{application.introduction}</p>
        )}
        <span className="muted card-meta">
          {application.applicantName} applied {formatWhen(application.createdAt, timezone)} (
          {timeAgo(application.createdAt)})
          {decidedAt &&
            ` · ${label}${decidedByName ? ` by ${decidedByName}` : ''} ${formatWhen(decidedAt, timezone)}`}
        </span>
        <a
          className="application-discord"
          href={application.discordUrl}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalIcon /> Open in Discord
        </a>
      </div>
      {guild.isOfficer && status === 'PENDING' && (
        <div className="settings-actions">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={disabled}
            onClick={onApprove}
          >
            Approve
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            disabled={disabled}
            onClick={onReject}
          >
            Reject
          </button>
        </div>
      )}
      {application.equipment && (
        <ApplicationEquipment application={application} equipment={application.equipment} />
      )}
    </div>
  );
}
