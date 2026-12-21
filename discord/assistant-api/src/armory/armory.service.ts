import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { armoryCharacterSlug } from '../game/games';
import {
  parseEquipment,
  type CharacterMediaDto,
  type CharacterMediaResponse,
  type EquipmentItemResponse,
  type EquipmentResponse,
  type EquippedItemDto,
} from './armory-equipment';
import type { StatisticsResponse } from './armory-statistics';
import type { TalentBuild } from './spec-roles';

/** What the armory says about a character, reduced to what the character form fills in. */
export interface ArmoryCharacter {
  /** Blizzard's id for the character, the same in its player's Battle.net account list. */
  id?: number;
  name: string;
  class: string;
  race: string;
  level: number;
  faction: string;
  realm: string;
  /** EXPERIMENTAL: its talent builds (the active one, and a second with dual spec); null when the
   *  armory gave none (see spec-roles.ts for what they're used for). */
  talents: TalentBuild[] | null;
}

/** Why a lookup gave nothing; the backoffice shows a message and everything stays manual. */
export type ArmoryFailure = 'not-configured' | 'not-found' | 'unavailable';

export class ArmoryError extends Error {
  constructor(
    readonly failure: ArmoryFailure,
    message: string,
  ) {
    super(message);
  }
}

const REQUEST_TIMEOUT_MS = 8000;
const TOKEN_URL = 'https://oauth.battle.net/token';
/** A few letters (any alphabet, WoW allows accents), never a path. */
const CHARACTER_NAME = /^\p{L}{2,24}$/u;

/**
 * The armory's `/specializations` for a Classic character: talent groups (two with dual spec), each
 * with its trees and the points spent in them. Read loosely: the shape isn't documented for Classic
 * Era, so a tree's name is taken from either field, and a single list without groups is one build.
 */
interface SpecializationsResponse {
  specialization_groups?: { is_active?: boolean; specializations?: TreeResponse[] }[];
  specializations?: TreeResponse[];
}
interface TreeResponse {
  specialization_name?: string;
  specialization?: { name?: string };
  spent_points?: number;
}

function parseTalents(body: SpecializationsResponse): TalentBuild[] | null {
  const trees = (list: TreeResponse[] | undefined) =>
    (list ?? []).flatMap((tree) => {
      const name = tree.specialization_name ?? tree.specialization?.name;
      return name ? [{ name, points: tree.spent_points ?? 0 }] : [];
    });
  const builds = body.specialization_groups?.length
    ? body.specialization_groups.map((group) => ({
        active: group.is_active ?? false,
        trees: trees(group.specializations),
      }))
    : [{ active: true, trees: trees(body.specializations) }];
  const found = builds.filter((build) => build.trees.length > 0);
  return found.length > 0 ? found : null;
}

interface ProfileResponse {
  id?: number;
  name?: string;
  faction?: { name?: string };
  race?: { name?: string };
  character_class?: { name?: string };
  realm?: { name?: string };
  /** Forever: the last name, and the rule set the character plays under (it has no realm). */
  surname?: string;
  ruleset?: { name?: string };
  level?: number;
}

/** Where to look a character up: the guild's version's namespace and region, and its name. */
export interface ArmoryQuery {
  /** The game version's namespace for the region (`profile-forever-eu`, see `armoryNamespaceFor`). */
  namespace: string;
  /** The guild's region (`EU`, `US`). */
  region: string;
  name: string;
  /** Empty for a version without last names. */
  lastName: string;
}

/** A guild in the armory: its name as in the game, in the guild's version and region. */
export interface ArmoryGuildQuery {
  /** The game version's namespace for the region (`profile-forever-eu`). */
  namespace: string;
  /** The guild's region (`EU`, `US`). */
  region: string;
  /** As in the game, "Relic Hunters": the armory addresses it as `relic-hunters`. */
  guildName: string;
}

/** A member of a guild in the armory. */
export interface ArmoryGuildMember {
  name: string;
  /** Empty for a version without last names. */
  lastName: string;
  level: number;
  /** As the version's game data names them ("Night Elf"); empty if the armory gave an id it doesn't list. */
  class: string;
  race: string;
  faction: string;
  /** Its rank in the guild: 0 is the Guild Master, then 1, 2… (the armory has no rank names). */
  rank: number;
}

