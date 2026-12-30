export type Faction = 'ALLIANCE' | 'HORDE';
export type Role = 'HEALER' | 'TANK' | 'MELEE_DPS' | 'RANGED_DPS';

export interface Character {
  id: string;
  class: string;
  /** Empty when unknown (added before this was collected, or from Discord). */
  race: string;
  /**
   * The roles it plays in the guild whose roster this is: the ones that guild gave it, or the
   * character's own when it has given none. They belong to the guild, not the character, the same
   * way `mainSpec` does.
   */
  roles: Role[];
  /**
   * The one of `roles` it mainly plays in the guild whose roster this is; null when no one has
   * said. It belongs to the guild, not the character: the same character can be this guild's tank
   * and another's healer.
   */
  mainSpec: Role | null;
  /**
   * Its player proved on Battle.net that it is theirs, so only they change what it is: its name,
   * class, race and level. Its roles and main spec in the guild stay the guild's.
   */
  verified: boolean;
  firstName: string;
  lastName: string;
  level: number;
}

export interface BioImage {
  id: string;
  contentType: string;
}

/**
 * A character's own page, guild-agnostic (the same one regardless of which guild it is in, or
 * none), as fetched for one viewer: only its own player (`isOwner`) can ever write the bio, and
 * `bio`/`images` are only there when they may see it (the owner, or `bioVisible` is set).
 * `bioSupported` is false when its server isn't a roleplay one ('RP', 'RP-PVP') — the bio section (and
 * `bioVisible`/`bio`/`images`) don't apply at all then, rather than being merely hidden.
 */
/** One of your characters on a server (the API's OwnCharacter), for your characters page. */
export interface OwnCharacter {
  characterId: string;
  name: string;
  /** Its page's address part: `Name` or `Name-Lastname`. */
  namePath: string;
  class: string;
  race: string;
  level: number;
  roles: string[];
  /** The guilds it is in; `path` is the guild's address (`forever/eu/rp/guilds/relic-hunters`). */
  guilds: { name: string; path: string }[];
  hasBio: boolean;
  bioVisible: boolean;
  /** Its player proved on Battle.net that it is theirs (else it offers Verify with Battle.net). */
  verified: boolean;
}

export interface OwnCharacters {
  /** Whether the server offers bios (RP servers). */
  bioSupported: boolean;
  characters: OwnCharacter[];
}

/** One of your servers with your characters on it (`/characters`): as stored, "Forever". */
export interface OwnServer extends OwnCharacters {
  gameVersion: string;
  region: string;
  realm: string;
}

export interface CharacterProfile {
  characterId: string;
  name: string;
  class: string;
  race: string;
  level: number;
  roles: string[];
  isOwner: boolean;
  /** Verified by its player on Battle.net (then only they edit or move it); else just claimed. */
  verified: boolean;
  /** Its page in Blizzard's armory (built by the API); null when its version has no armory. */
  armoryLink: string | null;
  /** Its page on Warcraft Logs (built by the API); null when its version has no logs site. */
  logsLink: string | null;
  bioSupported: boolean;
  bioVisible: boolean;
  bio: string | null;
  images: BioImage[];
  /** The guilds it is in; `path` is the guild's address (`forever/eu/rp/guilds/relic-hunters`). */
  guilds: {
    name: string;
    path: string;
    /** Its main Discord server, whose picture is the guild's logo. */
    servers: Pick<GuildServer, 'discordId' | 'icon' | 'isMain'>[];
  }[];
  /** Someone has said they play it (on the roster, or by verifying it). */
  claimed: boolean;
  /**
   * Who plays it: their Discord account (name null until the bot has seen them). Only for its own
   * player and for someone in a guild with them; null otherwise, and when unclaimed.
   */
  player: { discordUserId: string; name: string | null } | null;
  /** That player's other characters, on any server, by name. Empty when logged out. */
  otherCharacters: {
    name: string;
    namePath: string;
    class: string;
    level: number;
    gameVersion: string;
    region: string;
    realm: string;
  }[];
}

/** A tooltip line's colour, as in the game (see the API's `armory-equipment.ts`). */
export type TooltipTone =
  | 'white'
  | 'green'
  | 'gold'
  | 'gray'
  | 'set'
  | 'set-missing'
  | 'transmog'
  | 'flavor'
  | 'red'
  | 'reagent';

