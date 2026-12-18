export type Role = 'HEALER' | 'TANK' | 'MELEE_DPS' | 'RANGED_DPS';

export class CharacterDto {
  id!: string;
  class!: string;
  /** Empty when unknown (a character added before this was collected, or from Discord). */
  race!: string;
  /**
   * The roles it plays in this guild — the ones that guild gave it, or the character's own when it
   * has given none. Per guild: this is the guild whose roster was asked for.
   */
  roles!: Role[];
  /**
   * The spec it mainly plays in this guild (one of `roles`), or null when no one has said. Per
   * guild: this is the guild whose roster was asked for.
   */
  mainSpec!: Role | null;
  /**
   * Its player proved on Battle.net that it is theirs: from then on only they change what it is
   * (name, class, race, level). Its roles and main spec stay the guild's (the roster's form and
   * the roster itself go by this).
   */
  verified!: boolean;
  firstName!: string;
  lastName!: string;
  level!: number;
}

export class PlayerDto {
  id!: string;
  discordUserId!: string;
  discordUsername!: string | null;
  discordDisplayName!: string | null;
  characters!: CharacterDto[];
}
