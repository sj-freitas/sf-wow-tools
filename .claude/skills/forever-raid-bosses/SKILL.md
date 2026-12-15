---
name: forever-raid-bosses
description: Use when working on a WoW Forever raid's bosses — the guild's strategy for each boss (Hyjal Summit, Barrow Deeps), what the raid setup's Autosort assigns per boss (dispels, interrupts, spotters, any job), the raid files in discord/assistant-api/src/game/forever/raids/, or when Sérgio edits this skill and asks to apply it. His strategy is the only source, never a guide. Also who removes curses, poisons, diseases and magic, and who interrupts, best first.
---

# Forever's raid bosses: the guild's strategy

Sérgio's strategy, boss by boss, one file per raid, and the assignments that follow from it. He
edits these files to change or add assignments; the raid files in the API follow them.

- [hyjal-summit.md](hyjal-summit.md): Hyjal Summit (20), from his tactics posts.
- [barrow-deeps.md](barrow-deeps.md): Barrow Deeps (10); his post for it is still to come.

## Where the strategy comes from

His **tactics posts**, which the guild's Discord has in its raid tactics channel, and which the
**Guild Assistant** connector reads (Relic Hunters, `list_posts` with a query such as "Hyjal" or
"Tactics", then `get_post`). "Raid Tactics Root" is their table of contents. A raid's file here
says what its posts say, shortened, with what to assign. When he changes a post, or sends notes in
chat, the file here is updated from them (notes dated), then the raid file (Applying it, below).

## The one rule: only what is written here

A boss gets an assignment only when its section here asks for it. Nothing from fan guides, no
mechanic guessed from a boss's name, no tanks or jobs "it would surely want". Sérgio, 2026-12-14,
after Autosort had written tanks, tank swaps and jobs taken from guides: "Don't make up things I
didn't ask for." When a line here is unclear, or needs something no script can do, ask him rather
than writing something close.

A part marked _(guides)_ came from the December 2026 guides, not from him: keep it until he
replaces it, and don't add more like it. A part marked _(Wowhead)_ is a fact the post doesn't say
but the game's data does: a debuff's type (curse, poison, disease, magic) where the post only says
"dispel", from the spell's "Dispel type" on `wowhead.com/forever/spell=<id>`.

## Rules for every boss

Sérgio, 2026-12-14. They live in Forever's config (`discord/assistant-api/src/game/forever/config.ts`:
`cures`, `cureTotems`, `interrupts`), so a change here is a change there.

1. **Dispels: at most 3 per kind, one line, no groups.** "Ann, Bo and Cy remove Tortured Mind
   (curse)". A dispel is an instant global cooldown, easy to handle individually, so nobody gets
   groups. Never a tank.
2. **Curses: Boomkins and Resto druids first**, then mages, then other druids.
3. **Poisons: Poison Cleansing Totem**, which is why Autosort wants a shaman in each group: each
   group's shaman drops it. Someone from the poison list (druids, paladins, shamans) is named only
   when a group has no shaman, and the note after Autosort says which group.
4. **Magic** (priests, then paladins) and **diseases** (priests, paladins, shamans): this order is
   mine, not Sérgio's; change it here when he gives one. Healers first among the same class.
5. **Interrupts: Elemental shamans, rogues, warriors, Enhancement shamans**, in that order, and
   nobody else. Never a tank (mine: they are holding the boss).
6. **One job each on a boss** (mine, from Anara's "dedicated dispel for the tanks"): a boss's
   assignments are worked out in the order written, and someone named by an earlier one is asked
   again only when nobody else can. So a dedicated job goes first.

**Specs:** characters have no spec, so the role someone signed up as stands for it. A Boomkin is a
Druid signed up as ranged DPS, a Resto druid a Druid as healer, an Elemental shaman a Shaman as
ranged DPS, an Enhancement shaman a Shaman as melee DPS.

Who removes what is Classic's spells (Remove Curse, Cure Poison, Purify, Cleanse, Cure Disease,
Dispel Magic), not checked in Forever.

## Writing a boss

Each boss is a `##` section, in the order the raid usually kills them:

```markdown
## Kathris the Haunted

What we do: (the strategy, in Sérgio's words; optional)

Assignments:
- 2 interrupters on Shriek.
- Decurse: Tortured Mind.
```

The assignments, and the base script each becomes (`discord/assistant-api/src/game/raid-scripts/`,
its README has the options):

| Written as                                        | Script                                                                     |
| ------------------------------------------------- | -------------------------------------------------------------------------- |
| Decurse / Dispel magic / Cure poison / disease: X | `cures`, `type` and `debuff: 'X'` (rules 1 to 4)                           |
| … (n dispellers): X                               | the same, `count: n` (1 to 3; 3 when not said)                             |
| …: X — how                                        | the same, `detail: 'how'`, said after X: "remove X (magic) how"            |
| n interrupters (on X)                             | `interrupts`, `count: n`, `target`: X, else the boss                       |
| n hunters (any class): do X                       | `task`, `classes: ['Hunter']`, `count: n`, `task: 'do X'`                  |
| n ranged (or melee, healers): do X                | `task`, `roles`, `count`, `task`                                           |
| Tanks: X, Y                                       | `tanks`, `targets: ['X', 'Y']`, raid markers in that order (Skull, Cross…) |
| Tank swap on X                                    | `tank-swap`, `on: 'X'`                                                     |
| … (marker: Moon)                                  | any of these, `marker: 'MOON'`, in front of its lines instead of its own   |

Each job has its marker in front of its line, in Discord and in the raid warning: a dispel its
debuff's colour (magic Square, curse Diamond, poison Triangle, disease Circle), an interrupt the
Cross, any other job the Star. Say "(marker: …)" only to change one.

Anything else: ask, then add a script if it needs one (README: "Adding a script").

## Applying it

When Sérgio changes a raid's file here and asks to apply it:

1. Make `discord/assistant-api/src/game/forever/raids/<raid>.ts` say exactly what the file here
   says: its bosses in the same order, each boss's `assignments` in order, and nothing more. A
   boss with none has none.
2. Update the raid's test in `raid-scripts/raid-assignments.spec.ts` (what a sorted raid gets).
3. Run the API's tests, lint and build; commit, push and check the deploy (CLAUDE.md). Autosort
   writes the new assignments the next time someone presses it on an event at that raid.

The raid's resistances (what its paladins' auras are) are the **forever-buffs** skill's, and so
is the Buffs assignment.
