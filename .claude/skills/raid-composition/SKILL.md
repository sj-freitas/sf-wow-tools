---
name: raid-composition
description: Use when working on how many tanks, healers and DPS a raid takes, or on who gets picked for a raid — the raid setup's Autosort filling the groups to the event's raid size, an event's raid size (5, 10, 20, 40), flex players who can change role, the ranged/melee split, Officers' priority, or the prompt that switches someone's role. Sérgio's composition per raid size and the rules for picking people.
---

# Raid composition

What a raid of each size wants, as Sérgio set it on 2026-12-14, and how the setup's Autosort
picks people from the bench to match. The code is `discord/assistant-backoffice/src/signup/`
(`raidCompositionRules.ts`, `raidComposition.ts`); the long version is `raidComposition.md` there.

## Per raid size

| Size | Tanks                                        | Healers                      | DPS      |
| ---- | -------------------------------------------- | ---------------------------- | -------- |
| 10   | 1, **+1 flex** (2 permanent tanks is OK too) | 2, **+1 flex** (recommended) | the rest |
| 20   | 2, **+2 flex**                               | 3, **+2 flex**               | the rest |
| 40   | 2, **+2 flex**                               | 6, **+3 flex**               | the rest |
| 5    | 1 (assumed: Sérgio gave no 5-man)            | 1 (assumed)                  | 3        |

- **Flex** is someone who can change role if it comes to it: a DPS whose character also tanks
  or heals, or a permanent extra tank or healer. Not a seat of its own: a preference among the DPS.
- **DPS**: usually **60% ranged, 40% melee**, rounded. One kind running short is filled from the
  other: a preference, not a rule.

## Picking people

- An event has a **raid size** (5, 10, 20 or 40; 40 by default, which is every event made
  before). The setup still shows 8 groups; only Autosort uses the size.
- Who is already in one of the raid's groups **stays**: Autosort only tops up to the size. The
  raid's groups are those that hold the size, from group 1 (groups 1–4 for a 20-man): anyone in
  a **later group stands by**, and Autosort leaves them out of everything (the pick, the sort,
  Pally Power, the buffs, the boss scripts). Sérgio, 2026-12-14: someone in group 5 of a 20-man
  had been given a dispel.
- **Officers first** (the guild's Officer role in its main Discord server), then the event's own
  **pseudo-random order**, seeded by the event's id, so the same event always gives the same
  pick. In between: Available or Late before Tentative (my tie-break, not Sérgio's), and among DPS,
  whoever adds a flex player still wanted.
- **Short of tanks or healers**, Autosort can switch someone whose character plays that role, but
  it **asks first** ("we might want to go with 1 tank"): each switch can be unticked, and a
  declined seat goes to a DPS.

## Keeping it true

When Sérgio changes a number or a rule, change `raidCompositionRules.ts` (or `pickRaid`), its
tests (`raidComposition.test.ts`), `raidComposition.md` and this skill together. Who buffs what in
the raid that results is the **forever-buffs** skill.