/** A tooltip's line: an empty `text` is a gap, `right` is right-aligned. */
export interface TooltipLine {
  text: string;
  right?: string;
  tone?: TooltipTone;
}

/** An item a character is wearing, with its tooltip as Blizzard's armory writes it. */
export interface EquippedItem {
  /** `HEAD`, `FINGER_1`, `MAIN_HAND`, `AMMO`… */
  slot: string;
  slotName: string;
  /** `SHIELD`, `TWOHWEAPON`…; null when the armory gave none. */
  inventoryType: string | null;
  id: number;
  name: string;
  /** `poor`, `common`, `uncommon`, `rare`, `epic`, `legendary`, `artifact` or `heirloom`. */
  quality: string;
  /** Its permanent enchantment ("Crusader"); null without one. */
  enchant: string | null;
  /** The tooltip after the name. */
  lines: TooltipLine[];
  icon: string | null;
  /** The item on Wowhead. */
  link: string;
}

/** One of a character's stats, as its character sheet writes it, with its tooltip. */
export interface CharacterStat {
  key: string;
  name: string;
  value: string;
  /** `up`: raised by gear or effects; `down`: lowered; `good`: a cap met. */
  tone?: 'up' | 'down' | 'good';
  lines: TooltipLine[];
}

/** A group of the character sheet (General, Attributes… Avoidance, Resistances). */
export interface CharacterStatGroup {
  key: string;
  name: string;
  /** A short note beside its name ("vs a level 63 boss"). */
  note?: string;
  stats: CharacterStat[];
}

/**
 * `no-armory`: its version has no armory; `not-found`: the armory doesn't know the character.
 * `stats` is null when the armory gave the gear but not the stats.
 */
/**
 * One of a character's specs, with the gear it was last seen wearing in it: a tab on its page. The
 * API keeps a dated snapshot of a character's gear every time it reads the armory, so a character
 * that tanked last month and heals now has one of each.
 */
export interface CharacterSpecGear {
  /** The spec as the game names it ("Protection"); null when the armory gave no talents. */
  spec: string | null;
  role: Role | null;
  /** The spec was assumed rather than read from talents. */
  guessed: boolean;
  items: EquippedItem[];
  stats: CharacterStatGroup[] | null;
  /** When this gear was first seen in this spec, and when it was last confirmed still worn. */
  takenAt: string;
  lastSeenAt: string;
}

export type CharacterEquipment =
  | {
      status: 'ok';
      /** One per spec the character has been seen in, newest first: the first is what it wears now. */
      specs: CharacterSpecGear[];
      /** Its pictures in the original (SD) models: portrait and whole body; null when none. */
      media: { portrait: string | null; render: string | null };
    }
  | { status: 'not-found' }
  | { status: 'no-armory' };

export interface Player {
  id: string;
  discordUserId: string;
  discordUsername: string | null;
  discordDisplayName: string | null;
  characters: Character[];
}

export interface User {
  id: string;
  discordId: string;
  username: string;
  /** The Discord display name (the username when the account has none). */
  displayName: string;
  avatar: string | null;
}

export interface Guild {
  id: string;
  /** The guild's address: `<version>/<region>/<server>/<guild-name>`. */
  path: string;
  name: string;
  realm: string;
  faction: Faction;
  gameVersion: string;
  region: string;
  servers: GuildServer[];
  /** Changes with the banner image; null when the guild has no banner. */
  bannerVersion: number | null;
  /** Where members' messages to the officers are posted; null until set. */
  officerRequestChannel: { serverId: string; channelId: string } | null;
  /** Role in the main server whose holders manage the guild's characters and settings. */
  officerRole: { id: string; name: string } | null;
  /** Optional roles in the main server standing for Raider and Social, for roster setup. */
  roleMappings: Record<GuildRoleKey, { id: string; name: string } | null>;
  /** Holds the admin role in all servers: configures the guild (details, servers, Officer role). */
  isAdmin: boolean;
  /** Holds the Officer role in the main server: manages every player's characters. */
  isOfficer: boolean;
}

export type GuildRoleKey = 'RAIDER' | 'SOCIAL';

/** The guild's optional welcome post. */
export interface GuildHome {
  /** Markdown, or null when none has been written. */
  markdown: string | null;
  updatedAt: string | null;
  /** Username of the Officer who last edited it. */
  updatedBy: string | null;
}

/** Discord user id -> ranks (Officer, Raider, Social) they hold as Discord roles. */
export type Ranks = Record<string, string[]>;

