# Autosort step 4: who buffs what

Once the groups are sorted, the setup's Autosort (`autosort.md`) works out who buffs what in a
WoW Forever raid and writes it as the event's **Buffs** assignment: one line per player with a
job, their jobs in it as what they do ("Tearyn buffs Fortitude, Spirit and Shadow Protection
(groups 1–2)", "Ulbrick drops Windfury Totem (raid) and Mana Spring Totem (group 1)"), each line
behind its class's raid marker (`BUFF_MARKERS`: priest Moon, druid Circle, mage Square, shaman
Triangle, paladin Diamond), which the raid warning shows as the icon. The game facts behind it, and what is still unverified, are the repo's
**forever-buffs** skill (`.claude/skills/forever-buffs/SKILL.md`). The rules are `buffRules.ts`;
`buffPlan.ts` applies them.

## What it assigns

1. **The big buffs by groups**: the raid's groups in even runs, one run per caster of the class
   (4 groups and 3 priests: 1–2, 3, 4). DPS take the bigger runs first, then healers, then tanks
   (a DPS has the free global cooldowns to rebuff someone who died), then setup order; more
   casters than groups: the rest have none.
   - **Priests**: **Fortitude, Spirit and Shadow Protection** (Sérgio, 2026-12-14).
   - **Druids**: **Gift of the Wild**, and **mages**: **Arcane Brilliance** (Sérgio, 2026-12-15:
     these big buffs reach a party, so they are split like the priests'; before, one caster and a
     backup for the raid).
2. (Gone: one caster and a backup for the raid, which Gift of the Wild and Arcane Brilliance had
   until 2026-12-15.)
3. **Raid totems** (Windfury, Strength of Earth, Grace of Air): one shaman each, never two of the
   same element on one shaman (Windfury and Grace of Air are both Air), spread out: each goes to
   the shaman with that element free who owns the fewest. Melee shamans first (the totems reach
   30 yd), then healers, then the rest.
4. **Per group**: each shaman's **Mana Spring** for their own group (a second shaman in the same
   group: **Healing Stream**, as the same totem twice doesn't stack).
5. **Paladin auras**, by what the paladin's group is:
   - a **melee group** (it has a tank or a melee DPS): an aura for that group, **Devotion**, then
     **Retribution**, then **Concentration** for a second and third paladin there;
   - a **caster group** (only ranged DPS and healers): a **resistance aura for the whole raid**
     (30 yd), the first nobody runs yet: **Shadow**, then **Fire**, then **Frost**. Devotion's
     armour does little for casters, and a resistance aura reaches everyone (Sérgio, 2026-12-14).
     Once all three are running, **Concentration**, then **Devotion**, for their own group.

   **Which resistances** follow the event's raid. There is no raid field yet: the event's
   location is free text, so `raids.ts` reads it (then the event's name) for one of the
   version's raids (`assistant-api/src/game/<version>/raids/`: a name, aliases such as "Hyjal",
   and the schools it wants resisted, most first). Its schools that have an aura (Shadow, Fire,
   Frost) go out in that order, and only those: Barrow Deeps wants frost, nature, arcane and
   fire, so Frost then Fire, and a third caster group's paladin runs Concentration. When the location names no raid the version
   knows, it is Shadow, then Fire, then Frost (`DEFAULT_RESISTANCES`), and Autosort's note says
   the location named none.

6. **Greater Blessings**: each paladin's line says what Pally Power has them give (step 3 sets it
   from the groups, as Suggest does). Raid Sort's Send Blessings sets them in PallyPower.

Not assigned: Battle Shout, Trueshot Aura, Leader of the Pack and Moonkin (being there is enough),
and the per-fight utility (Tremor, Poison or Disease Cleansing, Grounding, resistance totems). A shaman's free Earth or Air slot is theirs for those. The note says which raid buffs or
totems nobody in the groups can give ("Nobody for: Gift of the Wild").

An assignment holds at most 30 lines of 200 characters (the API's `assignment-lines.ts`); the plan
stays within that.

## Into the game

**Export for addon** writes every assignment of the event, Buffs among them, as the setup's
`messages`: each packed into as few raid warnings as hold it, at most 255 bytes each, the marker
codes included (`raidWarning.ts`). Raid Sort's window (`/ga-rs`) lists them, and clicking one
posts its warnings (`addons/Raidsort/README.md`). The Assignments page shows them under **In
game**. Buffs takes more than one: at 20 players, four. The contract is
`addons/dev/Raidsort/export.fixture.lua`, checked by `addonExport.test.ts` and the addon's
`core.spec.lua`.

## Changing it

- Who casts what, the totems, the auras and their order: `buffRules.ts`. How they are handed out:
  `planBuffs` in `buffPlan.ts`.
- When the game changes (a buff's reach, a talent), fix the **forever-buffs** skill first, with the
  date and the source, then the rules.
- Then: the tests in `buffPlan.test.ts` and this file. Run `npm test`, `npx tsc -b`,
  `npm run lint` and `npm run build` in `discord/assistant-backoffice`.
