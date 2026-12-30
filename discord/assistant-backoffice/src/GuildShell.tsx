import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { bannerUrl, resolveGuildPath } from './api';
import { ArmoryContext, GamesContext } from './game';
import { subscribeEvents } from './events';
import { canConfigure } from './guildAccess';
import { guildPath } from './guildPath';
import { GuildIcon } from './GuildIcon';
import { LandingPage } from './LandingPage';
import { forgetLastGuild, readLastGuildId, rememberLastGuild } from './lastGuild';
import { PrivacyPage } from './PublicPages';
import { RequireAccess } from './RequireAccess';
import type { Guild, SetupInfo, User } from './types';
import { Spinner } from './Loading';
import { Select } from './Select';
import { useGuildProblems } from './useGuildProblems';

// Each page is loaded when first opened, so the first visit (and the public landing page, which
// loads none of this) downloads less.
const CharacterPage = lazy(() =>
  import('./CharacterPage').then((m) => ({ default: m.CharacterPage })),
);
const CharactersPage = lazy(() =>
  import('./CharactersPage').then((m) => ({ default: m.CharactersPage })),
);
const AllCharactersPage = lazy(() =>
  import('./CharactersPage').then((m) => ({ default: m.AllCharactersPage })),
);
const BattleNetResultPage = lazy(() =>
  import('./BattleNetResultPage').then((m) => ({ default: m.BattleNetResultPage })),
);
const UploadKeysPage = lazy(() =>
  import('./UploadKeysPage').then((m) => ({ default: m.UploadKeysPage })),
);
const CreateGuildPage = lazy(() =>
  import('./CreateGuildPage').then((m) => ({ default: m.CreateGuildPage })),
);
const HomeEditPage = lazy(() => import('./HomePage').then((m) => ({ default: m.HomeEditPage })));
const HomePage = lazy(() => import('./HomePage').then((m) => ({ default: m.HomePage })));
const PluginFormPage = lazy(() =>
  import('./plugins/PluginFormPage').then((m) => ({ default: m.PluginFormPage })),
);
const SimulatorPage = lazy(() =>
  import('./simulator/SimulatorPage').then((m) => ({ default: m.SimulatorPage })),
);
const SimulatorForm = lazy(() =>
  import('./simulator/SimulatorForm').then((m) => ({ default: m.SimulatorForm })),
);
const PluginsPage = lazy(() =>
  import('./plugins/PluginsPage').then((m) => ({ default: m.PluginsPage })),
);
const ConversationPage = lazy(() =>
  import('./OfficerRequestsPage').then((m) => ({ default: m.ConversationPage })),
);
const OfficerRequestsPage = lazy(() =>
  import('./OfficerRequestsPage').then((m) => ({ default: m.OfficerRequestsPage })),
);
const OfficerNotePage = lazy(() =>
  import('./OfficerNotePage').then((m) => ({ default: m.OfficerNotePage })),
);
const PostEditorPage = lazy(() =>
  import('./PostEditorPage').then((m) => ({ default: m.PostEditorPage })),
);
const PostsPage = lazy(() => import('./PostsPage').then((m) => ({ default: m.PostsPage })));
const ArmoryImportPage = lazy(() =>
  import('./ArmoryImportPage').then((m) => ({ default: m.ArmoryImportPage })),
);
const CharacterEditorPage = lazy(() =>
  import('./RosterPage').then((m) => ({ default: m.CharacterEditorPage })),
);
const RosterPage = lazy(() => import('./RosterPage').then((m) => ({ default: m.RosterPage })));
const ApplicationsPage = lazy(() =>
  import('./applications/ApplicationsPage').then((m) => ({ default: m.ApplicationsPage })),
);
const ProfessionsPage = lazy(() =>
  import('./professions/ProfessionsPage').then((m) => ({ default: m.ProfessionsPage })),
);
const EnchantAuditPage = lazy(() =>
  import('./audit/EnchantAuditPage').then((m) => ({ default: m.EnchantAuditPage })),
);
const RaidAuditPage = lazy(() =>
  import('./audit/RaidAuditPage').then((m) => ({ default: m.RaidAuditPage })),
);
const RaidReportPage = lazy(() =>
  import('./audit/RaidReportPage').then((m) => ({ default: m.RaidReportPage })),
);
const RaidTrendsPage = lazy(() =>
  import('./audit/RaidTrendsPage').then((m) => ({ default: m.RaidTrendsPage })),
);
const SettingsPage = lazy(() =>
  import('./SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const SignupRoutes = lazy(() =>
  import('./signup/SignupRoutes').then((m) => ({ default: m.SignupRoutes })),
);

interface Props {
  guilds: Guild[];
  setup: SetupInfo;
  currentUser: User;
  /** Reloads the user's guilds and returns the fresh list. */
  onGuildsChanged: () => Promise<Guild[]>;
}

/**
 * Everything behind the login.
 *
 *   /                                               goes to the guild you last used (a cookie), else /overview
 *   /overview                                       your guilds: pick one or add one
 *   /privacy                                        the privacy policy (also before logging in)
 *   /guilds/create                                  set up a new guild
 *   /battlenet/:id                                  what "Verify with Battle.net" found
 *   /upload-keys                                    your keys for the Guild Assistant Uploader
 *   /characters                                     all your characters, on every server
 *   /<version>/<region>/<server>/characters         your characters on that server
 *   /<version>/<region>/<server>/characters/<name>  a character's own page (guild-agnostic: the
 *                                                    same one regardless of which guild it is in,
 *                                                    or none); basic info and its gear to everyone,
 *                                                    logged in or not (App.tsx), its bio too once
 *                                                    its player shares it (RP servers only)
 *   /<version>/<region>/<server>/characters/<name>/bio   writing that bio; its own player only
 *   /<version>/<region>/<server>/characters/<name>/professions   its Professions tab
 *   /<version>/<region>/<server>/characters/<name>/professions/<profession>   that tab at one
 *                                                    profession (`blacksmithing`, `first-aid`)
 *   /<version>/<region>/<server>/guilds/<guild>      a guild, e.g. /forever/eu/firemaw/guilds/relic-hunters
 *                                                    (the literal "guilds" keeps this from
 *                                                    colliding with a character's address above),
 *                                                    and under it:
 *       /                     Welcome (the welcome post)   everyone in the guild
 *       /edit                 write the welcome post       Officers
 *       /roster               roster                       everyone in the guild
 *       /roster/create        add a character              everyone (members: their own)
 *       /roster/edit/:id      edit a character             Officers, or its owner
 *       /roster/notes/:id     Officers' private note about a character, and the log of what
 *                             was changed about it     Officers
 *       /roster/armory        import from armory: the guild's members there, added for
 *                             the Discord user picked       Officers
 *       /audit                raid logs: the nights that were audited     everyone in the guild
 *                             (Officers: every raider and the raid's own figures; anyone else
 *                             their own characters' rows, and only the nights they were at)
 *       /audit/raids/:auditId one night's report                          the same
 *       /audit/trends         those nights side by side, per raider        the same
 *       /audit/enchants       the roster scored from the armory            the same
 *       /applications         who applied to the guild (`/apply`)         everyone in the guild
 *                             (Officers: the private ones too, the settings, Approve and Reject)
 *       /professions          what the guild can craft (?q=)              everyone in the guild
 *       /professions/import   the same, its Import professions panel open
 *       /professions/:craftId[/crafters]  the same, at one recipe (its Wowhead spell id), its
 *                             characters open with /crafters (the Professions List's links)
 *       /posts                posts (?q=&page=)            Officers
 *       /posts/create         new post                     Officers
 *       /posts/edit/:id       edit a post                  Officers
 *       /plugins              plugins: add one, see the guild's (honeypots among them)   Officers
 *       /plugins/create/:kind new plugin (channel_cleanup, recurring_event, professions_post,
 *                             profession_listener, honeypot)          Officers
 *       /plugins/edit/:id     edit a plugin                         Officers
 *       /officer-requests     members' messages to officers           Officers
 *       /officer-requests/:conversationId   one conversation          Officers
 *       /signup/...           events people sign up to     everyone in the guild (see
 *                                                          signup/SignupRoutes.tsx)
 *       /settings             guild settings               Guild-Assistants and Officers
 */
export function GuildShell({ guilds, setup, currentUser, onGuildsChanged }: Props) {
  const guildsChanged = useRef(onGuildsChanged);
  useEffect(() => {
    guildsChanged.current = onGuildsChanged;
  }, [onGuildsChanged]);
  useEffect(
    () => subscribeEvents('guild', () => void guildsChanged.current().catch(() => undefined)),
    [],
  );

  return (
    <GamesContext.Provider value={setup.games}>
      <ArmoryContext.Provider value={setup.armoryTest}>
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route index element={<LastGuildRedirect guilds={guilds} />} />
            <Route path="overview" element={<LandingPage guilds={guilds} setup={setup} />} />
            <Route path="privacy" element={<PrivacyPage framed={false} />} />
            <Route
              path="guilds/create"
              element={<CreateGuildPage setup={setup} onCreated={onGuildsChanged} />}
            />
            <Route path="battlenet/:id" element={<BattleNetResultPage />} />
            <Route path="upload-keys" element={<UploadKeysPage />} />
            <Route path="characters" element={<AllCharactersPage />} />
            <Route path=":version/:region/:realm/characters" element={<CharactersPage />} />
            <Route
              path=":version/:region/:realm/characters/:namePath"
              element={<CharacterPage editMode={false} guilds={guilds} />}
            />
            <Route
              path=":version/:region/:realm/characters/:namePath/professions"
              element={<CharacterPage editMode={false} tab="professions" guilds={guilds} />}
            />
            <Route
              path=":version/:region/:realm/characters/:namePath/professions/:profession"
              element={<CharacterPage editMode={false} tab="professions" guilds={guilds} />}
            />
            <Route
              path=":version/:region/:realm/characters/:namePath/bio"
              element={<CharacterPage editMode={true} guilds={guilds} />}
            />
            <Route
              path=":version/:region/:realm/guilds/:guildSlug/*"
              element={
                <GuildRoutes
                  guilds={guilds}
                  setup={setup}
                  currentUser={currentUser}
                  onGuildsChanged={onGuildsChanged}
                />
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </ArmoryContext.Provider>
    </GamesContext.Provider>
  );
}

/**
 * `/`: straight to the guild the user last opened (remembered in a cookie), so that with a
 * guild chosen they never see the list again. With none, or one they have since left, the
 * Overview.
 */
function LastGuildRedirect({ guilds }: { guilds: Guild[] }) {
  const remembered = readLastGuildId();
  const guild = guilds.find((g) => g.id === remembered);
  useEffect(() => {
    if (remembered && !guild) forgetLastGuild();
  }, [remembered, guild]);
  return <Navigate to={guild ? guildPath(guild) : '/overview'} replace />;
}

/** Finds the guild the address points to and shows its pages, or says it wasn't found. */
/**
 * An address that is none of your guilds: maybe a guild's old one, from before a rename (links in
 * Discord keep it). The API says where it lives now; a guild of yours goes there, same page.
 */
function UnknownGuildAddress({ path, guilds }: { path: string; guilds: Guild[] }) {
  const rest = useParams()['*'] ?? '';
  const [moved, setMoved] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    resolveGuildPath(path)
      .then((result) => current && setMoved(result.path))
      .catch(() => current && setMoved(null));
    return () => {
      current = false;
    };
  }, [path]);

  if (moved === undefined) return <Spinner />;
  if (moved && guilds.some((g) => g.path === moved)) {
    return <Navigate to={`/${moved}${rest ? `/${rest}` : ''}`} replace />;
  }
  return (
    <div className="card empty">
      <p>You are not in a guild at this address.</p>
      <Link className="btn btn-primary" to="/overview">
        Overview
      </Link>
    </div>
  );
}