export interface GuildServer {
  discordId: string;
  name: string;
  /** Discord icon hash; null when the server has none. */
  icon: string | null;
  isMain: boolean;
}

export interface GuildDetails {
  name: string;
  realm: string;
  faction: Faction;
  gameVersion: string;
  region: string;
}

export interface RoleOption {
  id: string;
  name: string;
}

export interface People {
  /** `known`: Discord refused to list server members, so only registered players. */
  source: 'servers' | 'known';
  people: Person[];
}

export interface Person {
  discordUserId: string;
  username: string | null;
  displayName: string | null;
  characterNames: string[];
}

export interface EligibleServers {
  /** `icon`: Discord's icon hash (the server's picture); null when it has none. */
  servers: { discordId: string; name: string; icon: string | null }[];
}

export interface Region {
  id: string;
  label: string;
  /** IANA timezone the guild's schedules run in. */
  timezone: string;
}

export interface SetupInfo {
  adminRoleName: string;
  botInviteUrl: string;
  regions: Region[];
  /** The versions of the game the API knows (src/game/<version>/config.ts). */
  games: GameConfig[];
  /** Blizzard's armory, for "Load from armory" in the character form; null when it is not set up. */
  armoryTest: { description: string } | null;
}

/** A character as the armory describes it. */
export interface ArmoryCharacter {
  name: string;
  class: string;
  race: string;
  level: number;
  faction: string;
  realm: string;
  /** EXPERIMENTAL: its specs and roles, worked out from its talents (the API's spec-roles.ts). */
  specs: {
    main: ArmorySpec | null;
    secondary: ArmorySpec | null;
    /** The roles to fill in: the main spec's, then the secondary's if it differs. */
    roles: Role[];
  };
}

/** A member of the guild in its version's armory ("Import from armory", Officers). */
export interface ArmoryGuildMember {
  name: string;
  /** Empty for a version without last names. */
  lastName: string;
  level: number;
  /** Empty when the armory gave one its game data doesn't name. */
  class: string;
  race: string;
  faction: string;
  /** Its rank in the guild in the game: 0 is the Guild Master (the armory has no rank names). */
  rank: number;
  /** The character we have by that name on the guild's server: on the roster, or known (another
   *  guild's, or none) and addable to it; null when there is none. */
  character: {
    id: string;
    inGuild: boolean;
    /** Null: unclaimed (added without knowing who plays it). */
    player: { discordUserId: string; username: string | null; displayName: string | null } | null;
  } | null;
}

export interface ArmoryGuildRoster {
  /** The guild's name and faction as the armory has them. */
  name: string;
  faction: string;
  /** By rank (the Guild Master first), then name. */
  members: ArmoryGuildMember[];
}

/** A spec worked out from the armory: from a talent tree, or `guessed` (the class's first). */
export interface ArmorySpec {
  spec: string;
  role: Role;
  talentTree: string | null;
  points: number | null;
  guessed: boolean;
}

/** A specialization of a class (still being defined). */
export interface SpecializationConfig {
  roles: string[];
  raidBuffs?: string[];
  groupBuffs?: string[];
}

/** The schools a raid can want resistance to (the API's `RESISTANCE_SCHOOLS`). */
export type ResistanceSchool = 'fire' | 'frost' | 'shadow' | 'nature' | 'arcane';

/** One of a version's raids (the API's `game-config.ts`). */
export interface RaidConfig {
  /** "Hyjal Summit". */
  name: string;
  /** Other ways people write it: "Hyjal". */
  aliases?: string[];
  /** The schools its bosses deal enough of to want resistance, the most first. */
  resistances?: ResistanceSchool[];
  /** What Autosort assigns for the whole raid: base scripts by name, with their options. */
  assignments?: RaidScriptUse[];
  /** Its bosses, each with what Autosort assigns for it (the API runs the scripts). */
  bosses?: { name: string; assignments?: RaidScriptUse[] }[];
}

/** Who does a job in a raid: a class ("Mage"), or a class signed up as a role. */
export type RaidWho = string | { class: string; role: Role };

/** A base script a raid's config uses (the API's `raid-scripts/scripts.ts`), with its options. */
export interface RaidScriptUse {
  script: string;
  title?: string;
  [option: string]: unknown;
}

