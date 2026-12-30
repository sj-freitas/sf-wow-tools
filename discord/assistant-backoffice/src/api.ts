import type {
  AttributeColor,
  BioImage,
  PostAttachment,
  GuildAttribute,
  OfficerNote,
  Character,
  CharacterLogEntry,
  CharacterEquipment,
  CharacterProfile,
  OwnCharacters,
  OwnServer,
  PublicInfo,
  CharacterPatch,
  Conversation,
  ConversationsPage,
  Honeypot,
  HoneypotInput,
  PostInput,
  ArmoryCharacter,
  ArmoryGuildRoster,
  Reaction,
  ScheduledPost,
  ServerChannels,
  EligibleServers,
  Guild,
  GuildDetails,
  GuildHome,
  GuildRoleKey,
  LiveTagsData,
  LiveTagsPreview,
  NewCharacterInput,
  NewGuildInput,
  People,
  Player,
  PostsPage,
  Ranks,
  RoleOption,
  SetupInfo,
  User,
} from './types';

export class UnauthorizedError extends Error {}

/** Full-page navigation: the API redirects to Discord (no consent screen when already approved) and back. */
export const redirectToLogin = (): void => {
  rememberReturnPath();
  window.location.assign('/api/auth/login');
};

const RETURN_KEY = 'guildAssistant.returnTo';

/** Remembers the current page so that, after logging in, the user lands back on it. */
export function rememberReturnPath(): void {
  try {
    sessionStorage.setItem(RETURN_KEY, window.location.pathname + window.location.search);
  } catch {
    // Storage can be unavailable (private windows); the user just lands on the home page.
  }
}

/** The page remembered before login, once; null if there is none. */
export function takeReturnPath(): string | null {
  try {
    const path = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return path && path.startsWith('/') && !path.startsWith('//') ? path : null;
  } catch {
    return null;
  }
}

export async function request<T>(
  method: string,
  url: string,
  body?: unknown,
  { redirectOn401 = true }: { redirectOn401?: boolean } = {},
): Promise<T> {
  const response = await fetch(url, {
    method,
    // A FormData body (a file upload) sets its own content type.
    headers:
      body === undefined || body instanceof FormData
        ? undefined
        : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });

  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { message?: string } | null;
    const message = detail?.message ?? `${method} ${url} failed with status ${response.status}`;
    if (response.status === 401) {
      // Session or Discord authorization expired: send the user through login again.
      if (redirectOn401) {
        redirectToLogin();
      }
      throw new UnauthorizedError(message);
    }
    throw new Error(message);
  }

  // Some endpoints answer with no body (204, or 201 for creates), which json() can't parse.
  const text = await response.text();
  return (text === '' ? undefined : JSON.parse(text)) as T;
}

/** For the public pages: no login needed. */
export const fetchPublicInfo = (): Promise<PublicInfo> =>
  request('GET', '/api/public/info', undefined, { redirectOn401: false });

export const fetchPlayers = (guildId: string): Promise<Player[]> =>
  request('GET', `/api/guilds/${guildId}/players`);

export const bannerUrl = (guild: { id: string; bannerVersion: number | null }): string =>
  `/api/guilds/${guild.id}/banner?v=${guild.bannerVersion ?? 0}`;

/** Uploads the image itself as the request body. */
export async function uploadBanner(guildId: string, file: File): Promise<void> {
  const response = await fetch(`/api/guilds/${guildId}/banner`, {
    method: 'PUT',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  });
  if (response.status === 401) {
    redirectToLogin();
    throw new UnauthorizedError('Not logged in');
  }
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(detail?.message ?? `Upload failed with status ${response.status}`);
  }
}

export const removeBanner = (guildId: string): Promise<void> =>
  request('DELETE', `/api/guilds/${guildId}/banner`);

export const fetchGuilds = (): Promise<Guild[]> => request('GET', '/api/guilds');

export const fetchSetupInfo = (): Promise<SetupInfo> => request('GET', '/api/guilds/setup-info');

/** Asks the API to re-read the user's Discord servers and roles (rate limited server side). */
export const syncDiscord = (): Promise<void> => request('POST', '/api/guilds/sync');

export const fetchRanks = (guildId: string): Promise<Ranks> =>
  request('GET', `/api/guilds/${guildId}/ranks`);

export const fetchEligibleServers = (): Promise<EligibleServers> =>
  request('GET', '/api/guilds/eligible-servers');

