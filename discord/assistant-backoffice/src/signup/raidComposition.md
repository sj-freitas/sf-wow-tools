# Autosort step 1: filling the raid to its size

Before sorting the groups, the setup's Autosort (`autosort.md`) fills them up to the event's
**Raid size**, picking from the bench. The size is the event's (its form, a Recurring Event's
form, or the MCP `create_event` tool's `raidSize`): 5, 10, 20 or 40, default 40, which is every
event made before sizes. The setup always shows its 8 groups; only the wand uses the size.

## What each size wants

As Sérgio gave them on 2026-12-14 (`raidCompositionRules.ts`):

| Size | Tanks       | Healers     | DPS                      |
| ---- | ----------- | ----------- | ------------------------ |
| 5    | 1           | 1           | 3 (2 ranged, 1 melee)    |
| 10   | 1 (+1 flex) | 2 (+1 flex) | 7 (4 ranged, 3 melee)    |
| 20   | 2 (+2 flex) | 3 (+2 flex) | 15 (9 ranged, 6 melee)   |
| 40   | 2 (+2 flex) | 6 (+3 flex) | 32 (19 ranged, 13 melee) |

- **DPS** are the rest, about 60% ranged and 40% melee (`RANGED_SHARE`, rounded). When one kind
  runs out, the other fills in.
- **Flex**: someone who can change role if it comes to it: a DPS whose character also tanks or
  heals (its roles on the character page), or a permanent extra tank or healer ("2 permanent tanks
  is OK too"). Flex players don't get seats of their own: among DPS, Autosort prefers one who adds a
  flex player the raid still wants.
- The **5-man** row is an assumption (Sérgio gave 10, 20 and 40): one tank, one healer, three DPS,
  no flex.

## Who is picked

- Everyone **already in one of the raid's groups stays**, whatever their role: the groups that
  hold the size, from group 1 (`raidGroupCount`: groups 1–4 for a 20-man). Autosort only tops up
  to the size, and adds nobody when those groups already hold it.
- Anyone in a **later group stands by** (group 5 on, in a 20-man): not counted, not picked, not
  moved, and left out of the buffs and the raid's scripts. That's where to put someone who should
  come along without being in the raid.
- Tank seats first, then healer seats, from people **signed up** as one. Then the DPS seats.
- Among candidates for a seat, in this order:
  1. **Officers** (the guild's Officer role in its main Discord server: `GET
…/events/:id/officers`, asked only when the bench has someone to pick);
  2. **Available or Late** before Tentative (not asked for; it seemed the obvious tie-break);
  3. for a DPS seat, whoever adds a **flex** player still wanted;
  4. the event's own **pseudo-random order**: a hash of the event's id and the sign-up's
     (`seededRank`). The same event always picks the same people; another event, others.
- The absent are never picked (they can't be placed at all).

## Short of tanks or healers

When no one signed up as a tank (or healer) is left for a seat, Autosort looks for someone whose
character **also plays** that role, and asks before switching them (`RoleSwitchDialog`):

- someone **already in a group** first (they're in the raid anyway), else the bench;
- never a tank or healer (that would only move the gap), and never someone whose character's
  roles aren't known;
- as many as there are such seats, the best first.

Every switch starts ticked. **Untick** one to go without ("we go with one tank"): that seat then
goes to a DPS. **Cancel** stops Autosort altogether. A switch is the same as switching the role
from the name's menu: it is saved on the sign-up.

## Changing it

- The seats and flex counts: `RAID_COMPOSITION` in `raidCompositionRules.ts`. The ranged share:
  `RANGED_SHARE`. A new size also needs `RAID_SIZES` in the API (`src/signup/raid-size.ts`) and the
  backoffice (`signupApi.ts`).
- The order of preference: `pickRaid` in `raidComposition.ts`.
- Then: the tests in `raidComposition.test.ts`, this file, and the **raid-composition** skill
  (`.claude/skills/raid-composition/SKILL.md`). Run `npm test`, `npx tsc -b`, `npm run lint` and
  `npm run build` in `discord/assistant-backoffice`.