function GuildRoutes({ guilds, setup, currentUser, onGuildsChanged }: Props) {
  const { version, region, realm, guildSlug } = useParams();
  const path = [version, region, realm, 'guilds', guildSlug].join('/');
  const guild = guilds.find((g) => g.path === path);

  // Opening a guild makes it the one `/` goes to next time.
  const guildId = guild?.id;
  useEffect(() => {
    if (guildId) rememberLastGuild(guildId);
  }, [guildId]);

  if (!guild) return <UnknownGuildAddress path={path} guilds={guilds} />;

  const timezone = setup.regions.find((r) => r.id === guild.region)?.timezone ?? 'UTC';
  const home = guildPath(guild);
  const officersOnly = (page: ReactNode) => (
    <RequireAccess allowed={guild.isOfficer} fallback={home}>
      {page}
    </RequireAccess>
  );

  return (
    <GuildFrame guild={guild} setup={setup}>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route index element={<HomePage guild={guild} timezone={timezone} />} />
          <Route path="edit" element={officersOnly(<HomeEditPage guild={guild} />)} />
          <Route path="roster" element={<RosterPage guild={guild} currentUser={currentUser} />} />
          <Route path="professions" element={<ProfessionsPage guild={guild} />} />
          <Route path="professions/import" element={<ProfessionsPage guild={guild} />} />
          <Route path="professions/:craftId" element={<ProfessionsPage guild={guild} />} />
          <Route path="professions/:craftId/crafters" element={<ProfessionsPage guild={guild} />} />
          {/* The raid audit is what "Audit" opens: it reads a night's log, which is the real
              question. The enchant audit, which scores the roster from the armory, is beside it.
              Everyone in the guild may open these: an Officer sees every raider, anyone else sees
              their own characters' rows, which is the API's doing and not the page's
              (assistant-api/src/audit/audit-viewer.ts). */}
          <Route path="audit" element={<RaidAuditPage guild={guild} />} />
          {/* One raid's report, with its own address: an upload lands on it, Trends links to it,
              and anyone can keep the link. "raids" rather than "audit/:auditId", which would
              have to be matched after the tabs below. */}
          <Route path="audit/raids/:auditId" element={<RaidReportPage guild={guild} />} />
          <Route path="audit/trends" element={<RaidTrendsPage guild={guild} />} />
          <Route path="audit/enchants" element={<EnchantAuditPage guild={guild} />} />
          {/* Everyone sees the public applications; what only Officers get is the API's doing. */}
          <Route
            path="applications"
            element={<ApplicationsPage guild={guild} timezone={timezone} />}
          />
          <Route
            path="roster/create"
            element={<CharacterEditorPage guild={guild} currentUser={currentUser} />}
          />
          <Route
            path="roster/edit/:characterId"
            element={<CharacterEditorPage guild={guild} currentUser={currentUser} />}
          />
          <Route
            path="roster/notes/:characterId"
            element={officersOnly(<OfficerNotePage guild={guild} timezone={timezone} />)}
          />
          <Route
            path="roster/armory"
            element={officersOnly(<ArmoryImportPage guild={guild} currentUser={currentUser} />)}
          />
          <Route
            path="posts"
            element={officersOnly(<PostsPage guild={guild} timezone={timezone} />)}
          />
          <Route
            path="posts/create"
            element={officersOnly(<PostEditorPage guild={guild} timezone={timezone} />)}
          />
          <Route
            path="posts/edit/:id"
            element={officersOnly(<PostEditorPage guild={guild} timezone={timezone} />)}
          />
          {/* Honeypots had a tab of their own: its old addresses lead to the plugins. */}
          <Route path="honeypots" element={<Navigate to={guildPath(guild, 'plugins')} replace />} />
          <Route
            path="honeypots/create"
            element={<Navigate to={guildPath(guild, 'plugins/create/honeypot')} replace />}
          />
          <Route path="honeypot" element={<Navigate to={guildPath(guild, 'plugins')} replace />} />
          <Route
            path="plugins"
            element={officersOnly(<PluginsPage guild={guild} timezone={timezone} />)}
          />
          <Route
            path="plugins/create/:kind"
            element={officersOnly(<PluginFormPage guild={guild} timezone={timezone} />)}
          />
          <Route
            path="plugins/edit/:id"
            element={officersOnly(<PluginFormPage guild={guild} timezone={timezone} />)}
          />
          {/* Roster Simulator: a plugin with its own data and pages, like Honeypot. */}
          <Route
            path="plugins/simulator/:id"
            element={officersOnly(<SimulatorPage guild={guild} />)}
          />
          <Route
            path="plugins/simulator/:id/edit"
            element={officersOnly(<SimulatorForm guild={guild} />)}
          />
          <Route
            path="officer-requests"
            element={officersOnly(<OfficerRequestsPage guild={guild} timezone={timezone} />)}
          />
          <Route
            path="officer-requests/:conversationId"
            element={officersOnly(<ConversationPage guild={guild} timezone={timezone} />)}
          />
          <Route path="signup/*" element={<SignupRoutes guild={guild} timezone={timezone} />} />
          <Route
            path="settings"
            element={
              <RequireAccess allowed={canConfigure(guild)} fallback={home}>
                <SettingsPage
                  guild={guild}
                  regions={setup.regions}
                  onGuildsChanged={onGuildsChanged}
                />
              </RequireAccess>
            }
          />
          <Route path="*" element={<Navigate to={home} replace />} />
        </Routes>
      </Suspense>
    </GuildFrame>
  );
}