export interface ArmoryGuild {
  name: string;
  faction: string;
  members: ArmoryGuildMember[];
}

interface GuildRosterResponse {
  guild?: { name?: string; faction?: { name?: string; type?: string } };
  members?: {
    rank?: number;
    character?: {
      name?: string;
      surname?: string;
      level?: number;
      playable_class?: { id?: number };
      playable_race?: { id?: number };
      faction?: { type?: string };
    };
  }[];
}

/** What the version's game data calls each class or race id, kept a while (it changes with patches). */
const STATIC_NAMES_MS = 6 * 60 * 60 * 1000;
/** A guild's name in the game: letters, spaces and apostrophes. */
const GUILD_NAME = /^[\p{L}' ’]{2,24}$/u;

/** `ALLIANCE` → `Alliance`. */
const factionName = (type: string | undefined): string =>
  type ? type.charAt(0) + type.slice(1).toLowerCase() : '';

const REGIONS = ['eu', 'us', 'kr', 'tw'];
const localeOf = (region: string): string => (region === 'us' ? 'en_US' : 'en_GB');

/**
 * Reads a public character from Blizzard's armory API. It needs a Battle.net developer client
 * (`BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET`) and no player login: the server gets its own
 * token (client credentials) and asks for the character, in the guild's region and its game
 * version's namespace (`armoryNamespace` in the game config). Blizzard's data can lag behind the
 * game (a new character can be missing for a while), so a failure is normal.
 */
@Injectable()
export class ArmoryService {
  private readonly logger = new Logger(ArmoryService.name);
  private token: { value: string; expiresAt: number } | null = null;
  private readonly staticNames = new Map<
    string,
    { names: Map<number, string>; expiresAt: number }
  >();

  constructor(private readonly config: ConfigService) {}

  /** For tests: how requests are made. */
  fetcher: typeof fetch = (input, init) => fetch(input, init);

  get configured(): boolean {
    return Boolean(this.clientId && this.clientSecret);
  }

  private get clientId(): string | undefined {
    return this.config.get<string>('BLIZZARD_CLIENT_ID') || undefined;
  }

  private get clientSecret(): string | undefined {
    return this.config.get<string>('BLIZZARD_CLIENT_SECRET') || undefined;
  }

  /** `talents: false` skips the second request (the background sync doesn't need them). */
  async lookup(query: ArmoryQuery, options: { talents?: boolean } = {}): Promise<ArmoryCharacter> {
    if (!this.configured) {
      throw new ArmoryError('not-configured', 'The armory is not set up on this server.');
    }
    const region = this.regionOf(query);
    // The first name always; the last name when the version has them.
    const parts = [query.name.trim(), query.lastName.trim()].filter((part, i) => i === 0 || part);
    if (!parts.every((part) => CHARACTER_NAME.test(part))) {
      throw new ArmoryError('not-found', 'Type the character’s name first (letters only).');
    }
    const trimmed = parts.join(' ');
    // Forever's characters have no realm: they are addressed by `name-lastname`, as on the
    // armory's pages (`armoryLinkFor`).
    const slug = armoryCharacterSlug(query.name, query.lastName);
    const url =
      `https://${region}.api.blizzard.com/profile/wow/character/${slug}` +
      `?namespace=${query.namespace}&locale=${localeOf(region)}`;

    const response = await this.authorizedGet(url);
    if (response.status === 404) {
      throw new ArmoryError(
        'not-found',
        `No character called ${trimmed} was found in the ${region.toUpperCase()} armory. It may be new, or its data may not have reached the armory yet.`,
      );
    }
    if (!response.ok) {
      this.logger.warn(`The armory answered ${response.status} for a character lookup`);
      throw new ArmoryError('unavailable', `The armory answered ${response.status}.`);
    }
    const profile = (await response.json()) as ProfileResponse;
    const { character_class: characterClass, race, faction, level } = profile;
    if (!characterClass?.name || !race?.name || typeof level !== 'number') {
      throw new ArmoryError(
        'unavailable',
        'The armory answer did not have the character’s class, race and level.',
      );
    }
    return {
      ...(typeof profile.id === 'number' ? { id: profile.id } : {}),
      name: profile.name ? [profile.name, profile.surname].filter(Boolean).join(' ') : trimmed,
      class: characterClass.name,
      race: race.name,
      level,
      faction: faction?.name ?? '',
      // Forever has no realm: its rule set ("Roleplay") instead.
      realm: profile.realm?.name ?? profile.ruleset?.name ?? '',
      talents: options.talents === false ? null : await this.talents(url),
    };
  }

  /**
   * What a character is wearing, from `<character>/equipment`: each item with its tooltip
   * (`parseEquipment`). Icons are a request each (`itemIcon`).
   */
  async equipment(query: ArmoryQuery): Promise<EquippedItemDto[]> {
    return parseEquipment(await this.equipmentResponse(query));
  }

  /**
   * The same answer unparsed, as gear snapshots keep it (`ArmorySnapshotService`): `parseEquipment`
   * is a view over it, so a snapshot taken today still reads correctly once that parsing changes.
   */
  async equipmentResponse(query: ArmoryQuery): Promise<EquipmentResponse> {
    return this.characterPart<EquipmentResponse>(query, 'equipment');
  }

  /**
   * EXPERIMENTAL: a character's talent builds, from `<character>/specializations`, addressed like
   * the other parts of its profile. `lookup` fetches these too; this is for callers that want the
   * talents without the profile, to say which spec a gear snapshot was worn in
   * (`ArmorySnapshotService`). Best effort: null when the armory gave none.
   */
  async talentBuilds(query: ArmoryQuery): Promise<TalentBuild[] | null> {
    try {
      return parseTalents(
        await this.characterPart<SpecializationsResponse>(query, 'specializations'),
      );
    } catch (error) {
      if (error instanceof ArmoryError && error.failure === 'not-found') throw error;
      return null;
    }
  }

  /** A character's stats, from `<character>/statistics`, as Blizzard answers them (`statGroups`). */
  async statistics(query: ArmoryQuery): Promise<StatisticsResponse> {
    return this.characterPart<StatisticsResponse>(query, 'statistics');
  }

  /**
   * A character's pictures, from `<character>/character-media`: the original (SD) models' portrait
   * (`avatar-sd`) and whole body (`main-sd-raw`), not the updated (HD) ones.
   */
  async characterMedia(query: ArmoryQuery): Promise<CharacterMediaDto> {
    const body = await this.characterPart<CharacterMediaResponse>(query, 'character-media');
    const asset = (key: string) => {
      const url = body.assets?.find((one) => one.key === key)?.value;
      return url?.startsWith('https://') ? url : null;
    };
    return { portrait: asset('avatar-sd'), render: asset('main-sd-raw') };
  }

  /** One part of a character's profile (`<character>/<part>`); 404 is `not-found`. */
  private async characterPart<T>(query: ArmoryQuery, part: string): Promise<T> {
    if (!this.configured) {
      throw new ArmoryError('not-configured', 'The armory is not set up on this server.');
    }
    const region = this.regionOf(query);
    const parts = [query.name.trim(), query.lastName.trim()].filter((part, i) => i === 0 || part);
    if (!parts.every((part) => CHARACTER_NAME.test(part))) {
      throw new ArmoryError('not-found', 'The armory has no character by that name.');
    }
    const slug = armoryCharacterSlug(query.name, query.lastName);
    const response = await this.authorizedGet(
      `https://${region}.api.blizzard.com/profile/wow/character/${slug}/${part}` +
        `?namespace=${query.namespace}&locale=${localeOf(region)}`,
    );
    if (response.status === 404) {
      throw new ArmoryError('not-found', `${parts.join(' ')} is not in the armory.`);
    }
    if (!response.ok) {
      this.logger.warn(`The armory answered ${response.status} for a character's ${part}`);
      throw new ArmoryError('unavailable', `The armory answered ${response.status}.`);
    }
    return (await response.json()) as T;
  }

  /**
   * An item from the version's game data (`/data/wow/item/<id>`, `static-…`): its `preview_item`,
   * which is written like an equipped item (`tooltipLines`). Null when the armory doesn't have it.
   */
  async item(
    query: { region: string; namespace: string },
    itemId: number,
  ): Promise<EquipmentItemResponse | null> {
    if (!this.configured) {
      throw new ArmoryError('not-configured', 'The armory is not set up on this server.');
    }
    const region = this.regionOf(query);
    const staticNamespace = query.namespace.replace(/^profile-/, 'static-');
    const response = await this.authorizedGet(
      `https://${region}.api.blizzard.com/data/wow/item/${itemId}` +
        `?namespace=${staticNamespace}&locale=${localeOf(region)}`,
    );
    if (response.status === 404) return null;
    if (!response.ok) {
      this.logger.warn(`The armory answered ${response.status} for an item`);
      throw new ArmoryError('unavailable', `The armory answered ${response.status}.`);
    }
    const body = (await response.json()) as { preview_item?: EquipmentItemResponse };
    return body.preview_item ?? null;
  }

  /**
   * An item's icon (`https://render.worldofwarcraft.com/forever-eu/icons/56/133070.jpg`), from the
   * version's game data (`static-…`); null when the armory has none or can't be reached.
   */
  async itemIcon(
    query: { region: string; namespace: string },
    itemId: number,
  ): Promise<string | null> {
    const region = this.regionOf(query);
    const staticNamespace = query.namespace.replace(/^profile-/, 'static-');
    try {
      const response = await this.authorizedGet(
        `https://${region}.api.blizzard.com/data/wow/media/item/${itemId}` +
          `?namespace=${staticNamespace}&locale=${localeOf(region)}`,
      );
      if (!response.ok) return null;
      const body = (await response.json()) as { assets?: { key?: string; value?: string }[] };
      const icon = body.assets?.find((asset) => asset.key === 'icon')?.value;
      return icon && icon.startsWith('https://') ? icon : null;
    } catch {
      return null;
    }
  }

  /**
   * A guild's members, from `/data/wow/guild/<guild>/roster` (Forever's guilds, like its characters,
   * have no realm). Class and race come as ids: their names are read from the version's game data
   * (`static-…` instead of `profile-…`), kept for a few hours.
   */
  async guildRoster(query: ArmoryGuildQuery): Promise<ArmoryGuild> {
    if (!this.configured) {
      throw new ArmoryError('not-configured', 'The armory is not set up on this server.');
    }
    const region = this.regionOf(query);
    const guildName = query.guildName.trim().replace(/\s+/g, ' ');
    if (!GUILD_NAME.test(guildName)) {
      throw new ArmoryError(
        'not-found',
        'Type the guild’s name as it is in the game (letters and spaces).',
      );
    }
    const slug = encodeURIComponent(
      guildName.toLowerCase().replace(/['’]/g, '').replace(/ /g, '-'),
    );
    const response = await this.authorizedGet(
      `https://${region}.api.blizzard.com/data/wow/guild/${slug}/roster` +
        `?namespace=${query.namespace}&locale=${localeOf(region)}`,
    );
    if (response.status === 404) {
      throw new ArmoryError(
        'not-found',
        `No guild called ${guildName} was found in the ${region.toUpperCase()} armory. Check its name is as in the game; a new guild can take a while to reach the armory.`,
      );
    }
    if (!response.ok) {
      this.logger.warn(`The armory answered ${response.status} for a guild roster`);
      throw new ArmoryError('unavailable', `The armory answered ${response.status}.`);
    }
    const body = (await response.json()) as GuildRosterResponse;
    const [classes, races] = await Promise.all([
      this.namesOf(region, query.namespace, 'playable-class'),
      this.namesOf(region, query.namespace, 'playable-race'),
    ]);
    const members = (body.members ?? []).flatMap(({ rank, character }) => {
      if (!character?.name || typeof character.level !== 'number') return [];
      return [
        {
          name: character.name,
          lastName: character.surname ?? '',
          level: character.level,
          class: classes.get(character.playable_class?.id ?? -1) ?? '',
          race: races.get(character.playable_race?.id ?? -1) ?? '',
          faction: factionName(character.faction?.type),
          rank: rank ?? 0,
        },
      ];
    });
    return {
      name: body.guild?.name ?? guildName,
      faction: body.guild?.faction?.name ?? factionName(body.guild?.faction?.type),
      members,
    };
  }

  /** The names of the version's classes or races by id, from its game data's index. */
  private async namesOf(
    region: string,
    namespace: string,
    kind: 'playable-class' | 'playable-race',
  ): Promise<Map<number, string>> {
    const staticNamespace = namespace.replace(/^profile-/, 'static-');
    const key = `${region}/${staticNamespace}/${kind}`;
    const cached = this.staticNames.get(key);
    if (cached && Date.now() < cached.expiresAt) return cached.names;
    const response = await this.authorizedGet(
      `https://${region}.api.blizzard.com/data/wow/${kind}/index` +
        `?namespace=${staticNamespace}&locale=${localeOf(region)}`,
    );
    if (!response.ok) {
      this.logger.warn(`The armory answered ${response.status} for the ${kind} index`);
      throw new ArmoryError('unavailable', `The armory answered ${response.status}.`);
    }
    const body = (await response.json()) as {
      classes?: { id?: number; name?: string }[];
      races?: { id?: number; name?: string }[];
    };
    const names = new Map(
      (body.classes ?? body.races ?? []).flatMap(({ id, name }) =>
        typeof id === 'number' && name ? [[id, name] as const] : [],
      ),
    );
    this.staticNames.set(key, { names, expiresAt: Date.now() + STATIC_NAMES_MS });
    return names;
  }

  /** The query's region, lower case, once it and the namespace are ones the armory can be asked. */
  private regionOf(query: { region: string; namespace: string }): string {
    const region = query.region.toLowerCase();
    if (!REGIONS.includes(region) || !/^[a-z0-9-]+$/.test(query.namespace)) {
      throw new ArmoryError('not-configured', 'This guild’s region has no armory.');
    }
    return region;
  }

  /** A GET with the server's token; when the token is refused (revoked, or clocks), a new one once. */
  private async authorizedGet(url: string): Promise<Response> {
    const response = await this.get(url, await this.accessToken());
    if (response.status !== 401) return response;
    this.token = null;
    return this.get(url, await this.accessToken());
  }

  /**
   * EXPERIMENTAL: the character's talent builds, from `<character url>/specializations`. Best
   * effort: without them the lookup still fills race, class and level (and the main spec is
   * assumed).
   */
  private async talents(characterUrl: string): Promise<TalentBuild[] | null> {
    const [path, query] = characterUrl.split('?');
    try {
      const response = await this.get(`${path}/specializations?${query}`, await this.accessToken());
      if (!response.ok) return null;
      return parseTalents((await response.json()) as SpecializationsResponse);
    } catch {
      return null;
    }
  }

  private async get(url: string, token: string): Promise<Response> {
    try {
      return await this.fetcher(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.warn(`The armory could not be reached: ${String(error)}`);
      throw new ArmoryError('unavailable', 'The armory could not be reached. Try again later.');
    }
  }

  /** A client-credentials token, kept until a minute before it expires. */
  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt) return this.token.value;
    const basic = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    let response: Response;
    try {
      response = await this.fetcher(TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.warn(`Blizzard's login could not be reached: ${String(error)}`);
      throw new ArmoryError('unavailable', 'Blizzard could not be reached. Try again later.');
    }
    if (!response.ok) {
      this.logger.warn(`Blizzard refused the armory client (${response.status})`);
      throw new ArmoryError(
        'unavailable',
        'Blizzard refused the armory login. Check the Battle.net client id and secret.',
      );
    }
    const body = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) {
      throw new ArmoryError('unavailable', 'Blizzard sent no armory token.');
    }
    this.token = {
      value: body.access_token,
      expiresAt: Date.now() + Math.max(0, (body.expires_in ?? 3600) - 60) * 1000,
    };
    return this.token.value;
  }
}