export const refreshPlayerNames = (guildId: string): Promise<{ updated: number }> =>
  request('POST', `/api/guilds/${guildId}/players/refresh-names`);

export const createGuild = (input: NewGuildInput): Promise<Guild> =>
  request('POST', '/api/guilds', input);

export const removeGuildServer = (guildId: string, discordServerId: string): Promise<void> =>
  request('DELETE', `/api/guilds/${guildId}/servers/${discordServerId}`);

export const updateGuild = (guildId: string, details: GuildDetails): Promise<void> =>
  request('PATCH', `/api/guilds/${guildId}`, details);

export const deleteGuild = (guildId: string): Promise<void> =>
  request('DELETE', `/api/guilds/${guildId}`);

export const addGuildServer = (guildId: string, discordServerId: string): Promise<void> =>
  request('POST', `/api/guilds/${guildId}/servers`, { discordServerId });

export const setMainServer = (guildId: string, discordServerId: string): Promise<void> =>
  request('PUT', `/api/guilds/${guildId}/main-server`, { discordServerId });

export const fetchRoleOptions = (guildId: string): Promise<RoleOption[]> =>
  request('GET', `/api/guilds/${guildId}/role-options`);

export const setRoleMapping = (
  guildId: string,
  guildRole: GuildRoleKey,
  roleId: string | null,
): Promise<void> => request('PUT', `/api/guilds/${guildId}/role-mappings/${guildRole}`, { roleId });

export const setOfficerRole = (guildId: string, roleId: string | null): Promise<void> =>
  request('PUT', `/api/guilds/${guildId}/officer-role`, { roleId });

/** What a post's `{{roster …}}` and `{{reactions …}}` tags can use, for the editor's Try it. */
export const fetchLiveTagsData = (guildId: string): Promise<LiveTagsData> =>
  request('GET', `/api/guilds/${guildId}/live-tags`);

/** That text with its tags filled in. Saves and posts nothing. */
export const previewLiveTags = (guildId: string, content: string): Promise<LiveTagsPreview> =>
  request('POST', `/api/guilds/${guildId}/live-tags/preview`, { content });

export const fetchPeople = (guildId: string): Promise<People> =>
  request('GET', `/api/guilds/${guildId}/people`);

export const createCharacter = (guildId: string, input: NewCharacterInput): Promise<void> =>
  request('POST', `/api/guilds/${guildId}/characters`, input);

/** The guild's unclaimed characters: on the roster, no one has said they play them yet. */
export const fetchUnclaimedCharacters = (guildId: string): Promise<Character[]> =>
  request('GET', `/api/guilds/${guildId}/players/unclaimed`);

/** "This is mine": an unclaimed character of the guild's roster becomes the user's. */
export const claimCharacter = (guildId: string, characterId: string): Promise<void> =>
  request('POST', `/api/guilds/${guildId}/characters/${characterId}/claim`);

/** The caller's (or, for an Officer asking about someone else, that member's) characters already
 * on this guild's server and faction, not yet in it — offered as "migrate" instead of creating. */
export const fetchMigratableCharacters = (
  guildId: string,
  discordUserId?: string,
): Promise<Character[]> =>
  request(
    'GET',
    `/api/guilds/${guildId}/characters/migratable${discordUserId ? `?discordUserId=${encodeURIComponent(discordUserId)}` : ''}`,
  );

export const migrateCharacter = (guildId: string, characterId: string): Promise<void> =>
  request('POST', `/api/guilds/${guildId}/characters/${characterId}/migrate`);

export const updateCharacter = (
  guildId: string,
  id: string,
  patch: CharacterPatch,
): Promise<void> => request('PATCH', `/api/guilds/${guildId}/characters/${id}`, patch);

export const deleteCharacter = (guildId: string, id: string): Promise<void> =>
  request('DELETE', `/api/guilds/${guildId}/characters/${id}`);

/** Your characters on a server (`/<version>/<region>/<server>/characters`). */
export const fetchOwnCharacters = (
  gameVersion: string,
  region: string,
  realm: string,
): Promise<OwnCharacters> =>
  request(
    'GET',
    `/api/game/${encodeURIComponent(gameVersion)}/${encodeURIComponent(region)}/${encodeURIComponent(realm)}/characters`,
  );

/** All your characters, on every server, by server (`/characters`). */
export const fetchAllOwnCharacters = (): Promise<OwnServer[]> =>
  request('GET', '/api/characters/mine');

