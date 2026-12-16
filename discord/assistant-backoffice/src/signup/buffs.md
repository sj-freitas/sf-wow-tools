# Autosort step 4: the Totems assignment

Once the groups are sorted, the setup's Autosort (`autosort.md`) works out which shaman drops
which raid totem in a WoW Forever raid and writes it as the event's **Totems** assignment: one line
per totem, the totem first ("Windfury Totem: Ulbrick Medulr"), with the Square raid marker after
its name in game (blue, like shamans). The game facts behind it, and what is still unverified, are
the repo's **forever-buffs** skill (`.claude/skills/forever-buffs/SKILL.md`). The rules are
`buffRules.ts`; `buffPlan.ts` applies them.

In game the assignment is one raid warning:

    [Totems] {square} Windfury Totem: Ulbrick Medulr / Strength of Earth Totem: Fearless Usagi / Grace of Air Totem: Enzef Stormcaller

and in Discord a `### Totems` post with each shaman tagged.

## What it assigns

**The raid totems** (Windfury, Strength of Earth, Grace of Air): one shaman each, never two of the
same element on one shaman (Windfury and Grace of Air are both Air), spread out: each goes to the
shaman with that element free who owns the fewest. Melee shamans first (the totems reach 30 yd),
then healers, then the rest. The note says which totem nobody in the groups can drop ("Totems: 2 of
3, nobody for Grace of Air Totem.").

## What it leaves out (Sérgio, 2026-12-16)

- **Everything but the shamans' raid totems**: the priests', druids' and mages' buffs, and the
  paladins' auras and blessings ("the paladin ones are hidden and handled by pally power": step 3
  and Raid Sort's Send Blessings).
- **Mana Spring** and the other Water totems for a group: they "don't need to be announced".
- **Resistance totems**: "Not any resistance totems now". When they come, they are per fight
  (Nature Resistance is Air, Frost Resistance Fire, Fire Resistance Water: each costs that slot).

Until 2026-12-16 this step wrote a **Buffs** assignment with all of those, a line per player. An
event whose Buffs assignment was written then keeps it until Autosort runs again; the new one is
Totems, under the same owner key (`autosort-buffs`), so it replaces it.

## Into the game

**Export for addon** writes every assignment of the event, Totems among them, as the setup's
`messages`: each packed into as few raid warnings as hold it, at most 255 bytes each, the marker
codes included (`raidWarning.ts`). Raid Sort's window (`/ga-rs`) lists them, and clicking one
posts its warnings (`addons/Raidsort/README.md`). The Assignments page shows them under **In
game**. The contract is `addons/dev/Raidsort/export.fixture.lua`, checked by `addonExport.test.ts`
and the addon's `core.spec.lua`.

## Changing it

- The totems, their order and who owns them first: `buffRules.ts`. How they are handed out:
  `planBuffs` in `buffPlan.ts`.
- When the game changes (a totem's reach), fix the **forever-buffs** skill first, with the date
  and the source, then the rules.
- Then: the tests in `buffPlan.test.ts` and this file. Run `npm test`, `npx tsc -b`,
  `npm run lint` and `npm run build` in `discord/assistant-backoffice`.
