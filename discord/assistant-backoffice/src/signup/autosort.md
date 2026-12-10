# The raid setup's Autosort

The **Autosort** button on an event's Raid setup tab rearranges the people already in the groups
by a list of rules. It doesn't touch the bench: **Fill from the bench** picks who goes, and Autosort
decides who goes with whom. Like a drag, the result saves by itself a moment later. A note over the
page then says how each rule came out ("With a Shaman: Healers 3/3, Warlocks 1/1."). It was
called the Magic wand at first.

It is an **experimental feature**: the button's tooltip says so, and so does the setup's help text
(the tap route on a phone, where there is no hover).

| File                 | What it is                                                                        |
| -------------------- | --------------------------------------------------------------------------------- |
| `raidGroupRules.ts`  | **The rules**: the only file to edit to change what Autosort does.                |
| `raidGroups.ts`      | How Autosort applies them (`arrangeGroups`) and the note (`describeArrangement`). |
| `raidGroups.test.ts` | Its tests: `npm test` in `discord/assistant-backoffice`.                          |
| `SetupEditor.tsx`    | The button, and the setup's help text, which lists the rules' `why`.              |

## The rules today

Most important first, as Sérgio set them on 2026-12-10:

1. **Mana users should have a Shaman**: Healers, then Mages, Hunters and Warlocks.
2. **Mana users should have a Shadow Priest** (a Priest signed up as DPS): Healers, then Mages,
   Shamans, Hunters and Warlocks.
3. **Each group should have a Paladin**, ideally. Nice to have, not urgent.

## How Autosort weighs them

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
  groups of 5).
- **Ties:** among equally good arrangements, it keeps the one that moves the fewest people out of
  their group. It also keeps the group numbers that match the most people, so rules that don't
  mind leave people where they are.
- **Order within a group:** tanks, then healers, ranged and melee.
- **Same result every time:** besides the current groups, it tries 24 random starts with a fixed
  seed, so the same groups always give the same result. A 40-person raid takes about 0.1 s.

## Changing the rules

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
