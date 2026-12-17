export type Role = 'HEALER' | 'TANK' | 'MELEE_DPS' | 'RANGED_DPS';

export class CharacterDto {
  id!: string;
  class!: string;
  /** Empty when unknown (a character added before this was collected, or from Discord). */
  race!: string;
  roles!: Role[];
  /**
   * The spec it mainly plays in this guild (one of `roles`), or null when no one has said. Per
   * guild: this is the guild whose roster was asked for.
   */
  mainSpec!: Role | null;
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
