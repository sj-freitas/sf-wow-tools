import {
  useCallback,
  useEffect,
  useState,
  type DragEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ClassMark } from './ClassMark';
import {
  bioImageUrl,
  deleteBioImage,
  fetchCharacterProfile,
  updateCharacterBio,
  uploadBioImage,
} from './api';
import { CharacterGear } from './CharacterGear';
import { characterPagePath, professionSlug } from './guildPath';
import { InlineSpinner, Spinner } from './Loading';
import { FormStatus } from './OneLine';
import { showToast } from './toast';
import { GuildIcon } from './GuildIcon';
import { ExternalIcon } from './Icons';
import { MarkdownView } from './MarkdownView';
import { CharacterAttunements } from './professions/CharacterAttunements';
import { CharacterProfessions } from './professions/CharacterProfessions';
import type { CharacterProfile, Guild } from './types';
import { useCharacterEquipment } from './useCharacterEquipment';
import { usePageMeta } from './usePageMeta';
import { useReturnTo } from './useReturnTo';

const MAX_BIO_LENGTH = 20_000;
const MAX_BIO_IMAGES = 4;

interface Props {
  /** `/bio`: the editor, for the character's own player only. Otherwise the read-only page. */
  editMode: boolean;
  /** The page's tab: its bio (the page's own address) or `/professions`. */
  tab?: 'bio' | 'professions';
  /** The viewer's guilds: the character's guilds among them link to their roster. Null: a
   *  logged-out viewer (the page is for anyone with its link). */
  guilds: Guild[] | null;
}

/**
 * A character's own page, guild-agnostic: `/<version>/<region>/<server>/characters/<name>`, the
 * same address regardless of which guild it is in (or none), with `/bio` appended for its editor
 * and `/professions` for its Professions tab (Bio is the page's own address), `/professions/<one>`
 * at one of them, `?stats=open` with its stats open. Anyone with the link can see it, logged in or
 * not.
 */