/** The guild's name and details, its section links, and the page being shown. */
function GuildFrame({
  guild,
  setup,
  children,
}: {
  guild: Guild;
  setup: SetupInfo;
  children: ReactNode;
}) {
  const regionLabel = setup.regions.find((r) => r.id === guild.region)?.label ?? guild.region;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Problems the bot has with the guild: a count on Officer requests, only while there are some.
  const problems = useGuildProblems(guild).length;
  // The guild's sections this person sees: tabs, or (on a phone) a dropdown.
  const sections: { label: string; to: string; end?: boolean; count?: number }[] = [
    { label: 'Welcome', to: guildPath(guild), end: true },
    { label: 'Roster', to: guildPath(guild, 'roster') },
    { label: 'Professions', to: guildPath(guild, 'professions') },
    { label: 'Events', to: guildPath(guild, 'signup') },
    // Everyone has an audit tab: an Officer's is the guild's, anyone else's is their own characters'.
    { label: guild.isOfficer ? 'Audit' : 'My audit', to: guildPath(guild, 'audit') },
    { label: 'Applications', to: guildPath(guild, 'applications') },
    ...(guild.isOfficer
      ? [
          { label: 'Posts', to: guildPath(guild, 'posts') },
          { label: 'Plugins', to: guildPath(guild, 'plugins') },
          {
            label: 'Officer requests',
            to: guildPath(guild, 'officer-requests'),
            count: problems,
          },
        ]
      : []),
    ...(canConfigure(guild) ? [{ label: 'Settings', to: guildPath(guild, 'settings') }] : []),
  ];
  // The section open now: the longest one the address is in (Welcome only when exactly on it).
  const current =
    [...sections]
      .sort((a, b) => b.to.length - a.to.length)
      .find((s) =>
        s.end ? pathname === s.to : pathname === s.to || pathname.startsWith(`${s.to}/`),
      )?.to ?? '';

  return (
    <section className="card">
      {guild.bannerVersion !== null && (
        <img className="guild-banner" src={bannerUrl(guild)} alt={`${guild.name} banner`} />
      )}
      <div className="card-header">
        <div className="guild-identity">
          {/* The logo and the name lead back to the guild's Welcome page. */}
          <Link className="guild-identity-link" to={guildPath(guild)}>
            <GuildIcon guild={guild} />
          </Link>
          <div>
            <h2>
              <Link className="guild-identity-link" to={guildPath(guild)}>
                {guild.name}
              </Link>
            </h2>
            <div className="card-meta">
              {guild.realm} · {guild.faction === 'ALLIANCE' ? 'Alliance' : 'Horde'} ·{' '}
              {guild.gameVersion} · {regionLabel}
            </div>
          </div>
        </div>
      </div>

      <nav className="view-tabs guild-tabs" aria-label="Guild sections">
        {sections.map((section) => (
          <NavLink key={section.to} to={section.to} end={section.end}>
            {section.label}
            {section.count ? (
              <span
                className="tab-count"
                title={`${section.count} problem${section.count === 1 ? '' : 's'}`}
              >
                {section.count}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>
      {/* Phones: the same sections in a dropdown (CSS shows one or the other). */}
      <div className="view-tabs-select">
        <Select aria-label="Guild section" value={current} onChange={(v) => navigate(v)}>
          {current === '' && <option value="">Choose a section…</option>}
          {sections.map((section) => (
            <option key={section.to} value={section.to}>
              {section.label}
              {section.count ? ` (${section.count} problem${section.count === 1 ? '' : 's'})` : ''}
            </option>
          ))}
        </Select>
      </div>

      {children}
    </section>
  );
}
