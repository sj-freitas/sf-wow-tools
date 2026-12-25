---
name: forever-raid-bosses
description: Use when working on a WoW Forever raid's bosses — the guild's strategy for each boss (Hyjal Summit, Barrow Deeps, Onyxia's Lair), what the raid setup's Autosort assigns per boss (dispels, interrupts, spotters, any job), the raid files in discord/assistant-api/src/game/forever/raids/, or when Sérgio edits this skill and asks to apply it. His strategy is the only source, never a guide. Also who removes curses, poisons, diseases and magic, and who interrupts, best first.
---

# Forever's raid bosses: the guild's strategy

Sérgio's strategy, boss by boss, one file per raid, and the assignments that follow from it. He
edits these files to change or add assignments; the raid files in the API follow them.

- [hyjal-summit.md](hyjal-summit.md): Hyjal Summit (20), from his tactics posts.
- [barrow-deeps.md](barrow-deeps.md): Barrow Deeps (10); his post for it is still to come.
- [onyxias-lair.md](onyxias-lair.md): Onyxia's Lair, from his notes in chat (2026-12-18).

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

Sérgio, 2026-12-14, and 2026-12-16 where dated. They live in Forever's config
(`discord/assistant-api/src/game/forever/config.ts`: `cures`, `cureTotems`, `interrupts`) and in
the scripts (`raid-scripts/scripts.ts`), so a change here is a change there.

1. **Dispels: 2 per kind, one line, no groups** (2026-12-16: "Let's keep it to 2 dispellers /
   decursers / etc per fight"), 3 at most when a boss says so. A dispel is an instant global
   cooldown, easy to handle individually, so nobody gets groups.
2. **Dispels go to healers first** (2026-12-16: "Avoid assigning it to melee, always assign it to
   a healer > ranged DPS > melee DPS > tanks"): by role first, then within a role by the class
   order below. A tank only when nobody else can.
3. **Curses: Boomkins and Resto druids first**, then mages, then other druids (within a role, rule
   2: a Resto druid comes before a Boomkin). **A boss can override this**, and two now do
   (Sérgio, 2026-12-21): Sylvestris Dusksong and Elder Minderel both want **mages first**, then
   balance druids, then healing druids. An order written in a boss's section beats rules 2 to 5
   for that boss only; the raid-wide order here is still the default.

   **A melee or tank druid is the last choice for what druids remove**, curses and poisons both
   (Sérgio, 2026-12-24: "when it comes to debuffs that druids can remove (curses and poisons) give
   melee DPS and Tank Druids the least amount of priority"). Rule 2's role order already did that
   for **curses** — a feral or bear druid comes after every healer and ranged DPS who can decurse,
   and mages are the only other class on that list — so the curse order above is unchanged.
   **Poisons** did change (rule 4): paladins and shamans are on that list too, and a feral or bear
   druid now comes behind the paladins and shamans **of their own role** as well.
4. **Poisons: Poison Cleansing Totem**, which is why Autosort wants a shaman in each group: each
   group's shaman drops it. Someone from the poison list is named only when a group has no shaman,
   and the note after Autosort says which group. That list is **druid, paladin, shaman** within a
   role (so a Resto druid before a paladin healer), **except a melee or tank druid, who comes after
   both** (rule 3): it ends with a bare druid, which is where a feral or bear one lands.
5. **Magic** (priests, then paladins) and **diseases** (priests, paladins, shamans): this class
   order is mine, not Sérgio's; change it here when he gives one.
6. **Interrupts: Elemental shamans, rogues, warriors, Enhancement shamans**, in that order, and
   nobody else. Never a tank (mine: they are holding the boss).
7. **One job each on a boss** (mine, from Anara's "dedicated dispel for the tanks"): a boss's
   assignments are worked out in the order written, and someone named by an earlier one is asked
   again only when nobody else can. So a dedicated job goes first.

## How an assignment reads

Sérgio, 2026-12-16: "simplify all assignements to Disease: name, name; Curse: name, name;
Interrupt (spell name): name, name", and "Add Dispel before". The job first, then who:

- **Dispels**: "Dispel Curse", "Dispel Poison", "Dispel Disease", "Dispel Magic". The debuff is
  said only where a boss has two dispels of one type, to tell them apart: "Dispel Magic (Lunar and
  Umbral Fire)" and "Dispel Magic (Lunar and Umbral Mark)".
- **Poison Cleansing Totem**: the totem's name.
- **Interrupts**: "Interrupt (Shriek)".
- **Any other job**: as written here, "Spot (Horrors)".

How and when ("once they've moved left") is the strategy, said in the posts, not the assignment.

- **In Discord only**: a job the post carries as a picture isn't said in the raid warning as well
  (the `map` script's tanks). The raid's file can put it in game too (`inGame`).
- **In game**, one raid warning per boss: the boss in brackets, its raid marker, then each job,
  " / " between them, players by character name (first and last):
  `[Kathris the Haunted] {diamond} Interrupt (Shriek): Wwolf Grimm, Effe Ill / Dispel Curse: Dat Otus, Kumen Lunaris`.
- **In Discord** (2026-12-16: "add the user tag instead of character name"): `### Kathris the
  Haunted`, then `**Interrupt (Shriek):** @Wwolf @Effe`, no markers or icons (no emojis). The tags
  ping only when the assignment's Ping switch is on.

  **Since 2026-12-21** a boss's post is `## <boss>`, and a line that carries a **category** goes
  under a `###` heading and reads as a sentence, the raid marker in front of it as the guild's own
  emoji (the bot uploads the marker icons itself, `ClassEmojiService.markersFor`) —

  ```
  ## Council of Thorns
  ### Tank assignments:
  - <:m_diamond:1234> **Baelin** tanked by <@1> healed by <@2>.
  ```

  Lines next to each other with the same category and subject are one sentence, so each job keeps
  its own line, players and place on the map. This reverses "no emojis" above for Discord posts.
  A line with no category reads as it always did.

- **In game, a sentence is its own raid warning** (2026-12-21): `{diamond} Baelin tanked by
  Shivan Darkwhisp healed by Cassian Sanctiel`, the markers as chat codes, character names, and
  no boss in brackets — the member is named already. The plain lines still pack into the
  `[Boss] {marker} Job: who / …` message, after them.

**Markers**: each assigned boss has its own raid marker after its name in game, written in its
section here ("Marker: Diamond"). Sérgio chose Old Gloomlurker Triangle and Kathris Diamond, and
the Totems Square ("since it's blue like shamans"); the others are mine, and he kept them.
Otherwise markers tag only bosses (2026-12-16: "Use target markers only for boss tagging"), so
tanks get none. Two exceptions he asked for: where the groups stand, Onyxia's sides (2026-12-18:
"1,3,5,7 = left {Star}"), and the Council of Thorns' four tanks, each tagged on the fight's map
(2026-12-20: "You can add a raid marker to that tank too"). Neither boss has a marker of its own
beside them.

**Which bosses, for now** (2026-12-16): a raid's file can list the bosses Autosort assigns, in
the order they're posted ("Assigned for now"). The others keep their assignments here for later.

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
| Decurse / Dispel magic / Cure poison / disease: X | `cures`, `type` and `debuff: 'X'` (rules 1 to 5)                           |
| … (n dispellers): X                               | the same, `count: n` (1 to 3; 2 when not said)                             |
| … in this boss's own order (mages first)          | the same, `who: ['Mage', { class: 'Druid', role: 'RANGED_DPS' }, …]`: replaces the raid-wide order for this boss, not sorted by role, and no totem |
| Resistance reminder: Armor & Shadow Aura          | `reminder`, `says: 'Armor Aura and Shadow Resistance Aura'`; Discord only unless `inGame` |
| n interrupters (on X)                             | `interrupts`, `count: n`, `target`: X, else the boss                       |
| n hunters (any class): Job                        | `task`, `classes: ['Hunter']`, `count: n`, `task: 'Job'`                   |
| n ranged (or melee, healers): Job                 | `task`, `roles`, `count`, `task`                                           |
| Tanks: X, Y                                       | `tanks`, `targets: ['X', 'Y']`; the first is the main tank, no markers     |
| n tanks on the map `m.png`: X {Diamond}, Y …      | `map`, `image: 'm.png'`, `spots: [{ target: 'X', x, y, align, marker: 'DIAMOND' }, …]`, the tank spots filled in the order written; Discord only unless `inGame` |
| A job on a map spot: "healed by a paladin healer" | the same, a spot with `want: [{ class: 'Paladin', role: 'HEALER' }, …]` (best first), `count`, `verb` and `category` |
| n of them on one spot (three ranged on Star)      | the same, `count: n`; `shared: true` where it is a place, not a job |
| …split between two spots (Star and Circle)        | the same, `split: 'ranged'` on both: one pool, divided as evenly as it allows |
| Whoever carries an attribute ("Tranq Shot")       | `want: [{ class: 'Hunter', attribute: 'Tranq Shot' }, { class: 'Hunter' }]` |
| Sides: odd groups X on Star, even Y on Square     | `sides`, `odd: { side: 'X', marker: 'STAR' }`, `even` the same             |
| n (class): Job on the main tank                   | `task`, `classes`, `count`, `task`, `on: 'main tank'`                      |
| Tank swap on X                                    | `tank-swap`, `on: 'X'`                                                     |
| Marker: Diamond (the boss's, under its name)      | the boss's `marker: 'DIAMOND'`                                             |
| Assigned for now: A, B (the raid's)               | the raid's `assign: ['A', 'B']`, in that order                             |
| Fought two ways ("Council 3 tanks")               | the boss's `strategies: [{ name, assignments }, …]`, **the first the default**; what every way has in common stays in the boss's own `assignments`, which run after |
| This spot wants a warrior tank                    | that tank spot's `prefer: [{ class: 'Warrior', role: 'TANK' }]` — the first free tank that matches; write it after the spot that wants the raid's first tank |
| This spot wants the beefiest tank left            | that tank spot's `mostHealth: true` — of the tanks still free, the one with the most health in a stored gear snapshot (the armory's, so unbuffed); where none of them has a snapshot it falls back to `prefer`, then to the first free tank. The spots are filled in the order written, so put the spot where its turn comes |
| Mark the boss in game as well                     | that spot's `marks: [{ name: 'Baelin Ashleaf', marker: 'DIAMOND' }]` — the name the **game** gives the mob; Raid Sort puts the marker on when the message is posted |

Anything else: ask, then add a script if it needs one (README: "Adding a script").

A **map** is a picture of the fight in `discord/assistant-api/src/game/forever/maps/`, and the
spots' `x` and `y` are that picture's own pixels, from its top left — `y` being the **baseline**
of the spot's first name. Autosort writes each name on its spot and puts the picture under the
boss's post in Discord. It is drawn once and then left as it is; **Redraw map** on the assignment
draws it again from that assignment's own lines, so switching who is on a line changes who is on
the picture.

Since 2026-12-21 the picture carries its own raid markers, role icons and boss names (Sérgio's
PowerPoint), so the API writes **nothing but the names**, in Liberation Sans Bold. A spot says
whether its point is the name's left edge, its right edge or its middle (`align`), so the name
always grows away from the art beside it, and `room` how many pixels it has before it would run
into something — a longer name is written smaller rather than over the icons (Sérgio, 2026-12-21:
"avoid overlap of the names with the icons, make the font smaller if you have to"). `ink` is the
colour: `light` on a dark picture, `dark` on a light one.

## Applying it

When Sérgio changes a raid's file here and asks to apply it:

1. Make `discord/assistant-api/src/game/forever/raids/<raid>.ts` say exactly what the file here
   says: its bosses in the same order, each boss's `assignments` in order and its `marker`, the
   raid's `assign` as its "Assigned for now", and nothing more. A boss with none has none.
2. Update the raid's test in `raid-scripts/raid-assignments.spec.ts` (what a sorted raid gets).
3. Run the API's tests, lint and build; commit, push and check the deploy (CLAUDE.md). Autosort
   writes the new assignments the next time someone presses it on an event at that raid.

The raid's resistances are the **forever-buffs** skill's, and so is the Totems assignment.