/** A character's own page (guild-agnostic: by its server, not any one guild). */
export const fetchCharacterProfile = (
  gameVersion: string,
  region: string,
  realm: string,
  namePath: string,
): Promise<CharacterProfile> =>
  request(
    'GET',
    `/api/game/${encodeURIComponent(gameVersion)}/${encodeURIComponent(region)}/${encodeURIComponent(realm)}/characters/${encodeURIComponent(namePath)}`,
  );

export const updateCharacterBio = (
  characterId: string,
  patch: { bio?: string; bioVisible?: boolean },
): Promise<void> => request('PATCH', `/api/characters/${characterId}/bio`, patch);

/** Uploads an image for a character's bio; returns its id. */
export function uploadBioImage(characterId: string, file: File): Promise<BioImage> {
  const form = new FormData();
  form.append('image', file);
  return request('POST', `/api/characters/${characterId}/bio/images`, form);
}

export const deleteBioImage = (characterId: string, imageId: string): Promise<void> =>
  request('DELETE', `/api/characters/${characterId}/bio/images/${imageId}`);

export const bioImageUrl = (imageId: string): string => `/api/characters/bio/images/${imageId}`;

/** What a character is wearing, from Blizzard's armory (anyone may ask, logged in or not). */
export const fetchCharacterEquipment = (characterId: string): Promise<CharacterEquipment> =>
  request('GET', `/api/characters/${characterId}/equipment`, undefined, { redirectOn401: false });

export const fetchOfficerRequests = (
  guildId: string,
  options: { query?: string; page?: number } = {},
): Promise<ConversationsPage> => {
  const params = new URLSearchParams();
  if (options.query) params.set('query', options.query);
  if (options.page && options.page > 1) params.set('page', String(options.page));
  const search = params.toString();
  return request('GET', `/api/guilds/${guildId}/officer-requests${search ? `?${search}` : ''}`);
};

export const fetchOfficerRequest = (guildId: string, publicId: string): Promise<Conversation> =>
  request('GET', `/api/guilds/${guildId}/officer-requests/${publicId}`);

/** Sends an officer's reply; `dmDelivered` is false when the member could not be reached by DM. */
export const replyToOfficerRequest = (
  guildId: string,
  publicId: number,
  message: string,
  image?: File,
): Promise<{ dmDelivered: boolean }> => {
  const url = `/api/guilds/${guildId}/officer-requests/${publicId}/replies`;
  if (!image) return request('POST', url, { message });
  const form = new FormData();
  form.append('message', message);
  form.append('image', image);
  return request('POST', url, form);
};

export const officerMessageImageUrl = (guildId: string, publicId: number, messageId: string) =>
  `/api/guilds/${guildId}/officer-requests/${publicId}/messages/${messageId}/image`;

/** A locked conversation takes no more messages, from members or officers. */
export const setOfficerRequestLocked = (
  guildId: string,
  publicId: number,
  locked: boolean,
): Promise<void> =>
  request('PUT', `/api/guilds/${guildId}/officer-requests/${publicId}/lock`, { locked });

/** Removes the conversation and its messages in the request channel (not the members' DMs). */
export const deleteOfficerRequest = (
  guildId: string,
  publicId: number,
): Promise<{ notDeleted: number }> =>
  request('DELETE', `/api/guilds/${guildId}/officer-requests/${publicId}`);

/** `null` clears the channel. */
export const setOfficerRequestChannel = (
  guildId: string,
  target: { serverId: string; channelId: string } | null,
): Promise<void> =>
  request('PUT', `/api/guilds/${guildId}/officer-request-channel`, target ?? { channelId: null });

export const fetchHome = (guildId: string): Promise<GuildHome> =>
  request('GET', `/api/guilds/${guildId}/home`);

/** An empty text removes the welcome post. */
export const saveHome = (guildId: string, markdown: string): Promise<GuildHome> =>
  request('PUT', `/api/guilds/${guildId}/home`, { markdown });

export const fetchTask = (id: string): Promise<ScheduledPost> => request('GET', `/api/tasks/${id}`);

export const fetchTasks = (
  guildId: string,
  options: { query?: string; page?: number } = {},
): Promise<PostsPage> => {
  const params = new URLSearchParams();
  if (options.query) params.set('query', options.query);
  if (options.page && options.page > 1) params.set('page', String(options.page));
  const search = params.toString();
  return request('GET', `/api/guilds/${guildId}/tasks${search ? `?${search}` : ''}`);
};

