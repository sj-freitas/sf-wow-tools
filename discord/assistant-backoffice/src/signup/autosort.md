# The raid setup's Autosort

The **Autosort** button (the wand) on an event's Raid setup tab does five things, in order. It was
called the Magic wand at first, and only did step 2.

1. **Fills the raid up to its size** (`raidComposition.md`): the event's **Raid size** (5, 10, 20
   or 40, in the event's form) says how many people, and so how many groups of 5 the setup has
   (4 for a 20-man). Whoever is already in them stays. In an event **split into teams**, it fills
   the team shown, and everything below is that team's: anyone in another team's groups is left
   where they are and out of every step here. In an event with **several raids**, it is the raid
   shown, with its own size, groups and bench: the other raids' groups don't count. The
   bench (shared by the teams) fills the places left with the tanks, healers and DPS that size wants, Officers first,
   then in the event's own pseudo-random order. Short of tanks or healers, it **asks** before
   switching anyone whose character also plays one (a dialog with a box ticked per switch:
   untick to go with fewer, Cancel to stop).
2. **Sorts the groups** by a list of rules (below): who goes with whom. Then it numbers them:
   melee and tanks first, then ranged DPS, then healers.
3. **Sets Pally Power** from the groups, as the Pally Power drawer's Suggest does
   (`blessings.md`).
4. **Writes which shaman drops which raid totem** as the team's **Totems** assignment: the API
   works it out (`assistant-api/src/game/raid-scripts/totems.md`), with step 5. It owns that one assignment (`pluginKey` "autosort-buffs"): running Autosort again
   rewrites it, never adds a second. If it was edited by hand since, Autosort asks before writing
   over it.
5. **Writes the raid's assignments**, one per boss, when the raid's location names one of the
   version's raids (in an event with one raid, its name can too): the API runs that raid's scripts on the new groups (who removes which
   debuff, who interrupts, who does a job, as the **forever-raid-bosses** skill says;
   `assistant-api/src/game/raid-scripts/README.md`). Owned the same way (`pluginKey`
   "raid/<raid>/<boss>"), and the same question before writing over any edited by hand. What a
   script couldn't do ("Only 1 of 2 to interrupt Shriek") ends the note.

The groups save by themselves a moment later, like a drag. A note over the page then says how it
came out ("Picked 7 from the bench (2 Officers first). Tanks 1/1, … With a Shaman: Healers 3/3.
Totems: 3 of 3."). The setup's help text says all this (the tap route on a phone, where
there is no hover). Export for addon carries the Totems assignment, with the event's others, to
Raid Sort, which posts them as raid warnings.

| File                                            | What it is                                                                   |
| ----------------------------------------------- | ---------------------------------------------------------------------------- |
| `raidCompositionRules.ts`                       | **What each raid size wants**: the only file to edit to change step 1.       |
| `raidComposition.ts`, `raidComposition.test.ts` | Step 1 (`pickRaid`, `describePick`) and its tests.                           |
| `raidGroupRules.ts`                             | **The rules** of step 2: the only file to edit to change who goes with whom. |
| `raidGroups.ts`, `raidGroups.test.ts`           | Step 2 (`arrangeGroups`, `describeArrangement`) and its tests.               |
| `RoleSwitchDialog.tsx`                          | Step 1's question about switching roles.                                     |
| `SetupEditor.tsx`                               | The button (`autosort`), which runs the steps, and the setup's help text.    |

The API side: `GET …/events/:id/officers` (who the Officers are, for step 1) and
`POST …/events/:id/raid-assignments` (steps 4 and 5, `runRaidAssignments`).

## When someone signs off

When someone in the raid's groups signs off (Absent: in Discord, on their page, or set by an
organiser) and one of Autosort's assignments (steps 4 and 5) gave them a job, the API
(`assistant-api/src/signup/signup-sign-off.service.ts`, rules in `sign-off.ts`), on its own:

1. **Pulls someone from the bench into their place**, in their team: someone signed up as the
   same role, on the bench (which the teams share). Of those, the same class first (they can take
   over the job), then as step 1 picks: Officers, Available or Late before Tentative, then the
   event's own order. Nobody of that role on the bench: nobody is pulled, and the jobs go to those
   already in the raid.
