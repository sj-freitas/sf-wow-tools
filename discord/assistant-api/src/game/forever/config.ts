import { defineGame } from '../game-config';
import consumables, { WELL_FED } from './consumables';
import { ENCHANT_NAMES } from './enchant-names';
import enchants from './enchants';
import { HELD_IN_OFF_HAND } from './held-in-off-hand';
import barrowDeeps from './raids/barrow-deeps';
import hyjalSummit from './raids/hyjal-summit';
import onyxiasLair from './raids/onyxias-lair';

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
  // Its raids, one file each in raids/: how an event's location names them, the damage they want
  // resisted, their bosses and what the setup's Autosort assigns for each. A raid that opens: add
  // its file and list it here.
  raids: [barrowDeeps, hyjalSummit, onyxiasLair],
  // What a raider is expected to have enchanted, for the enchant audit: enchants.ts next to this.
  enchants,
  // What Forever's own data tables say, so a raid's combat log can be read: the text for each
  // enchantment id, which spell each consumable puts on you, every "Well Fed" aura, and the off-hand
  // items that take no enchant. All four files are generated — scripts/forever-game-data.mjs.
  gameData: {
    enchantNames: ENCHANT_NAMES,
    consumables,
    wellFed: WELL_FED,
    heldInOffHand: HELD_IN_OFF_HAND,
  },
  // Who removes what, best first within a role, for the raids' `cures` scripts: 2 each by
  // default, healers first, then ranged DPS, melee DPS and tanks (`pickCurers`). The
  // forever-raid-bosses skill is the source: change it there.
  // Classic's spells (Remove Curse, Cure Poison, Purify, Cleanse, Cure Disease, Dispel Magic),
  // not checked in Forever.
  cures: {
    // Boomkins and Resto druids first (Sérgio, 2026-12-14), then mages and other druids. With
    // healers first, a Resto druid comes before a Boomkin. The bare 'Druid' last is what keeps a
    // feral or bear druid behind everyone else who can decurse (2026-12-24, below): the role order
    // already puts them behind the healers and the ranged, and nothing else here reaches melee.
    curse: [
      { class: 'Druid', role: 'RANGED_DPS' },
      { class: 'Druid', role: 'HEALER' },
      'Mage',
      'Druid',
    ],
    // Sérgio, 2026-12-24: "give melee DPS and Tank Druids the least amount of priority" for what
    // druids can remove. A Resto druid and a Boomkin keep their place, so the druid entries are
    // written out by role; the bare 'Druid' at the end is where a feral or bear one lands, behind
    // the paladins and shamans of their own role.
    poison: [
      { class: 'Druid', role: 'HEALER' },
      { class: 'Druid', role: 'RANGED_DPS' },
      'Paladin',
      'Shaman',
      'Druid',
    ],
    disease: ['Priest', 'Paladin', 'Shaman'],
    magic: ['Priest', 'Paladin'],
  },
  // Poisons are a totem's, as there is a shaman in each group (Sérgio, 2026-12-14): its group's
  // first shaman drops it; only groups without one get someone from `cures`.
  cureTotems: { poison: { class: 'Shaman', totem: 'Poison Cleansing Totem' } },
  // The totems the setup's Autosort hands out, one shaman each, in this order (Sérgio,
  // 2026-12-16: "Shaman Totems one -> Perfect"; Mana Spring "don't need to be announced"; "Not
  // any resistance totems now"); the third is Nature Resistance, not Grace of Air (2026-12-17:
  // "Nature Resistance on 3rd shaman - it's air totem"). Windfury and Nature Resistance are both
  // Air: two shamans. The forever-buffs skill has why.
  raidTotems: [
    { totem: 'Windfury Totem', element: 'Air' },
    { totem: 'Strength of Earth Totem', element: 'Earth' },
    { totem: 'Nature Resistance Totem', element: 'Air' },
  ],
  // Who interrupts, best first (Sérgio, 2026-12-14): Elemental shamans, rogues, warriors,
  // Enhancement shamans. Never a tank.
  interrupts: [
    { class: 'Shaman', role: 'RANGED_DPS' },
    'Rogue',
    'Warrior',
    { class: 'Shaman', role: 'MELEE_DPS' },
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