/** Something the bot can't do for the guild right now, and how to fix it (Guild-Assistants, Officers). */
export interface GuildProblem {
  id: string;
  source: 'POST' | 'PLUGIN' | 'EVENT' | 'HONEYPOT' | 'APPLICATION';
  sourceId: string;
  label: string;
  channelId: string | null;
  detail: string;
  since: string;
}

export const fetchProblems = (guildId: string): Promise<GuildProblem[]> =>
  request('GET', `/api/guilds/${guildId}/problems`);

/** Officers: marks a problem solved (it comes back, with a new notice, if the task fails again). */
export const resolveProblem = (guildId: string, problemId: string): Promise<void> =>
  request('POST', `/api/guilds/${guildId}/problems/${problemId}/resolve`);

/** What a channel is used for: what the bot needs there (the API's channel-permissions.ts). */
/** `listen`: see its messages; `answer`: see them and reply to them (a profession listener). */
export type ChannelUse =
  | 'post'
  | 'cleanup'
  | 'recurring'
  | 'honeypot'
  | 'listen'
  | 'answer'
  /** `application-forum`: public applications' posts; `application`: private ones' threads. */
  | 'application-forum'
  | 'application';

/** What the bot lacks in a channel for what it'll do there; `null` when it can't be told. */
export const checkChannel = (
  guildId: string,
  channelId: string,
  use: ChannelUse,
): Promise<{ missing: string[] | null }> =>
  request(
    'GET',
    `/api/guilds/${guildId}/channel-check?channelId=${encodeURIComponent(channelId)}&use=${use}`,
  );

/** The guild's text channels, or its forum ones. */
export type ChannelKind = 'text' | 'forum';

export const fetchChannels = (
  guildId: string,
  kind: ChannelKind = 'text',
): Promise<ServerChannels[]> =>
  request('GET', `/api/guilds/${guildId}/channels${kind === 'forum' ? '?kind=forum' : ''}`);

export const createTask = (guildId: string, input: PostInput): Promise<ScheduledPost> =>
  request('POST', `/api/guilds/${guildId}/tasks`, input);

export const updateTask = (id: string, input: Partial<PostInput>): Promise<ScheduledPost> =>
  request('PATCH', `/api/tasks/${id}`, input);

export const deleteTask = (id: string): Promise<void> => request('DELETE', `/api/tasks/${id}`);

/** Removes the message from Discord. The task stays and can be posted again. */
export const deletePostMessage = (id: string): Promise<void> =>
  request('POST', `/api/tasks/${id}/delete-post`);

export const runTaskNow = (id: string): Promise<void> =>
  request('POST', `/api/tasks/${id}/run-now`);

/** Who reacted with one emoji (the bot left out). */
export const fetchReactionUsers = (
  id: string,
  emoji: string,
  part = 1,
): Promise<{ id: string; name: string }[]> =>
  request(
    'GET',
    `/api/tasks/${id}/reactions/users?emoji=${encodeURIComponent(emoji)}&part=${part}`,
  );

export const fetchTaskReactions = (id: string, part = 1): Promise<Reaction[]> =>
  request('GET', `/api/tasks/${id}/reactions?part=${part}`);

/** A character from the guild's version's armory, by name and last name. Fails with a readable message. */
export const fetchArmoryCharacter = (
  guildId: string,
  name: string,
  lastName: string,
): Promise<ArmoryCharacter> =>
  request(
    'GET',
    `/api/guilds/${guildId}/armory/character?name=${encodeURIComponent(name)}&lastName=${encodeURIComponent(lastName)}`,
  );

/**
 * The guild's members in its version's armory, each with the character we have by that name
 * (Officers). `name`: the guild's name in the game, when it differs from its name here.
 */
export const fetchArmoryGuild = (guildId: string, name: string): Promise<ArmoryGuildRoster> =>
  request('GET', `/api/guilds/${guildId}/armory/guild?name=${encodeURIComponent(name)}`);

/** Uploads an image for a message of a post; returns its id. */
export function uploadPostImage(guildId: string, file: File): Promise<{ id: string }> {
  const form = new FormData();
  form.append('image', file);
  return request('POST', `/api/guilds/${guildId}/post-images`, form);
}