2. **Writes Autosort's assignments again** from the groups as they are now, as steps 4 and 5 do
   (that team's only, in a split event).
   Those already posted in Discord are edited there; one with nothing left to say goes, with its
   message. Any edited by hand is left as it is, even if it names whoever signed off.

The setup post follows the groups. Someone who signs off without a job in them changes nothing
here: their place is left empty, as before.

Tests: `npm test` in `discord/assistant-backoffice`.

## Step 2: sorting the groups

### The rules today

Most important first, as Sérgio set them on 2026-12-10:

1. **Mana users should have a Shaman**: Healers, then Mages, Hunters and Warlocks.
2. **Mana users should have a Shadow Priest** (a Priest signed up as DPS): Healers, then Mages,
   Shamans, Hunters and Warlocks.
3. **Each group should have a Paladin**, ideally. Nice to have, not urgent.

### How Autosort weighs them

The rules become a list of **goals**, in order: one per entry in each `with` rule's `for` list
("Healers with a Shaman", "Mages with a Shaman", …, "Healers with a Shadow Priest", …), then one per
`every-group` rule ("groups with a Paladin"). Each goal is a count to make as high as it can.

**An earlier goal always wins over any number of later ones.** Example: one Shaman, one Shadow
Priest, three Healers and a Mage, in groups of five. Autosort puts the Mage in the Shaman's group
(goal 2), even though that leaves the Shadow Priest out and no Healer gets one (goal 5).
To make a later goal count more, move it up the list.

More details:

- **First match only:** a person counts for the first entry of a rule's `for` list they match. A
  Restoration Shaman is a Healer in rule 2, not a Shaman.
- **Covering yourself:** a person who is a provider covers themself. A Restoration Shaman always
  "has a Shaman".
- **Spreading:** providers spread out by themselves when one group can't hold everyone they help.
  That's how two Shamans end up in two groups.
- **Group count:** Autosort uses as few groups as hold everyone, from group 1 (10 people make 2
  groups of 5). The event's raid size decides how many people there are (step 1), so a 10-man
  fills groups 1 and 2.
- **Ties:** among equally good arrangements, it keeps the one that moves the fewest people out of
  their group, so rules that don't mind leave people with whom they were.
- **Group numbers:** the groups are then numbered by what most of each is, from group 1: melee
  and tanks (tanks count with the melee), then ranged DPS, then healers. A tie goes to the earlier
  one. Within a side, the group with more of it comes first, then the one with more tanks. Sérgio
  set it on 2026-12-17; it is `GROUP_ORDER` in `raidGroupRules.ts`. A group can change number
  without anyone in it moving.
- **A raid that splits by group** (Onyxia: odd groups left, even groups right; any raid whose
  assignments have a `sides` script, `splitsBySides` in `raids.ts`): Autosort first shares the
  people between the odd and the even groups, as many tanks, healers, melee and ranged on each side
  (and, within a role, of each class, so the Shamans and Paladins split too). An odd one out goes
  to the side with fewer of that role, then fewer people, then the odd side; who goes is whoever is
  on that side already. Then each side's groups are sorted by the rules and numbered as above, the
  odd side's as 1, 3, 5, 7 and the even's as 2, 4, 6, 8: groups 1 and 2 are each side's melee and
  tanks. Its message adds "Odd and even groups: tanks 1/1, healers 4/4, …". Sérgio, 2026-12-18:
  "try to make the groups balanced since the raid splits" (`arrangeSides` in `raidGroups.ts`).
- **Order within a group:** tanks, then healers, ranged and melee.
- **Same result every time:** besides the current groups, it tries 24 random starts with a fixed
  seed, so the same groups always give the same result. A 40-person raid takes about 0.1 s.

### Changing the rules

Edit `RAID_GROUP_RULES` in `raidGroupRules.ts`:

- **Reorder** the rules, or the entries of a `for` list, to change what matters most.
- **Who** is a `Who`:
  - `label` is what the note says.
  - `classes` are class names exactly as in the game config
    (`discord/assistant-api/src/game/<version>/config.ts`: `Shaman`, `Priest`, …).
  - `roles` are the sign-up roles: `TANK`, `HEALER`, `RANGED_DPS`, `MELEE_DPS`.
  - Leave a field out to mean "any". A Shadow Priest is `classes: ['Priest']` with the DPS roles.
- **Kinds:**
  - `with`: everyone in `for` wants a `provider` in their group.
  - `every-group`: each group wants a `provider`.
  - A new kind needs:
    - its type in `GroupRule`;
    - its goal in `scorer`, plus its result in `resultsOf` and `describeArrangement`, all in
      `raidGroups.ts`;
    - a test.
- **`why`** is one sentence on what the rule is for. The setup's help text shows it, so keep it
  short and plain.

Then:

- **Tests:** update or add tests in `raidGroups.test.ts` for what changed. The tests name what each
  rule should do, so a rule change usually changes one of them.
- **Docs:** update "The rules today" above.
- **Checks:** run `npm test`, `npx tsc -b`, `npm run lint` and `npm run build` in
  `discord/assistant-backoffice`.
