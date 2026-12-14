import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { defineGame, gameConfigProblems } from './game-config';
import {
  armoryCharacterSlug,
  armoryLinkFor,
  armoryNamespaceFor,
  armoryRulesetOf,
  characterArmoryLink,
  characterLogsLink,
  classesOf,
  gameVersions,
  fullNamePart,
  games,
  getGame,
  isGameVersion,
  isWowClass,
  lastNameRequiredMessage,
  loadGames,
  logsLinkFor,
  requiresLastName,
  resolveServer,
  rolesOfClass,
  ruleSetOf,
  serversOf,
  supportsBios,
} from './games';

/** A minimal valid config, as source text, for a directory made in a test. */
const configSource = (over: Record<string, unknown> = {}): string => {
  const config = {
    gameVersion: 'Test',
    allowedServers: { EU: { PVE: { ruleSet: 'Normal' } } },
    classes: { Mage: { specializations: {} } },
    factions: { Alliance: { races: { Human: { classes: ['Mage'] } } } },
    ...over,
  };
  return `module.exports = { default: ${JSON.stringify(config)} };`;
};

const withDirectories = (files: Record<string, string>, check: (root: string) => void): void => {
  const root = mkdtempSync(join(tmpdir(), 'games-'));
  try {
    for (const [path, source] of Object.entries(files)) {
      mkdirSync(join(root, path.split('/')[0]), { recursive: true });
      writeFileSync(join(root, path), source);
    }
    check(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

describe('the game versions found on disk', () => {
  it('has Forever, loaded from game/forever/config.ts', () => {
    assert.deepEqual(gameVersions(), ['Forever']);
    assert.equal(games().length, 1);
    assert.equal(getGame('Forever')?.gameVersion, 'Forever');
    assert.equal(isGameVersion('Forever'), true);
    assert.equal(isGameVersion('Retail'), false);
    assert.equal(isGameVersion(undefined), false);
  });

  it('is valid: the real Forever config passes the same checks a loaded config gets', () => {
    assert.deepEqual(gameConfigProblems(getGame('Forever')), []);
  });

  it('loads every directory that has a config, in name order, and ignores the ones without', () => {
    withDirectories(
      {
        'beta/config.js': configSource({ gameVersion: 'Beta' }),
        'alpha/config.js': configSource({ gameVersion: 'Alpha' }),
        'shared/helper.js': 'module.exports = {};',
      },
      (root) =>
        assert.deepEqual(
          loadGames(root).map((g) => g.gameVersion),
          ['Alpha', 'Beta'],
        ),
    );
  });

  it('refuses a config that is not valid, naming the directory and what is wrong', () => {
    withDirectories(
      { 'broken/config.js': configSource({ requiresLastName: 'yes', classes: {} }) },
      (root) =>
        assert.throws(
          () => loadGames(root),
          /"broken" is not valid.*requiresLastName must be true or false.*classes needs at least one class/s,
        ),
    );
  });

  it('refuses two directories for the same version, and no versions at all', () => {
    withDirectories({ 'one/config.js': configSource(), 'two/config.js': configSource() }, (root) =>
      assert.throws(() => loadGames(root), /Two game configs are for "Test"/),
    );
    withDirectories({ 'empty/readme.txt': 'nothing' }, (root) =>
      assert.throws(() => loadGames(root), /No game config was found/),
    );
  });
});

describe('checking a config', () => {
  const valid = () =>
    JSON.parse(configSource().replace(/^module\.exports = \{ default: (.*) \};$/, '$1'));

  it('accepts a good one', () => assert.deepEqual(gameConfigProblems(valid()), []));

  it('has requiresLastName as an optional yes/no: left out means no last names', () => {
    const config = valid();
    assert.equal(config.requiresLastName, undefined);
    config.requiresLastName = true;
    assert.deepEqual(gameConfigProblems(config), []);
    config.requiresLastName = 'sure';
    assert.match(gameConfigProblems(config).join(), /requiresLastName must be true or false/);
  });

  it('has paladinBlessings as an optional list of the blessings it knows', () => {
    const config = valid();
    // Left out means every blessing; Forever lists the rest because it has no Salvation.
    assert.equal(config.paladinBlessings, undefined);
    config.paladinBlessings = ['wisdom', 'might', 'kings', 'light', 'sanctuary'];
    assert.deepEqual(gameConfigProblems(config), []);
    config.paladinBlessings = ['wisdom', 'horn of lordaeron'];
    assert.match(gameConfigProblems(config).join(), /"horn of lordaeron", which is not a blessing/);
    config.paladinBlessings = ['might', 'might'];
    assert.match(gameConfigProblems(config).join(), /the same blessing twice/);
    config.paladinBlessings = [];
    assert.match(gameConfigProblems(config).join(), /paladinBlessings must be a list/);
  });

  it('has raids as an optional list, each named once with the schools it wants resisted', () => {
    const config = valid();
    assert.equal(config.raids, undefined);
    config.raids = [
      { name: "Onyxia's Lair", aliases: ['Ony'], resistances: ['fire'] },
      { name: 'Hyjal Summit' },
    ];
    assert.deepEqual(gameConfigProblems(config), []);
    config.raids = [{ name: '  ' }];
    assert.match(gameConfigProblems(config).join(), /raid 1 must have a name/);
    // "onyxias lair" is "Onyxia's Lair" once case and punctuation are set aside.
    config.raids = [{ name: "Onyxia's Lair" }, { name: 'Other', aliases: ['onyxias-lair'] }];
    assert.match(gameConfigProblems(config).join(), /"onyxias-lair" also names Onyxia's Lair/);
    config.raids = [{ name: 'Hyjal Summit', resistances: ['holy'] }];
    assert.match(gameConfigProblems(config).join(), /resistances must be a list of fire, frost/);
    config.raids = [{ name: 'Hyjal Summit', resistances: ['fire', 'fire'] }];
    assert.match(gameConfigProblems(config).join(), /the same school twice/);
  });

  it('has armoryLink as an optional https link', () => {
    const config = valid();
    config.armoryLink = 'https://armory.example/{region}/{server}/{name}';
    assert.deepEqual(gameConfigProblems(config), []);
    config.armoryLink = 'http://armory.example/{name}';
    assert.match(gameConfigProblems(config).join(), /armoryLink/);
  });

  it('has logsLink as an optional https link', () => {
    const config = valid();
    config.logsLink = 'https://logs.example/character/{region}/{ruleset}/{fullName}';
    assert.deepEqual(gameConfigProblems(config), []);
    config.logsLink = 'http://logs.example/{fullName}';
    assert.match(gameConfigProblems(config).join(), /logsLink/);
  });

  it('only lets a race list classes that the game has', () => {
    const config = valid();
    config.factions.Alliance.races.Human.classes = ['Mage', 'Bard'];
    assert.deepEqual(gameConfigProblems(config), [
      'Alliance Human lists the class "Bard", which is not in classes',
    ]);
  });

  it('refuses regions that do not exist, empty server lists and empty races', () => {
    const config = valid();
    config.allowedServers = { MARS: { PVE: { ruleSet: 'Normal' } }, EU: {} };
    config.factions.Alliance.races.Human.classes = [];
    const problems = gameConfigProblems(config).join('\n');
    assert.match(problems, /"MARS", which is not a region/);
    assert.match(problems, /allowedServers\.EU must have at least one server/);
    assert.match(problems, /Alliance Human needs at least one class/);
  });

  it('requires a non-empty ruleSet for every server', () => {
    const config = valid();
    config.allowedServers = { EU: { PVE: {}, RP: { ruleSet: '' } } };
    const problems = gameConfigProblems(config).join('\n');
    assert.match(problems, /allowedServers\.EU\.PVE\.ruleSet must be a non-empty string/);
    assert.match(problems, /allowedServers\.EU\.RP\.ruleSet must be a non-empty string/);
  });

  it('checks armoryRuleset, when given, is a non-empty string', () => {
    const config = valid();
    config.allowedServers = { EU: { PVE: { ruleSet: 'Normal', armoryRuleset: 'Normal' } } };
    assert.deepEqual(gameConfigProblems(config), []);
    config.allowedServers = { EU: { PVE: { ruleSet: 'Normal', armoryRuleset: '' } } };
    assert.match(gameConfigProblems(config).join(), /PVE\.armoryRuleset must be a non-empty/);
  });

  it('checks armoryPending, when given, is true or false', () => {
    const config = valid();
    (config as { armoryPending?: unknown }).armoryPending = true;
    assert.deepEqual(gameConfigProblems(config), []);
    (config as { armoryPending?: unknown }).armoryPending = 'soon';
    assert.match(gameConfigProblems(config).join(), /armoryPending must be true or false/);
  });

  it('checks armoryNamespace, when given, is a namespace with {region}', () => {
    const config = valid();
    (config as { armoryNamespace?: unknown }).armoryNamespace = 'profile-forever-{region}';
    assert.deepEqual(gameConfigProblems(config), []);
    for (const bad of ['profile/forever', 'Profile-{region}', 42]) {
      (config as { armoryNamespace?: unknown }).armoryNamespace = bad;
      assert.match(gameConfigProblems(config).join(), /armoryNamespace must be/, String(bad));
    }
  });

  it('checks class colours, when given, are #RRGGBB', () => {
    const config = valid();
    (config.classes.Mage as { color?: string }).color = '#3FC7EB';
    assert.deepEqual(gameConfigProblems(config), []);
    (config.classes.Mage as { color?: string }).color = 'blue';
    assert.match(gameConfigProblems(config).join(), /classes\.Mage\.color/);
  });

  it('checks specializations: their roles must be roles', () => {
    const config = valid();
    config.classes.Mage.specializations = { Fire: { roles: ['Wizard'] } };
    assert.match(gameConfigProblems(config).join(), /Fire\.roles must list Tank, Healer/);
    config.classes.Mage.specializations = { Fire: { roles: ['Ranged DPS'] } };
    assert.deepEqual(gameConfigProblems(config), []);
    delete config.classes.Mage.specializations;
    assert.match(gameConfigProblems(config).join(), /specializations is missing/);
  });

  it('refuses things that are not a config at all', () => {
    assert.deepEqual(gameConfigProblems(undefined), ['it does not export a config object']);
    assert.ok(gameConfigProblems({}).length > 0);
  });

  it('has classes checked when it is written (a class a race lists must exist)', () => {
    defineGame({
      gameVersion: 'T',
      allowedServers: { EU: { PVE: { ruleSet: 'Normal' } } },
      classes: { Mage: { specializations: {} } },
      factions: { Alliance: { races: { Human: { classes: ['Mage'] } } } },
    });
    defineGame({
      gameVersion: 'T',
      allowedServers: { EU: { PVE: { ruleSet: 'Normal' } } },
      classes: { Mage: { specializations: {} } },
      // @ts-expect-error "Bard" is not one of the game's classes
      factions: { Alliance: { races: { Human: { classes: ['Mage', 'Bard'] } } } },
    });
  });
});

describe('the armory link of a character', () => {
  const link = (name: string, lastName: string, region = 'EU', server = 'RP') =>
    armoryLinkFor('Forever', { name, lastName, region, server });

  // As the armory's own search links them (checked on worldofwarcraft.blizzard.com, 2026-12-05):
  // /forever/eu/armory/character/shivan-darkwhisp, zo%C3%AB-k%C3%A9res.
  it('is the character’s page by region, first name and last name', () => {
    assert.equal(
      link('Shivan', 'Darkwhisp'),
      'https://worldofwarcraft.blizzard.com/forever/eu/armory/character/shivan-darkwhisp',
    );
    assert.equal(
      link('Shivan', 'Darkwhisp', 'US'),
      'https://worldofwarcraft.blizzard.com/forever/us/armory/character/shivan-darkwhisp',
    );
  });

  it('keeps accents, encoded and in lower case (Saldana and Saldaña are two characters)', () => {
    assert.equal(
      link('Zoë', 'Kéres'),
      'https://worldofwarcraft.blizzard.com/forever/eu/armory/character/zo%C3%AB-k%C3%A9res',
    );
    assert.notEqual(link('Zoë', 'Saldana'), link('Zoë', 'Saldaña'));
    assert.equal(link('ÉLODIE', 'ØSTBY'), link('élodie', 'østby'));
    // The same name typed with a combining accent (e + ¨) is the same character.
    assert.equal(link('Zoe\u0308', 'Ke\u0301res'), link('Zoë', 'Kéres'));
    assert.equal(link(' Zoë ', ' Kéres '), link('Zoë', 'Kéres'));
  });

  it('is the same on every server of a region: Forever’s address has no rule set', () => {
    // Each server is its own rule set in the armory (Roleplay, PvP, Normal…), yet a character's
    // name is the region's: the armory addresses it by region and name only.
    const servers = serversOf('Forever', 'EU');
    assert.deepEqual(
      new Set(servers.map((server) => armoryRulesetOf('Forever', 'EU', server))).size,
      servers.length,
    );
    for (const server of servers) {
      assert.equal(
        link('Zoë', 'Kéres', 'EU', server),
        'https://worldofwarcraft.blizzard.com/forever/eu/armory/character/zo%C3%AB-k%C3%A9res',
      );
    }
  });

  it('fills {server} as the server in lower case with hyphens, for an armory with realms', () => {
    const game = getGame('Forever')!;
    const template = game.armoryLink;
    try {
      (game as { armoryLink?: string }).armoryLink =
        'https://armory.example/{region}/{server}/{name}-{lastName}';
      assert.equal(
        link('Zoë', 'Kéres', 'US', 'RP-PVP'),
        'https://armory.example/us/rp-pvp/zo%C3%AB-k%C3%A9res',
      );
    } finally {
      (game as { armoryLink?: string }).armoryLink = template;
    }
  });

  it('addresses the character as the armory lookup does (the same name, the same address)', () => {
    assert.equal(armoryCharacterSlug('Zoë', 'Kéres'), 'zo%C3%AB-k%C3%A9res');
    assert.equal(armoryCharacterSlug('Shivan', 'Darkwhisp'), 'shivan-darkwhisp');
    assert.equal(armoryCharacterSlug('Merric', ''), 'merric', 'no last name: no dash');
    assert.equal(armoryCharacterSlug('Merric', '  '), 'merric');
    assert.ok(link('Zoë', 'Kéres')!.endsWith(`/${armoryCharacterSlug('Zoë', 'Kéres')}`));
  });

  it('links a stored character by its own version, region and name; none while pending', () => {
    const zoe = {
      gameVersion: 'Forever',
      region: 'US',
      realm: 'RP-PVP',
      firstName: 'Zoë',
      lastName: 'Kéres',
    };
    assert.equal(
      characterArmoryLink(zoe),
      'https://worldofwarcraft.blizzard.com/forever/us/armory/character/zo%C3%AB-k%C3%A9res',
    );
    assert.equal(characterArmoryLink({ ...zoe, gameVersion: 'Retail' }), null);
    const game = getGame('Forever')!;
    try {
      (game as { armoryPending?: boolean }).armoryPending = true;
      assert.equal(characterArmoryLink(zoe), null, 'the armory does not exist yet');
    } finally {
      delete (game as { armoryPending?: boolean }).armoryPending;
    }
  });

  it('gives the armory namespace of a version for a region, null without one', () => {
    assert.equal(armoryNamespaceFor('Forever', 'EU'), 'profile-forever-eu');
    assert.equal(armoryNamespaceFor('Forever', 'US'), 'profile-forever-us');
    assert.equal(armoryNamespaceFor('Retail', 'EU'), null);
  });

  it('is null for a version with no template or that we do not know', () => {
    assert.equal(
      armoryLinkFor('Retail', { name: 'A', lastName: '', region: 'EU', server: 'PVE' }),
      null,
    );
  });
});

describe('the Warcraft Logs link of a character', () => {
  const link = (name: string, lastName: string, region = 'EU', server = 'RP') =>
    logsLinkFor('Forever', { name, lastName, region, server });

  // As Forever's own Warcraft Logs addresses a character (the link Sérgio gave, 2026-12-12):
  // forever.warcraftlogs.com/character/eu/roleplay/shivan%20darkwhisp.
  it('is the character’s page by region, realm and whole name', () => {
    assert.equal(
      link('Shivan', 'Darkwhisp'),
      'https://forever.warcraftlogs.com/character/eu/roleplay/shivan%20darkwhisp',
    );
    assert.equal(
      link('Shivan', 'Darkwhisp', 'US'),
      'https://forever.warcraftlogs.com/character/us/roleplay/shivan%20darkwhisp',
    );
  });

  it('has the realm in it, under the name the armory gives the rule set', () => {
    // Unlike the armory, the realm is part of the address: the stored server is 'RP', the realm
    // Warcraft Logs and the armory name is Roleplay.
    const realms: Record<string, string> = {
      RP: 'roleplay',
      PVP: 'pvp',
      'RP-PVP': 'roleplay-pvp',
      PVE: 'normal',
      Hardcore: 'hardcore',
    };
    for (const server of serversOf('Forever', 'EU')) {
      assert.equal(
        link('Shivan', 'Darkwhisp', 'EU', server),
        `https://forever.warcraftlogs.com/character/eu/${realms[server]}/shivan%20darkwhisp`,
        server,
      );
      assert.equal(
        realms[server],
        armoryRulesetOf('Forever', 'EU', server)!.toLowerCase().replace(/ /g, '-'),
        `${server} is the armory's rule set`,
      );
    }
  });

  it('is the whole name in one segment: the first name alone is never the address', () => {
    assert.equal(fullNamePart('Shivan', 'Darkwhisp'), 'shivan%20darkwhisp');
    assert.equal(fullNamePart('Merric', ''), 'merric', 'no last name: nothing to join');
    assert.equal(fullNamePart('Merric', '  '), 'merric');
    assert.ok(link('Shivan', 'Darkwhisp')!.endsWith(`/${fullNamePart('Shivan', 'Darkwhisp')}`));
  });

  it('keeps accents, encoded and in lower case, as the armory link does', () => {
    assert.equal(
      link('Zoë', 'Kéres'),
      'https://forever.warcraftlogs.com/character/eu/roleplay/zo%C3%AB%20k%C3%A9res',
    );
    assert.notEqual(link('Zoë', 'Saldana'), link('Zoë', 'Saldaña'));
    assert.equal(link('ÉLODIE', 'ØSTBY'), link('élodie', 'østby'));
    assert.equal(link('Zoe\u0308', 'Ke\u0301res'), link('Zoë', 'Kéres'));
    assert.equal(link(' Zoë ', ' Kéres '), link('Zoë', 'Kéres'));
  });

  it('links a stored character by its own version, region, server and name', () => {
    const zoe = {
      gameVersion: 'Forever',
      region: 'US',
      realm: 'RP-PVP',
      firstName: 'Zoë',
      lastName: 'Kéres',
    };
    assert.equal(
      characterLogsLink(zoe),
      'https://forever.warcraftlogs.com/character/us/roleplay-pvp/zo%C3%AB%20k%C3%A9res',
    );
    assert.equal(characterLogsLink({ ...zoe, gameVersion: 'Retail' }), null);
  });

  it('is null for a version with no template, and for a server we do not know', () => {
    assert.equal(
      logsLinkFor('Retail', { name: 'A', lastName: 'B', region: 'EU', server: 'PVE' }),
      null,
    );
    // No rule set for it, so no realm to put in the address: better no link than a wrong one.
    assert.equal(link('Shivan', 'Darkwhisp', 'EU', 'Nowhere'), null);
  });
});

describe('asking about a version', () => {
  it('lists the classes of a version, and knows a class of any version', () => {
    assert.deepEqual(classesOf('Forever').sort(), [
      'Druid',
      'Hunter',
      'Mage',
      'Paladin',
      'Priest',
      'Rogue',
      'Shaman',
      'Warlock',
      'Warrior',
    ]);
    assert.deepEqual(classesOf('Retail'), []);
    assert.equal(isWowClass('Warrior'), true);
    assert.equal(isWowClass('Bard'), false);
  });

  it('gives the roles of a class: those of its specializations, in the usual order', () => {
    assert.deepEqual(rolesOfClass('Forever', 'Druid'), [
      'Tank',
      'Healer',
      'Melee DPS',
      'Ranged DPS',
    ]);
    assert.deepEqual(rolesOfClass('Forever', 'Mage'), ['Ranged DPS']);
    assert.deepEqual(rolesOfClass('Forever', 'Paladin'), ['Tank', 'Healer', 'Melee DPS']);
    // A Survival hunter can be melee, so the class offers both kinds of DPS.
    assert.deepEqual(rolesOfClass('Forever', 'Hunter'), ['Melee DPS', 'Ranged DPS']);
    // Nothing is known about an unknown class or version: every role is allowed.
    assert.deepEqual(rolesOfClass('Forever', 'Bard'), []);
    assert.deepEqual(rolesOfClass('Retail', 'Mage'), []);
  });

  it('lists the servers of a version per region, none when it is not there', () => {
    assert.deepEqual(serversOf('Forever', 'EU'), ['RP', 'PVP', 'RP-PVP', 'PVE', 'Hardcore']);
    assert.deepEqual(serversOf('Forever', 'US'), ['RP', 'PVP', 'RP-PVP', 'PVE', 'Hardcore']);
    assert.deepEqual(serversOf('Retail', 'EU'), []);
  });

  it('gives the rule set a server enforces, by name, not by the server picked', () => {
    assert.equal(ruleSetOf('Forever', 'EU', 'RP'), 'RP');
    assert.equal(ruleSetOf('Forever', 'EU', 'PVE'), 'Normal');
    assert.equal(ruleSetOf('Forever', 'EU', 'Hardcore'), 'Hardcore');
    assert.equal(ruleSetOf('Forever', 'EU', 'Nowhere'), undefined);
    assert.equal(ruleSetOf('Retail', 'EU', 'RP'), undefined);
  });

  it('gives what the armory calls a server’s rule set, else the rule set itself', () => {
    assert.equal(armoryRulesetOf('Forever', 'EU', 'RP'), 'Roleplay');
    assert.equal(armoryRulesetOf('Forever', 'US', 'RP-PVP'), 'Roleplay PvP');
    assert.equal(armoryRulesetOf('Forever', 'EU', 'PVE'), 'Normal');
    assert.equal(armoryRulesetOf('Forever', 'EU', 'Hardcore'), 'Hardcore', 'not in the armory yet');
    assert.equal(armoryRulesetOf('Forever', 'EU', 'Nowhere'), undefined);
  });

  it('supports bios only for a guild on an RP rule-set server', () => {
    assert.equal(supportsBios('Forever', 'EU', 'RP'), true);
    assert.equal(supportsBios('Forever', 'EU', 'RP-PVP'), true, 'roleplay too');
    assert.equal(supportsBios('Forever', 'US', 'RP-PVP'), true);
    assert.equal(supportsBios('Forever', 'EU', 'PVP'), false);
    assert.equal(supportsBios('Forever', 'EU', 'PVE'), false);
    assert.equal(supportsBios('Retail', 'EU', 'RP'), false);
  });

  it('resolves a server from a URL of any case to its exact stored casing', () => {
    assert.deepEqual(resolveServer('forever', 'eu', 'rp'), {
      gameVersion: 'Forever',
      region: 'EU',
      realm: 'RP',
    });
    assert.deepEqual(resolveServer('FOREVER', 'EU', 'Hardcore'), {
      gameVersion: 'Forever',
      region: 'EU',
      realm: 'Hardcore',
    });
  });

  it('is undefined for a version, region or server that does not exist', () => {
    assert.equal(resolveServer('nope', 'eu', 'rp'), undefined);
    assert.equal(resolveServer('forever', 'mars', 'rp'), undefined);
    assert.equal(resolveServer('forever', 'eu', 'nope'), undefined);
  });

  it('takes the last-name rule from the version’s config: only a version that says so has last names', () => {
    assert.equal(requiresLastName('Forever'), true);
    assert.equal(requiresLastName('Something else'), false);
    assert.match(lastNameRequiredMessage('Forever'), /Forever.*last name.*Name-Lastname/);
  });

  it('only lists, in the Forever config, races with classes the version has', () => {
    const forever = getGame('Forever');
    assert.ok(forever);
    for (const [faction, { races }] of Object.entries(forever.factions)) {
      for (const [race, { classes }] of Object.entries(races)) {
        for (const name of classes) {
          assert.ok(name in forever.classes, `${faction} ${race}: ${name}`);
        }
      }
    }
  });
});