/** One version of the game, as the API sends it: what the guild and character forms render from. */
export interface GameConfig {
  gameVersion: string;
  /** Characters have a last name (`Name-Lastname`, 2+ letters each). Left out: no last names. */
  requiresLastName?: boolean;
  /** Link template of a character's armory page (`{name}`, `{lastName}`, `{region}`, `{server}`). */
  armoryLink?: string;
  /** The armory doesn't exist yet (`armoryLink` is a stand-in): no link to it is offered. */
  armoryPending?: boolean;
  /** Link template of a character's Warcraft Logs page (`{region}`, `{ruleset}`, `{fullName}`). */
  logsLink?: string;
  /** Battle.net namespace of its characters: set when "Load from armory" works for the version. */
  armoryNamespace?: string;
  /**
   * The paladin blessings this version has, in the order the raid setup's Pally Power config offers
   * them (`signup/blessings.ts`). Left out means all of them; Forever has only three.
   */
  paladinBlessings?: string[];
  /** Its raids, so an event's free-text location can be read as one (`signup/raids.ts`). */
  raids?: RaidConfig[];
  /**
   * Who removes each kind of debuff (curse, poison, disease, magic), best first: a class, or a
   * class as a role (a Boomkin: Druid as RANGED_DPS). The API's raid scripts use it.
   */
  cures?: Partial<Record<'curse' | 'poison' | 'disease' | 'magic', RaidWho[]>>;
  /** A kind of debuff a totem removes for its group (Forever: Poison Cleansing Totem). */
  cureTotems?: Partial<
    Record<'curse' | 'poison' | 'disease' | 'magic', { class: string; totem: string }>
  >;
  /** Who interrupts, best first. */
  interrupts?: RaidWho[];
  /**
   * Servers a guild can be on, per region id, each with the rule set it enforces (several servers
   * can share one, e.g. `'Normal'`); a region that is missing is not available.
   */
  allowedServers: Record<string, Record<string, { ruleSet: string }>>;
  /**
   * Every class, by name, with its colour (`#RRGGBB`). Sign-ups show the class's icon (served by
   * the API) or, without one, a dot in this colour, instead of the class name.
   */
  classes: Record<
    string,
    { color?: string; specializations: Record<string, SpecializationConfig> }
  >;
  /** By name ("Alliance", "Horde"), each with its races and the classes they can be. */
  factions: Record<string, { races: Record<string, { classes: string[] }> }>;
}

export interface NewGuildInput extends GuildDetails {
  discordServerIds: string[];
  mainServerId: string;
}

export const ROLE_LABELS: Record<Role, string> = {
  TANK: 'Tank',
  HEALER: 'Healer',
  MELEE_DPS: 'Melee DPS',
  RANGED_DPS: 'Ranged DPS',
};

export interface CharacterPatch {
  /** `Name` or `Name-Lastname`. */
  name?: string;
  class?: string;
  /** Empty means unknown. */
  race?: string;
  /**
   * The roles it plays in THIS guild. They are written to this guild's roster place, so another
   * guild that has set its own keeps them; the character's own follow along, which is what a guild
   * that has never set any plays it as.
   */
  roles?: Role[];
  level?: number;
  /**
   * The spec it mainly plays in THIS guild (one of its roles here), null for none. Left out, the
   * guild keeps the one it had; a role it stops playing here is cleared either way.
   */
  mainSpec?: Role | null;
  /** Officers only: move the character to another Discord user of the guild; null: unclaimed. */
  discordUserId?: string | null;
}

export interface NewCharacterInput {
  /** Officers only: add for someone else. Omitted = the logged-in user. */
  discordUserId?: string;
  /** Officers only: add it with no player (unclaimed), for a guild member whose Discord user isn't known. */
  unclaimed?: boolean;
  /** `Name` or `Name-Lastname`. */
  name: string;
  class: string;
  /** Empty means unknown. */
  race: string;
  roles: Role[];
  level?: number;
}

// ---- scheduled tasks and honeypots ----

export type TaskRunStatus = 'SUCCESS' | 'FAILED' | 'MISSED';

export interface ScheduledPost {
  id: string;
  name: string;
  type: 'POST';
  enabled: boolean;
  /** Live updates: its live tags and reaction counts are kept up to date (off: frozen). */
  tracked: boolean;
  schedule: {
    /** When the post goes out. */
    runAt: string | null;
    /** For datetime-local inputs: the same moment in the guild's timezone. */
    runAtLocal: string | null;
    description: string;
  };
  timezone: string;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: TaskRunStatus | null;
  lastError: string | null;
  post: {
    serverId: string;
    channelId: string;
    /** The messages of the post, in the order they are sent. */
    parts: PostPart[];
    /** Some message of the post is in Discord. */
    live: boolean;
    /** Every message of the post is in Discord. */
    complete: boolean;
    /** It was in Discord and every message was deleted. */
    wasDeleted: boolean;
  };
}

