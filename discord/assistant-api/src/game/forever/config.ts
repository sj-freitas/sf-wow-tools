import { defineGame } from '../game-config';

/**
 * Forever. Everything about this version lives in this folder: this file is its config, and more
 * will be added next to it. `defineGame` checks that every class a race lists exists in `classes`.
 */
export default defineGame({
  gameVersion: 'Forever',
  // Characters are written `Name-Lastname`.
  requiresLastName: true,
  // The official armory: a character's page is by region and full name, as the armory's own search
  // links it (forever/eu/armory/character/zo%C3%AB-k%C3%A9res). Forever has no realms: the rule set
  // is not in the address (a name is the region's). No locale: Blizzard picks the viewer's.
  armoryLink:
    'https://worldofwarcraft.blizzard.com/forever/{region}/armory/character/{name}-{lastName}',
  // Warcraft Logs runs Forever's own site: a character's page is by region, realm and whole name
  // (forever.warcraftlogs.com/character/eu/roleplay/shivan%20darkwhisp). The realm segment is the
  // rule set under the name the armory gives it too ('RP' is Roleplay, so `roleplay`), and the
  // name is the first and last name in one segment, never the first name alone.
  logsLink: 'https://forever.warcraftlogs.com/character/{region}/{ruleset}/{fullName}',
  // Blizzard's API for "Load from armory": /profile/wow/character/<name>-<lastname>, per region.
  armoryNamespace: 'profile-forever-{region}',
  // Recipe and item links (professions): https://www.wowhead.com/forever/spell=20034/…
  wowheadPath: 'forever',
  // The only blessings a Forever paladin has (its spellbook, wowhead.com/forever/talent-calc/paladin:
  // Wisdom, Might and Kings, each with a Greater version; no Salvation, Light or Sanctuary, and no
  // Improved Blessing talents). Kings is a baseline spell here, so every paladin can give it.
  paladinBlessings: ['wisdom', 'might', 'kings'],
  // Its raids (open since 2026-12-09), so an event's location can be read as one, each with the
  // damage it wants resistance to, the most first. From the guides of December 2026, not seen in
  // game (the forever-buffs skill has the bosses and the sources). A raid that opens: add it here.
  raids: [
    // Frost: Well of Sorrow's Merciless Flood and Hydraulic Press. Nature: Khalith's Ruinous
    // Blight. Arcane: Amethrax's Geode Pulse. Fire: Elder Tangleclaw's Fire Nova totem.
    {
      name: 'Barrow Deeps',
      aliases: ['Barrow'],
      resistances: ['frost', 'nature', 'arcane', 'fire'],
    },
    // Nature: Nythus's Emerald Lightning, the Wild King. Shadow: Sylvestris and Stormwraith's
    // curse, Kathris. Fire: Tracker Stillwind's blades, the Battalion's Fel Fire.
    { name: 'Hyjal Summit', aliases: ['Hyjal'], resistances: ['nature', 'shadow', 'fire'] },
    // Fire: Flame Breath and Deep Breath (Blizzard advises fire resistance).
    { name: "Onyxia's Lair", aliases: ['Onyxia', 'Ony'], resistances: ['fire'] },
  ],
  // Each server's name and the gameplay rules it enforces (several could share one; features
  // gate on the rule set, not the name, e.g. bios need 'RP'), and the armory's name for that rule
  // set (/data/wow/ruleset/<id>: 1 PvP, 2 Normal, 3 Roleplay, 15 Roleplay PvP; no Hardcore yet,
  // so its own name).
  allowedServers: {
    US: {
      RP: { ruleSet: 'RP', armoryRuleset: 'Roleplay' },
      PVP: { ruleSet: 'PVP', armoryRuleset: 'PvP' },
      'RP-PVP': { ruleSet: 'RP-PVP', armoryRuleset: 'Roleplay PvP' },
      PVE: { ruleSet: 'Normal', armoryRuleset: 'Normal' },
      Hardcore: { ruleSet: 'Hardcore' },
    },
    EU: {
      RP: { ruleSet: 'RP', armoryRuleset: 'Roleplay' },
      PVP: { ruleSet: 'PVP', armoryRuleset: 'PvP' },
      'RP-PVP': { ruleSet: 'RP-PVP', armoryRuleset: 'Roleplay PvP' },
      PVE: { ruleSet: 'Normal', armoryRuleset: 'Normal' },
      Hardcore: { ruleSet: 'Hardcore' },
    },
  },
  factions: {
    Alliance: {
      races: {
        Dwarf: { classes: ['Hunter', 'Paladin', 'Priest', 'Rogue', 'Warrior', 'Shaman'] },
        Gnome: { classes: ['Mage', 'Rogue', 'Warlock', 'Warrior', 'Priest'] },
        Human: { classes: ['Paladin', 'Hunter', 'Priest', 'Rogue', 'Warrior', 'Warlock', 'Mage'] },
        'Night Elf': { classes: ['Druid', 'Hunter', 'Priest', 'Warrior', 'Rogue'] },
        'High Order Skyborne': { classes: ['Druid', 'Hunter', 'Mage', 'Rogue', 'Warrior'] },
      },
    },
    Horde: {
      races: {
        Troll: { classes: ['Hunter', 'Rogue', 'Shaman', 'Warrior', 'Mage', 'Warlock'] },
        Orc: { classes: ['Hunter', 'Rogue', 'Warlock', 'Shaman', 'Warrior'] },
        Tauren: { classes: ['Druid', 'Hunter', 'Priest', 'Shaman'] },
        Undead: { classes: ['Paladin', 'Warrior', 'Mage', 'Priest', 'Rogue', 'Warlock'] },
        'Windshaper Skyborne': { classes: ['Druid', 'Hunter', 'Rogue', 'Shaman', 'Warrior'] },
      },
    },
  },
  // Each class's colour (the usual WoW class colours) is what sign-ups show instead of its name,
  // unless the class has an icon: class-icons/<Class>.png next to this file (see that folder).
  classes: {
    Druid: {
      color: '#FF7C0A',
      specializations: {
        Balance: {
          roles: ['Ranged DPS'],
          raidBuffs: ['Ranged DPS', 'Healers'],
          groupBuffs: ['Ranged DPS'],
        },
        Feral: {
          roles: ['Melee DPS', 'Tank'],
        },
        Restoration: {
          roles: ['Healer'],
        },
      },
    },
    Hunter: {
      color: '#AAD372',
      specializations: {
        // Survival is the melee tree on Forever (Mongoose Bite and the weapon talents), so a
        // Survival hunter can be played either way. Ranged first: it is the common build, and the
        // first role is what the armory assumes when it can only see the talents.
        Survival: {
          roles: ['Ranged DPS', 'Melee DPS'],
        },
        Marksmanship: {
          roles: ['Ranged DPS'],
        },
        BeastMastery: {
          roles: ['Ranged DPS'],
        },
      },
    },
    Mage: {
      color: '#3FC7EB',
      specializations: {
        Arcane: {
          roles: ['Ranged DPS'],
        },
        Fire: {
          roles: ['Ranged DPS'],
        },
        Frost: {
          roles: ['Ranged DPS'],
        },
      },
    },
    Paladin: {
      color: '#F48CBA',
      specializations: {
        Protection: {
          roles: ['Tank'],
        },
        Holy: {
          roles: ['Healer'],
        },
        Retribution: {
          roles: ['Melee DPS'],
        },
      },
    },
    Priest: {
      color: '#FFFFFF',
      specializations: {
        Shadow: {
          roles: ['Ranged DPS'],
        },
        Holy: {
          roles: ['Healer'],
        },
        Discipline: {
          roles: ['Healer'],
        },
      },
    },
    Rogue: {
      color: '#FFF468',
      specializations: {
        Assassination: {
          roles: ['Melee DPS'],
        },
        Combat: {
          roles: ['Melee DPS'],
        },
        Subtlety: {
          roles: ['Melee DPS'],
        },
      },
    },
    Shaman: {
      color: '#0070DD',
      specializations: {
        Elemental: {
          roles: ['Ranged DPS'],
        },
        Enhancement: {
          roles: ['Melee DPS'],
        },
        Restoration: {
          roles: ['Healer'],
        },
      },
    },
    Warlock: {
      color: '#8788EE',
      specializations: {
        Affliction: {
          roles: ['Ranged DPS'],
        },
        Demonology: {
          roles: ['Ranged DPS'],
        },
        Destruction: {
          roles: ['Ranged DPS'],
        },
      },
    },
    Warrior: {
      color: '#C69B6D',
      specializations: {
        Arms: {
          roles: ['Melee DPS'],
        },
        Fury: {
          roles: ['Melee DPS'],
        },
        Protection: {
          roles: ['Tank'],
        },
      },
    },
  },
});
