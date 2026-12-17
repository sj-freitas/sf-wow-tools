# The Totems assignment

Once the groups are sorted, the setup's Autosort (`assistant-backoffice/src/signup/autosort.md`,
step 4) has the API work out which shaman drops
which raid totem in a WoW Forever raid and writes it as the event's **Totems** assignment: one line
per totem, the totem first ("Windfury Totem: Ulbrick Medulr"), with the Square raid marker after
its name in game (blue, like shamans). The game facts behind it, and what is still unverified, are
the repo's **forever-buffs** skill (`.claude/skills/forever-buffs/SKILL.md`). Which totems is the
version's `raidTotems` (`game/forever/config.ts`); `totems.ts` hands them out. The API writes it
with the raid's own assignments (`runRaidAssignments`), so it can redo both on its own when someone
with a job signs off (`signup/signup-sign-off.service.ts`).

In game the assignment is one raid warning:

    [Totems] {square} Windfury Totem: Ulbrick Medulr / Strength of Earth Totem: Fearless Usagi / Nature Resistance Totem: Enzef Stormcaller

and in Discord a `### Totems` post with each shaman tagged.

## What it assigns

**The raid totems** (Windfury, Strength of Earth, Nature Resistance): one shaman each, never two of
the same element on one shaman (Windfury and Nature Resistance are both Air), spread out: each goes to the
shaman with that element free who owns the fewest. Melee shamans first (the totems reach 30 yd),
then healers, then the rest (`TOTEM_OWNER_ROLE_ORDER`). Autosort's note says which totem nobody in the groups can drop ("Totems: 2 of
3, nobody for Nature Resistance Totem."). Nature Resistance took Grace of Air's place on
2026-12-17 (Sérgio: "Nature Resistance on 3rd shaman - it's air totem").

## What it leaves out (Sérgio, 2026-12-16)

- **Everything but the shamans' raid totems**: the priests', druids' and mages' buffs, and the
  paladins' auras and blessings ("the paladin ones are hidden and handled by pally power": step 3
  and Raid Sort's Send Blessings).
- **Mana Spring** and the other Water totems for a group: they "don't need to be announced".
- **Other resistance totems**: "Not any resistance totems now" (2026-12-16), Nature Resistance
  aside since 2026-12-17. When they come, they are per fight (Frost Resistance is Fire, Fire
  Resistance Water: each costs that slot).

Until 2026-12-16 this step wrote a **Buffs** assignment with all of those, a line per player. An
event whose Buffs assignment was written then keeps it until Autosort runs again; the new one is
Totems, under the same owner key (`autosort-buffs`), so it replaces it. Until then the backoffice
worked it out itself (`buffPlan.ts`); it moved here so the API can redo it.

## Into the game

**Export for addon** writes every assignment of the event, Totems among them, as the setup's
`messages`: each packed into as few raid warnings as hold it, at most 255 bytes each, the marker
codes included (`assistant-backoffice/src/signup/raidWarning.ts`). Raid Sort's window (`/ga-rs`) lists them, and clicking one
posts its warnings (`addons/Raidsort/README.md`). The Assignments page shows them under **In
game**. The contract is `addons/dev/Raidsort/export.fixture.lua`, checked by the backoffice's
`addonExport.test.ts` and the addon's `core.spec.lua`.

## Changing it

- The totems and their order: `raidTotems` in the version's config (`game/forever/config.ts`).
  Who owns them first, and how they are handed out: `totems.ts` (`planTotems`).
- When the game changes (a totem's reach), fix the **forever-buffs** skill first, with the date
  and the source, then the rules.
- Then: the tests in `totems.spec.ts` and this file. Run `npm test`, `npm run lint` and
  `npm run build` in `discord/assistant-api`.