/** One message of a post. */
export interface PostPart {
  id: string;
  content: string;
  seedReactions: string[];
  /** Whether Discord shows link previews under the message. */
  embedLinks: boolean;
  /** Seconds waited after the previous message before this one is sent. */
  delaySeconds: number;
  /** Uploaded images and files shown under the text (see `postImageUrl`). */
  imageIds: string[];
  /** The message in Discord; null when it is not there. */
  posted: { messageId: string; url: string; postedAt: string } | null;
}

/** An uploaded image or file of a post. */
export interface PostAttachment {
  id: string;
  contentType: string;
  size: number;
  /** A file's name; null for an image. */
  fileName: string | null;
}

/** What is sent to save one message of a post. */
export interface PostPartInput {
  /** Kept when editing, so the message keeps its place in Discord. */
  id?: string;
  content: string;
  seedReactions: string[];
  embedLinks: boolean;
  delaySeconds: number;
  imageIds: string[];
}

export interface PostInput {
  name: string;
  enabled?: boolean;
  /** When to post, in the guild's timezone ("yyyy-MM-ddTHH:mm"). */
  runAtLocal?: string;
  /** `runAtLocal`'s timezone: `ST` (server time, the default), `UTC` or a zone. */
  timezone?: string;
  /** Post right away instead of at a date. */
  postNow?: boolean;
  /** Keep its live tags and reaction counts up to date (default: yes). */
  tracked?: boolean;
  serverId: string;
  channelId: string;
  parts: PostPartInput[];
}

/** One page of the guild's posts. */
export interface PostsPage {
  items: ScheduledPost[];
  /** All posts matching the search, over every page. */
  total: number;
  page: number;
  pageSize: number;
}

export interface ServerChannels {
  serverId: string;
  serverName: string;
  channels: { id: string; name: string }[];
  /** Why the channels could not be read (e.g. the bot is not in the server). */
  error: string | null;
}

export interface Reaction {
  emoji: string;
  emojiId: string | null;
  count: number;
  imageUrl: string | null;
}

export type HoneypotAction = 'WOULD_BAN' | 'BANNED' | 'FAILED';

export interface HoneypotEvent {
  id: string;
  discordUserId: string;
  username: string | null;
  action: HoneypotAction;
  error: string | null;
  at: string;
}

export interface Honeypot {
  id: string;
  name: string;
  enabled: boolean;
  /** Test mode only logs what would happen; nobody is banned. */
  testMode: boolean;
  serverId: string;
  channelId: string;
  logChannelId: string;
  createdChannel: boolean;
  recentEvents: HoneypotEvent[];
}

export interface HoneypotInput {
  name: string;
  testMode: boolean;
  confirmLive: boolean;
  serverId: string;
  channelId?: string;
  newChannelName?: string;
  topic?: string;
  initialPost?: string;
  logServerId: string;
  logChannelId: string;
}

// ---- officer requests (members writing to the officers with /contact-officer) ----

export interface ConversationSummary {
  /** The 8-digit conversation id. */
  publicId: number;
  isAnonymous: boolean;
  /** The member's name; null for an anonymous conversation. */
  requesterName: string | null;
  preview: string;
  messageCount: number;
  createdAt: string;
  lastActivityAt: string;
  /** The member wrote last: no officer has answered yet. */
  awaitingReply: boolean;
  locked: boolean;
}