export function CharacterPage({ editMode, tab = 'bio', guilds }: Props) {
  const { version = '', region = '', realm = '', namePath = '', profession } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const back = useReturnTo('/overview');
  const [profile, setProfile] = useState<CharacterProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Loaded again each time the page switches between the bio editor and the page: both addresses
  // show this same component, which React keeps, so without it the page would show the bio and
  // images from before an edit (and the editor would count images that are already gone).
  const load = useCallback(() => {
    setError(null);
    setProfile(null);
    fetchCharacterProfile(version, region, realm, namePath)
      .then(setProfile)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [version, region, realm, namePath]);

  useEffect(load, [load, editMode]);

  const server = { gameVersion: version, region, realm };
  const viewUrl = characterPagePath(server, namePath);
  const editUrl = characterPagePath(server, namePath, 'bio');

  const signedIn = guilds !== null;
  usePageMeta({ title: profile?.name, index: false });

  return (
    <div className="tasks">
      {/* Back into the site; a logged-out viewer came from a link, with nowhere to go back to. */}
      {signedIn && (
        <Link className="back-link" to={back}>
          ← Back
        </Link>
      )}
      {error ? (
        <p className="status-error">{error}</p>
      ) : !profile ? (
        <Spinner />
      ) : editMode ? (
        profile.isOwner ? (
          <BioEditor profile={profile} onSaved={() => navigate(viewUrl)} />
        ) : (
          <p className="empty">
            You can only write your own character's bio.{' '}
            <Link to={viewUrl}>View {profile.name}</Link>
          </p>
        )
      ) : (
        <CharacterView
          profile={profile}
          tab={tab}
          signedIn={signedIn}
          viewerGuildPaths={new Set((guilds ?? []).map((guild) => guild.path))}
          viewerOfficerGuildPaths={(guilds ?? [])
            .filter((guild) => guild.isOfficer)
            .map((guild) => guild.path)}
          linkedProfession={profession}
          openStats={searchParams.get('stats') === 'open'}
          onLinkProfession={(name) =>
            navigate(`${viewUrl}/professions${name ? `/${professionSlug(name)}` : ''}`, {
              replace: true,
            })
          }
          viewUrl={viewUrl}
          editUrl={editUrl}
          gameVersion={version}
          realm={realm}
        />
      )}
    </div>
  );
}

/** The armory's portrait; what's inside (the class icon) shows if the picture doesn't load. */
function CharacterPortrait({ src, children }: { src: string; children: ReactNode }) {
  const [failed, setFailed] = useState(false);
  return failed ? children : <img src={src} alt="" onError={() => setFailed(true)} />;
}

function CharacterView({
  profile,
  tab,
  signedIn,
  viewerGuildPaths,
  viewerOfficerGuildPaths,
  linkedProfession,
  onLinkProfession,
  openStats,
  viewUrl,
  editUrl,
  gameVersion,
  realm,
}: {
  profile: CharacterProfile;
  tab: 'bio' | 'professions';
  /** False for a logged-out viewer: no Battle.net check, no guild rosters. */
  signedIn: boolean;
  /** The guilds the viewer is in (their addresses): only those link to their roster. */
  viewerGuildPaths: Set<string>;
  /** Those where the viewer is an Officer: they can drop its professions. */
  viewerOfficerGuildPaths: string[];
  /** The profession in the address (`/professions/blacksmithing`): open, and scrolled to. */
  linkedProfession: string | undefined;
  onLinkProfession: (profession: string | null) => void;
  /** `?stats=open` in the address: the stats open, and scrolled to. */
  openStats: boolean;
  /** The page's address (its Bio tab); `/professions` is appended for the other. */
  viewUrl: string;
  editUrl: string;
  /** As in the address (`forever`): for the class icon, and to tell other servers' characters. */
  gameVersion: string;
  realm: string;
}) {
  const ownership = profile.verified
    ? 'Its player proved on Battle.net that it is theirs: only they can change it.'
    : 'Claimed by its player; Officers can change it too.';
  const comingSoon = () => showToast('Coming soon');
  // Why a guild of the character's isn't a link to its roster.
  const otherGuildNote = signedIn
    ? 'You’re not in this guild'
    : 'Log in with Discord to open its roster';
  // Its gear and stats, from the armory: on its Bio tab under the bio, or first on a page without
  // one. The stats start folded, so their arrival pushes nothing down.
  // Asked once, for the portrait here and the gear below; not at all without an armory.
  const armory = useCharacterEquipment(profile.armoryLink ? profile.characterId : null);
  const gear = profile.armoryLink ? (
    <CharacterGear
      characterId={profile.characterId}
      name={profile.name}
      equipment={armory.equipment}
      error={armory.error}
      openStats={openStats}
    />
  ) : null;
  const portrait = armory.equipment?.status === 'ok' ? armory.equipment.media.portrait : null;
  const portraitSettled = armory.equipment !== null || armory.error !== null;
  // Who plays it: their Discord account only to themselves and to someone in a guild with them,
  // their other characters only to someone logged in (the API leaves out the rest), else nothing.
  const playerLine = profile.player ? (
    <>
      <span className="muted">Played by </span>
      {/* Their Discord profile (fine here: only messages the bot posts showed a card). */}
      <a
        href={`https://discord.com/users/${profile.player.discordUserId}`}
        target="_blank"
        rel="noreferrer"
      >
        @{profile.player.name ?? profile.player.discordUserId}
      </a>
    </>
  ) : !profile.claimed ? (
    <span className="muted">
      Unclaimed: no one has said they play it yet. Its player can claim it on the roster.
    </span>
  ) : profile.otherCharacters.length > 0 ? (
    <span className="muted">Its player also plays</span>
  ) : null;
  return (
    <>
      {/* Its portrait (from the armory, in the original models), then its name, what it is and
          its links beside it. The portrait's box is there from the start, so nothing moves when it
          arrives; without one, the class icon stands in. */}
      <div className="character-header">
        {profile.armoryLink && (
          <div className="character-portrait">
            {portrait ? (
              <CharacterPortrait key={portrait} src={portrait}>
                <ClassMark gameVersion={gameVersion} className={profile.class} />
              </CharacterPortrait>
            ) : (
              portraitSettled && <ClassMark gameVersion={gameVersion} className={profile.class} />
            )}
          </div>
        )}
        <div className="character-header-main">
          <div className="tasks-head">
            <div>
              <h2>
                {profile.name}{' '}
                {/* Ownership: claimed by its player, or verified by them on Battle.net. None for an
                unclaimed character: the player line says so. */}
                {/* What it means: on hover, or a tap (a phone has no hover). */}
                {profile.claimed && (
                  <button
                    type="button"
                    className={
                      profile.verified ? 'badge badge-main badge-button' : 'badge badge-button'
                    }
                    title={ownership}
                    onClick={() => showToast(ownership, 6000)}
                  >
                    {profile.verified ? 'Battle.net verified' : 'Claimed'}
                  </button>
                )}
              </h2>
              <div className="card-meta">
                <ClassMark gameVersion={gameVersion} className={profile.class} />
                {profile.class} · {profile.race} · Level {profile.level} ·{' '}
                {profile.roles.join(', ')}
              </div>
            </div>
            {profile.isOwner && profile.bioSupported && (
              <Link className="btn btn-sm" to={editUrl}>
                {profile.bio === null && !profile.bioVisible ? 'Write a bio' : 'Edit bio'}
              </Link>
            )}
          </div>

          <div className="character-links">
            {profile.isOwner && (
              <Link className="btn btn-sm" to="/characters">
                All your characters
              </Link>
            )}
            {/* A Battle.net login, then a page with what it found; a pass marks it verified.
            A full page load: the API sends the browser to Battle.net. Logged in only. */}
            {signedIn && !profile.verified && (
              <a
                className="btn btn-sm"
                href={`/api/battlenet/login?characterId=${encodeURIComponent(profile.characterId)}`}
                title="Log in on Battle.net to show this is your character"
              >
                Verify with Battle.net
              </a>
            )}
            {/* Its page in Blizzard's armory, in a new tab (the API builds the link from its version,
            region, server and name); "Coming soon" for a version without an armory. */}
            {profile.armoryLink ? (
              <a className="btn btn-sm" href={profile.armoryLink} target="_blank" rel="noreferrer">
                <ExternalIcon /> Armory
              </a>
            ) : (
              <button
                type="button"
                className="btn btn-sm disabled"
                title="Coming soon"
                onClick={comingSoon}
              >
                Armory
              </button>
            )}
            {/* Its page on Warcraft Logs, in a new tab (the API builds the link from its version,
            region, realm and whole name); "Coming soon" for a version with no logs site. */}
            {profile.logsLink ? (
              <a className="btn btn-sm" href={profile.logsLink} target="_blank" rel="noreferrer">
                <ExternalIcon /> Logs
              </a>
            ) : (
              <button
                type="button"
                className="btn btn-sm disabled"
                title="Coming soon"
                onClick={comingSoon}
              >
                Logs
              </button>
            )}
          </div>
        </div>
      </div>

      {/* The guilds it is in: each a small card with its logo, to the guild's roster when the
          viewer is in it too. */}
      {profile.guilds.length > 0 && (
        <div className="character-guilds" aria-label="Guilds">
          {profile.guilds.map((guild) =>
            // A guild the viewer is in links to its roster; another one could only show "You are
            // not in a guild at this address", so it is just its logo and name.
            viewerGuildPaths.has(guild.path) ? (
              <Link key={guild.path} className="character-guild" to={`/${guild.path}/roster`}>
                <GuildIcon guild={guild} />
                <span>{guild.name}</span>
              </Link>
            ) : (
              <span
                key={guild.path}
                className="character-guild character-guild-other"
                title={otherGuildNote}
                onClick={() => showToast(otherGuildNote)}
              >
                <GuildIcon guild={guild} />
                <span>{guild.name}</span>
              </span>
            ),
          )}
        </div>
      )}

      {playerLine && (
        <div className="character-player">
          <div>{playerLine}</div>
          {profile.otherCharacters.length > 0 && (
            <ul className="character-player-list">
              {profile.otherCharacters.map((other) => {
                const elsewhere =
                  other.gameVersion.toLowerCase() !== gameVersion.toLowerCase() ||
                  other.realm.toLowerCase() !== realm.toLowerCase();
                return (
                  <li key={`${other.gameVersion}/${other.region}/${other.realm}/${other.namePath}`}>
                    <Link to={characterPagePath(other, other.namePath)}>
                      <ClassMark gameVersion={other.gameVersion} className={other.class} />
                      {other.name}
                    </Link>
                    <span className="muted">
                      Level {other.level} {other.class}
                      {elsewhere && ` · ${other.realm} (${other.gameVersion})`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Tabs with their own addresses, so either can be linked to. Off an RP server there is no
          bio, so the page is its professions. */}
      {profile.bioSupported && (
        <nav className="view-tabs character-tabs" aria-label="Character sections">
          <NavLink to={viewUrl} end>
            Bio
          </NavLink>
          <NavLink to={`${viewUrl}/professions`}>Professions</NavLink>
        </nav>
      )}

      {!profile.bioSupported && gear}

      {/* What the GuildAssistant Professions addon knows of it: which raids it is attuned to, then
          what it can craft. */}
      {(!profile.bioSupported || tab === 'professions') && (
        <CharacterAttunements characterId={profile.characterId} />
      )}

      {(!profile.bioSupported || tab === 'professions') && (
        <CharacterProfessions
          characterId={profile.characterId}
          importGuilds={profile.isOwner ? profile.guilds : undefined}
          // Its player, or an Officer of one of its guilds (the API checks it again).
          canDrop={
            profile.isOwner ||
            viewerOfficerGuildPaths.some((path) => profile.guilds.some((g) => g.path === path))
          }
          linked={linkedProfession?.toLowerCase()}
          onLink={onLinkProfession}
        />
      )}

      {profile.bioSupported && tab === 'bio' && (
        <div className="bio-page-card">
          {profile.images.length > 0 && (
            <div className="bio-gallery">
              {profile.images.map((image) => (
                <img key={image.id} src={bioImageUrl(image.id)} alt="" />
              ))}
            </div>
          )}
          {profile.bio ? (
            <MarkdownView text={profile.bio} />
          ) : (
            <p className="empty">
              {profile.isOwner
                ? 'You haven’t written a bio yet.'
                : profile.bioVisible
                  ? 'No bio written yet.'
                  : "This character's bio is private."}
            </p>
          )}
        </div>
      )}

      {profile.bioSupported && tab === 'bio' && gear}
    </>
  );
}

function BioEditor({ profile, onSaved }: { profile: CharacterProfile; onSaved: () => void }) {
  const [text, setText] = useState(profile.bio ?? '');
  const [visible, setVisible] = useState(profile.bioVisible);
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [images, setImages] = useState(profile.images);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  // An image that couldn't be added or removed: a note over the page (it would push the form down).
  const imageFailed = (err: unknown) =>
    showToast(err instanceof Error ? err.message : String(err), 8000);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    updateCharacterBio(profile.characterId, { bio: text, bioVisible: visible })
      .then(onSaved)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setSaving(false));
  };

  const addImages = (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const room = MAX_BIO_IMAGES - images.length;
    const chosen = Array.from(files)
      .filter((file) => file.type.startsWith('image/'))
      .slice(0, Math.max(0, room));
    if (chosen.length === 0) return;
    setUploading(true);
    Promise.all(chosen.map((file) => uploadBioImage(profile.characterId, file)))
      .then((added) => setImages((current) => [...current, ...added]))
      .catch(imageFailed)
      .finally(() => setUploading(false));
  };

  const removeImage = (imageId: string) => {
    // Kept to put back if the removal fails (it may have been added since the page loaded).
    const removed = images.find((image) => image.id === imageId);
    setImages((current) => current.filter((image) => image.id !== imageId));
    deleteBioImage(profile.characterId, imageId).catch((err: unknown) => {
      imageFailed(err);
      if (removed) setImages((current) => [...current, removed]);
    });
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    addImages(event.dataTransfer.files);
  };

  return (
    <form onSubmit={submit} className="card-body">
      <div className="tasks-head">
        <h2>{profile.name}</h2>
      </div>

      <div className="field">
        <div className="write-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'write'}
            className={tab === 'write' ? 'write-tab write-tab-active' : 'write-tab'}
            onClick={() => setTab('write')}
          >
            Write
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'preview'}
            className={tab === 'preview' ? 'write-tab write-tab-active' : 'write-tab'}
            onClick={() => setTab('preview')}
          >
            Preview
          </button>
          <span
            className={
              text.length > MAX_BIO_LENGTH
                ? 'status-error write-tabs-count'
                : 'muted write-tabs-count'
            }
          >
            {text.length.toLocaleString()}/{MAX_BIO_LENGTH.toLocaleString()}
          </span>
        </div>
        {tab === 'write' ? (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={16}
            placeholder="A bit of background for your character… (markdown: headings, **bold**, lists, links, images and more)"
            maxLength={MAX_BIO_LENGTH + 500}
            autoFocus
          />
        ) : (
          <div className="bio-page-card write-preview">
            {text.trim() === '' ? (
              <p className="muted">Nothing to preview yet.</p>
            ) : (
              <MarkdownView text={text} />
            )}
          </div>
        )}
      </div>

      <div className="field">
        Images
        <div
          className={dragOver ? 'image-dropzone image-dropzone-active' : 'image-dropzone'}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          {images.map((image) => (
            <span key={image.id} className="image-tile">
              <img src={bioImageUrl(image.id)} alt="" />
              <button
                type="button"
                className="image-tile-remove"
                title="Remove this image"
                aria-label="Remove image"
                onClick={() => removeImage(image.id)}
              >
                ✕
              </button>
            </span>
          ))}
          {images.length < MAX_BIO_IMAGES && (
            <label className="image-tile image-tile-add">
              {uploading ? (
                <InlineSpinner label="Uploading…" />
              ) : (
                <>
                  <span className="image-tile-add-icon">+</span>
                  <span>Add image</span>
                </>
              )}
              <input
                type="file"
                hidden
                multiple
                accept="image/png,image/jpeg,image/gif,image/webp"
                disabled={uploading}
                onChange={(e) => {
                  addImages(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>
        <span className="muted">
          Up to {MAX_BIO_IMAGES} images — drag and drop, or click to browse.
        </span>
      </div>

      <label className="field-toggle">
        <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
        Visible to everyone
      </label>
      <div className="form-actions">
        <button
          type="submit"
          className="btn btn-primary"
          disabled={saving || text.length > MAX_BIO_LENGTH}
        >
          {saving ? 'Saving…' : 'Save bio'}
        </button>
      </div>
      <FormStatus error={error} />
    </form>
  );
}
