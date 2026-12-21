# The raid setup's Pally Power config

The **Pally Power** button on an event's Raid setup tab opens a drawer where each paladin in the
groups gets a blessing per class, and any player can get one of their own. It saves with the setup,
goes out in **Export for addon**, and in game the GuildAssistant RaidSort addon's **Send Blessings**
loads it into PallyPower and sends it to every paladin in the raid
(`addons/Raidsort/README.md`).

**Suggest** fills the whole thing in from who is in the groups. Nothing it decides is final: the
drawer is the same drawer afterwards, and the organiser changes whatever they like.

| File                    | What it is                                                                 |
| ----------------------- | -------------------------------------------------------------------------- |
| `blessingRules.ts`      | **The rules**: the only file to edit to change what Suggest does.           |
| `blessingPlan.ts`       | How Suggest applies them (`planBlessings`) and its note (`describePlan`).    |
| `blessingPlan.test.ts`  | Its tests: `npm test` in `discord/assistant-backoffice`.                    |
| `blessings.ts`          | The blessings themselves, and which ones a version has (`blessingsOf`).      |
| `PallyPowerDrawer.tsx`  | The drawer and the Suggest button.                                           |
| `addonExport.ts`        | Writes it into the setup the addon reads, as `blessings`.                    |

## How Suggest decides

Every class wants its blessings **in an order** (`CLASS_BLESSINGS`), and the shape of that order is
always the same:

> the buff the class lives on (Wisdom or Might) → **Kings** → the other one, for a class that can
> use both.

The paladins **in the groups** are taken in setup order, and each hands out one step of that order:

| Paladins | What the raid gets                                                        |
| -------- | ------------------------------------------------------------------------- |
| 1        | Every class gets what it lives on: Wisdom for the mana users, Might for the rest. |
| 2        | Kings on top of it.                                                        |
| 3        | The third want, where there is one: Hunters, Shamans, Druids and Paladins get Wisdom *and* Might. |
| 4+       | Nothing left to give; the extra paladins are left empty and the note says so. |

So a Warrior has two wants (Might, Kings) and a Hunter three (Wisdom, Kings, Might). Hunters and
Shamans prefer Wisdom to Might, which is why Might is their *third* want and only a third paladin
gets them both.

A paladin on the **bench** buffs nobody: only the groups are read. A class nobody brought is left
out, so the config stays as short as the raid is.

### Who wants something else

`ROLE_EXCEPTIONS` is for players whose **role** wants a different first blessing than their class
does: a Retribution paladin, a feral druid (bear or cat) and a hunter signed up as melee (Sérgio,
2026-12-21: "Hunters get wisdom if ranged but might if melee") want Might where their class gets
Wisdom. Only the first want is swapped, so a Retribution paladin ends up with Might, then Kings,
then Wisdom. These go out as PallyPower's own per-player assignments, which is exactly what they are
for.

A moonkin, a healing druid or a hunter signed up as ranged keeps Wisdom: the exception is by role,
not by class.

### Which blessings exist

A version's own config says which blessings its paladins have
(`paladinBlessings` in `assistant-api/src/game/<version>/config.ts`). **Forever has Wisdom, Might
and Kings only** — no Salvation, Light or Sanctuary, and Kings is a baseline spell there, so every
paladin can give it. A blessing the version doesn't have is dropped from every want list, so the
rules can name all of them and still be right everywhere.

## Changing the rules

Change `blessingRules.ts`, nothing else:

- **A class should want something else**: reorder its list. The first entry is what it lives on.
- **A role should get its own blessing**: add a `ROLE_EXCEPTIONS` entry (class, roles, what they
  want, and why).
- **A new blessing** (a version that has one): add it to the class lists that want it, and to that
  version's `paladinBlessings`.

Then update `blessingPlan.test.ts`: it covers one, two, three and four paladins, the role
exceptions, a version without a blessing, a class Pally Power has no column for, and that the same
groups always give the same answer.

## What to check by hand

The drawer and its note can't be checked here (see the **ui-rules** skill's four rules, and the
test ticket). In game, the thing to watch the first time is **names**: the config is sent under the
names the raid shows, which should be what PallyPower keys by.