export interface ConversationsPage {
  items: ConversationSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ConversationMessage {
  id: string;
  author: 'USER' | 'OFFICER';
  /** Member messages: their name, only if not anonymous. Officer messages: the officer's name. */
  authorName: string | null;
  officerDiscordId: string | null;
  content: string;
  createdAt: string;
  /** Officer replies: whether the DM reached the member. */
  dmDelivered: boolean | null;
  /** The message has a picture: see `officerMessageImageUrl`. */
  hasImage: boolean;
}

export interface Conversation {
  publicId: number;
  isAnonymous: boolean;
  requester: { name: string; discordId: string } | null;
  createdAt: string;
  locked: boolean;
  messages: ConversationMessage[];
}

/** What the public pages (landing, privacy) show before anyone logs in. */
export interface PublicInfo {
  /** Adds the bot to a Discord server. */
  botInviteUrl: string;
  /** The Discord role that lets someone set a guild up. */
  adminRoleName: string;
  /** Who to contact about the site and its data; null when not configured. */
  contactEmail: string | null;
}

/**
 * The guild's Officers' private note about a character (markdown, with images). Only Officers can
 * read or write it; its player never sees it.
 */
export interface OfficerNote {
  characterId: string;
  characterName: string;
  characterClass: string;
  markdown: string;
  updatedAt: string | null;
  /** The Officer who saved it last. */
  updatedByName: string | null;
  images: BioImage[];
}

/** One line of the Officers' log of a character in the guild. */
export interface CharacterLogEntry {
  id: string;
  text: string;
  /** Who did it; null when Guild Assistant did it by itself. */
  byName: string | null;
  createdAt: string;
}

/** The colours a guild attribute can have (the API's ATTRIBUTE_COLORS). */
export const ATTRIBUTE_COLORS = {
  red: '#d64545',
  orange: '#e07b2e',
  amber: '#d9a21b',
  yellow: '#c9b81c',
  lime: '#7fb52f',
  green: '#3a9a5b',
  teal: '#2a9d8f',
  cyan: '#2fa8c9',
  blue: '#3b74d4',
  indigo: '#5b5fd6',
  purple: '#8e5bd4',
  pink: '#d4589a',
} as const;
export type AttributeColor = keyof typeof ATTRIBUTE_COLORS;

/**
 * A label a guild gives some of its characters ("Switcher"), with a colour. Officers manage them;
 * everyone in the guild sees them; roster post tags read them as `roster[i].attributes`.
 */
export interface GuildAttribute {
  id: string;
  name: string;
  color: AttributeColor;
  /** Hidden ("PuG"): the roster leaves its characters out until it is picked in the filter. */
  hidden: boolean;
  /** Given by itself to a character added from Discord (signing up without one). */
  givenOnJoin: boolean;
  /** The roster characters that have it. */
  characterIds: string[];
}

/** One character of a tag's `reactions[i].characters[i]` or `roster[i]`, as an expression sees it. */
export interface LiveTagsCharacter {
  name: string;
  firstName: string;
  lastName: string;
  attributes: string[];
  class: string;
  race: string;
  roles: string[];
  level: number;
  classIcon: string;
  roleIcons: string[];
}

/** One entry of `roster`: a character of the guild, with the Discord user who plays it. */
export interface LiveTagsRosterEntry extends LiveTagsCharacter {
  armoryLink: string | null;
  discordUser: {
    id: string;
    tag: string;
    name: string;
    displayName: string;
    roles: string[];
  };
}

/** One entry of `reactions`: somebody who reacted (made up, for a preview). */
export interface LiveTagsReactor {
  id: string;
  tag: string;
  name: string;
  displayName: string;
  characters: LiveTagsCharacter[];
}

/** What a tag's expression can work with, for the editor to show beside the box. */
export interface LiveTagsData {
  /** The first few characters of the guild's own roster. */
  roster: LiveTagsRosterEntry[];
  /** How many it has in all: `roster.length` in a tag. */
  rosterCount: number;
  /** Every guild attribute in use on the roster, A–Z. */
  attributes: string[];
  /** Every Discord role the roster's players hold, A–Z. */
  discordRoles: string[];
  /** The made-up people a `{{reactions …}}` preview runs on. */
  sampleReactions: LiveTagsReactor[];
  /** The guild's latest posts and events, newest first: what a `{{link …}}` tag can point at. */
  linkTargets: LinkTarget[];
}

/** A post or event a `{{link id=…}}` tag can point at. */
export interface LinkTarget {
  id: string;
  kind: 'post' | 'event';
  /** The post's name or the event's title. */
  name: string;
  /** Whether it is in Discord now (else a link to it is left out until it is). */
  inDiscord: boolean;
}

/** What a preview came out as: the text as a post would write it, or what is wrong with the tags. */
export interface LiveTagsPreview {
  text: string | null;
  error: string | null;
  usedSampleReactions: boolean;
  usedRoster: boolean;
  /** How many link tags the text has, and how many of them point at nothing in Discord. */
  links: number;
  missingLinks: number;
}