/** What the listed uploads are: an image, or a file with its name. */
export const fetchPostAttachments = (
  guildId: string,
  ids: readonly string[],
): Promise<PostAttachment[]> =>
  request('GET', `/api/guilds/${guildId}/post-images?ids=${ids.join(',')}`);

export const postImageUrl = (guildId: string, imageId: string): string =>
  `/api/guilds/${guildId}/post-images/${imageId}`;

export const fetchHoneypots = (guildId: string): Promise<Honeypot[]> =>
  request('GET', `/api/guilds/${guildId}/honeypots`);

export const createHoneypot = (guildId: string, input: HoneypotInput): Promise<Honeypot> =>
  request('POST', `/api/guilds/${guildId}/honeypots`, input);

export const updateHoneypot = (
  id: string,
  input: { name?: string; enabled?: boolean; testMode?: boolean; confirmLive?: boolean },
): Promise<Honeypot> => request('PATCH', `/api/honeypots/${id}`, input);

export const deleteHoneypot = (id: string): Promise<void> =>
  request('DELETE', `/api/honeypots/${id}`);

/** A guild's address now, for an old address of it (from before a rename); null otherwise. */
export const resolveGuildPath = (path: string): Promise<{ path: string | null }> =>
  request('GET', `/api/guilds/resolve-path?path=${encodeURIComponent(path)}`);

/** Returns the logged-in user, or null when there's no valid session. */
export async function fetchCurrentUser(): Promise<User | null> {
  try {
    return await request<User>('GET', '/api/auth/me', undefined, { redirectOn401: false });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return null;
    }
    throw error;
  }
}

export async function logout(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' });
}

// ---- Officers' private notes about characters ----

/** Ids of the guild's characters that have an Officer note (Officers only). */
export const fetchCharacterNoteIds = (guildId: string): Promise<{ characterIds: string[] }> =>
  request('GET', `/api/guilds/${guildId}/character-notes`);

export const fetchOfficerNote = (guildId: string, characterId: string): Promise<OfficerNote> =>
  request('GET', `/api/guilds/${guildId}/characters/${characterId}/note`);

/** What people changed about a character in the guild, the latest first (Officers). */
export const fetchCharacterLog = (
  guildId: string,
  characterId: string,
): Promise<{ entries: CharacterLogEntry[] }> =>
  request('GET', `/api/guilds/${guildId}/characters/${characterId}/log`);

export const saveOfficerNote = (
  guildId: string,
  characterId: string,
  markdown: string,
): Promise<void> =>
  request('PUT', `/api/guilds/${guildId}/characters/${characterId}/note`, { markdown });

export function uploadOfficerNoteImage(
  guildId: string,
  characterId: string,
  file: File,
): Promise<BioImage> {
  const form = new FormData();
  form.append('image', file);
  return request('POST', `/api/guilds/${guildId}/characters/${characterId}/note/images`, form);
}

export const deleteOfficerNoteImage = (
  guildId: string,
  characterId: string,
  imageId: string,
): Promise<void> =>
  request('DELETE', `/api/guilds/${guildId}/characters/${characterId}/note/images/${imageId}`);

export const officerNoteImageUrl = (guildId: string, imageId: string): string =>
  `/api/guilds/${guildId}/character-notes/images/${imageId}`;

// ---- guild attributes (labels Officers give characters) ----

export const fetchAttributes = (guildId: string): Promise<GuildAttribute[]> =>
  request('GET', `/api/guilds/${guildId}/attributes`);

export const createAttribute = (
  guildId: string,
  input: { name: string; color: AttributeColor; hidden: boolean; givenOnJoin: boolean },
): Promise<void> => request('POST', `/api/guilds/${guildId}/attributes`, input);

export const updateAttribute = (
  guildId: string,
  attributeId: string,
  input: { name?: string; color?: AttributeColor; hidden?: boolean; givenOnJoin?: boolean },
): Promise<void> => request('PATCH', `/api/guilds/${guildId}/attributes/${attributeId}`, input);

export const deleteAttribute = (guildId: string, attributeId: string): Promise<void> =>
  request('DELETE', `/api/guilds/${guildId}/attributes/${attributeId}`);

/** Exactly which attributes the character has from now on. */
export const setCharacterAttributes = (
  guildId: string,
  characterId: string,
  attributeIds: string[],
): Promise<void> =>
  request('PUT', `/api/guilds/${guildId}/characters/${characterId}/attributes`, { attributeIds });
