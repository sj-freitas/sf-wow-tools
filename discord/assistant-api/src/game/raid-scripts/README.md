# Raid scripts: what Autosort assigns per boss

The raid setup's **Autosort** (the wand) ends by writing each boss's assignments: who removes
which debuff, who interrupts, who does a job. They come from the raid's config, and the API works
them out from the groups Autosort just arranged. **What each boss gets is Sérgio's**: the repo's
**forever-raid-bosses** skill (`.claude/skills/forever-raid-bosses/`) is the source, and a raid's
file says what it says and nothing more.

## How it fits together

**A boss fought more than one way.** A boss can carry `strategies`: each a `name` and its own
`assignments`, the **first being the default**. What every way has in common stays in the boss's
own `assignments`, which run after the strategy's. Autosort writes the default; the assignment
remembers which way it was written for (`SignupAssignment.strategy`), the backoffice offers the
others on it, and picking one writes that boss's assignment again and draws its picture
(`applyStrategy`). A later Autosort run keeps the way that was picked. Only the Council of Thorns
has two so far: "4 tanks" and "3 tanks" (Sérgio, 2026-12-21).

1. **A raid is a file**: `src/game/<version>/raids/<raid>.ts`, `defineRaid({...})`, listed in the
   version's `raids` (`config.ts`). It has a `name`, `aliases` (how an event's location may say
   it), `resistances` (the schools it wants resisted, forever-buffs skill), and its `bosses` in
   order. A boss lists its `assignments`: **base scripts by name, with options**, and its
   `marker`, the raid marker that tags its raid warning ("[Kathris the Haunted] {diamond}").
   `assign` lists the bosses Autosort assigns for now, in the order they're posted (Hyjal: seven,
   Sérgio's order); without it, every boss with assignments, in file order. The raid can have
   `assignments` of its own too, written "for the raid".
2. **An event names its raid in its location** (free text; then its name): "Hyjal", "hyjal
   summit - first clear". `raidOf` reads it as whole words, ignoring case and punctuation.
3. **Autosort calls** `POST …/events/:eventId/raid-assignments` with the groups it arranged
   (`raid-assignments.ts` → `planRaidAssignments`), for one team (`team`, 1 unless the event is
   split): only that team's groups are the raid, and its assignments are written for that team.
   The setup has as many groups as the raid size takes (`layoutOf`: 4 for a 20-man); someone
   placed past them from before is left out. Each boss with lines becomes **one
   assignment** "for the boss", titled after its scripts ("Interrupts, curses"), owned by Autosort
   under `raid/<raid>/<boss>`: running it again rewrites it. One edited by hand since is kept,
   and the backoffice asks before writing over it. One it has nothing for now (another raid, a
   boss nobody in the groups can cure) goes, unless edited by hand.
4. **What a script couldn't do** comes back as notes ("Kathris the Haunted: Only 1 of 2 to
   interrupt Shriek.") for Autosort's message.
5. **The Totems assignment** is written by the same call, first, whatever the raid
   (`totems.ts`, `totems.md`): which shaman drops which of the version's `raidTotems`.
6. **When someone with a job signs off**, the API pulls someone of the same role from the bench
   into their place and makes the same call itself on the groups as they are now
   (`signup/signup-sign-off.service.ts`; `assistant-backoffice/src/signup/autosort.md`, "When
   someone signs off").

## The base scripts (`scripts.ts`)

| Script       | Options                                                                                                           | Writes                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cures`      | `type`: curse, poison, disease or magic; `debuff`: its name; `count` (2, at most 3); `who`: this boss's own order | Where the version has a totem for it (`cureTotems`: poison), each group's first of that class drops it, on one line: "Poison Cleansing Totem: Ann, Bo". For the groups without one, or with no totem, `count` from the version's `cures` (`pickCurers`), on one line, no groups: "Dispel Curse: Ann, Bo".                                                                                                                                    |
| `interrupts` | `target`: what to interrupt; `count` (1)                                                                          | `count` from the version's `interrupts`, best first, on one line: "Interrupt (Shriek): Ann, Bo".                                                                                                                                                                                                                                                                                                                                             |
| `task`       | `task`: the job's name; `count` (1); `roles` (ranged, then melee DPS); `classes` (any); `on`: 'main tank'         | `count` players of those roles (and classes), on one line: "Spot (Horrors): Ann, Bo". With `on`, the main tank (the first tank) is the line's target: "Fear Ward Ann: Bo, Cy".                                                                                                                                                                                                                                                               |
| `tanks`      | `targets`: up to 8 names                                                                                          | A tank per target, in order, the first being the main tank: "Tank Onyxia: Ann". Then DPS whose character tanks (a flex, noted). No markers: they tag bosses only (Sérgio, 2026-12-16).                                                                                                                                                                                                                                                       |
| `map`        | `image`: a file in the version's `maps/`; `spots`: up to 16 (below); `size`; `ink`; `inGame`                      | A line and a place on the picture per spot, and **the fight's map with the names written on it**, under the post in Discord. A spot with no `want` is a **tank spot**, filled by the raid's tanks in the order the spots are written; one with `want` takes `count` players of the kinds it names, best first. A spot's marker tags its line, which is the one place a marker isn't a boss's. The lines are Discord's alone unless `inGame`. |
| `sides`      | `odd`, `even`: each `{ side, marker }`                                                                            | Where the groups stand, a line per side naming groups, not players: "Groups 1, 3, 5, 7: left {star}" (Onyxia). Only the groups someone is in.                                                                                                                                                                                                                                                                                                |
| `reminder`   | `says`: what to remind the raid of; `about` ("Resistances"); `inGame`                                             | One line that names nobody: "**Resistances: Armor Aura and Shadow Resistance Aura**". Discord's alone unless `inGame`. Nobody is used up by it.                                                                                                                                                                                                                                                                                              |
| `tank-swap`  | `on`: what forces the swap                                                                                        | "Tank first" for the first tank, "Taunt after each `on`" for the second. No raid uses it now.                                                                                                                                                                                                                                                                                                                                                |

**A picture, and lines Discord keeps to itself.** A script can ask for a map as well as lines
(`maps` in its output, `PlannedMap`): which of the version's maps, and the names on each spot of
it, in the map's own pixels. The plan is plain data; `map-drawing.ts` turns it into a PNG from the
version's `maps/` folder (`../maps.ts`), with nothing but Node's zlib behind it (`../images/`: a
PNG reader and writer, a TrueType reader, a text filler and a few drawing helpers).

**The base image carries everything but the names** (Sérgio, 2026-12-21): the raid markers, the
role icons and the boss names are drawn into the picture already, so the API writes only who is
on each spot, in Liberation Sans Bold (`images/fonts/`, SIL OFL 1.1). A spot says whether its
point is the name's left edge, right edge or middle (`align`), how much `room` it has before it
would run into the art (a longer name is written smaller), and it can hold several names, one
under the other. `ink` is the colour: light on a dark picture, dark on a light one.

**A spot of a `map`**, in full:

| Option                    | What it is                                                                                                                                                                                                                                                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `target`                  | What the line is about: "Baelin Ashleaf"                                                                                                                                                                                                                                   |
| `x`, `y`, `align`, `room` | Where the names go on the picture; `y` is the first one's baseline                                                                                                                                                                                                         |
| `marker`, `markers`       | The line's raid marker; `markers` for a spot that covers two bosses                                                                                                                                                                                                        |
| `marks`                   | The mobs those markers go on **in game**, by the name the game gives them: Raid Sort puts them there when the message is posted (`addonExport.ts` carries them)                                                                                                            |
| `category`                | The `###` heading its line sits under in Discord ("Tank assignments")                                                                                                                                                                                                      |
| `subject`, `verb`         | How it reads there: "**Baelin** tanked by @a". Without a `verb` the line stays plain                                                                                                                                                                                       |
| `task`                    | What the line says in game and in the backoffice; "Tank `<target>`" when left out                                                                                                                                                                                          |
| `count`                   | How many names, 1 by default                                                                                                                                                                                                                                               |
| `want`                    | Who stands there, best first: `{ class, role, attribute }` or a class's name. Left out, it is a tank spot                                                                                                                                                                  |
| `prefer`                  | On a tank spot, which tank it would rather have, best first (Mave a warrior)                                                                                                                                                                                               |
| `mostHealth`              | On a tank spot, take the beefiest tank still free rather than the next in order (Lady Starsong). Health is the best a character has been seen with in a tank spec, unbuffed, from the armory snapshots; with none known the spot falls back to `prefer` and the tank order |
| `shared`                  | A place, not a job: whoever is written here can still be given one on this boss                                                                                                                                                                                            |
| `split`                   | Spots named the same divide one pool between them, as evenly as it allows (Minderel's ranged)                                                                                                                                                                              |

**How the lines read in Discord** (Sérgio, 2026-12-21): a line with a `category` goes under a
`###` heading, and lines next to each other with the same category and subject become **one
sentence** — "{diamond} **Baelin** tanked by @a healed by @b." So a job keeps its own line, its
own players, its own place on the picture and its own line in the raid warning; only Discord
joins them up (`signup/assignment-lines.ts`, `renderLines`). A line with neither reads as it
always did, "**Dispel Curse:** @a @b". Autosort hangs the picture on the assignment as an image it owns (`generated` on
`signup_images`), **drawn once and then left alone** (Sérgio, 2026-12-20): a later run keeps the
picture that is there, whoever is in the groups by then, so a sign-off changes the lines but not
the picture. **Redraw map** on the assignment draws it again (`POST
…/assignments/:id/map`) — from the assignment's **own lines**, not from the groups, so a tank
swapped there by hand is the one on the picture: each spot takes whoever the line "Tank &lt;what is
tanked&gt;" names first, and a spot with no such line is left off. The images an officer uploaded
are left where they are, and a drawn one doesn't count towards their four. A line can be `discordOnly`, which keeps it out of the raid
warning in game and out of what Raid Sort exports: what a picture says needn't be read out too.

A line names the job, then who (Sérgio, 2026-12-16: less verbose). A dispel's debuff is said
only where the boss has two dispels of one type, to tell them apart: "Dispel Magic (Lunar and
Umbral Fire)" and "Dispel Magic (Lunar and Umbral Mark)" (`named` in `raid-assignments.ts`).
How and when ("once they've moved left") is the strategy post's, not the assignment's: the raid
file keeps it as a comment.

`cures` picks with `pickCurers`, by role first (Sérgio, 2026-12-16): healers, then ranged DPS,
then melee DPS, then tanks; within a role, by the first entry of the version's list a player
matches (a class, or a class as a role: a Boomkin is a Druid as RANGED_DPS), then group order.
**A boss can give its own order** with `who`, which replaces the version's list, is not sorted by
role first, and drops no totem — Sylvestris Dusksong and Elder Minderel want mages before druids
(Sérgio, 2026-12-21), which the raid-wide order doesn't.
`interrupts` picks with `pickBy`: by that list, then healers, then group order, and never a tank.
The lists are in Forever's `config.ts`, and the skill says why.

A boss's scripts run in order, and each gets who the earlier ones named (`taken`): `pickBy` and
`task` ask them only when nobody else can, so each player has one job on the boss where the raid
has the people (Anara's dedicated dispeller for the tanks, listed first).

Every script also takes a `title`, to name its part of the assignment's title instead of its own
("Curses", "Interrupts", "Jobs", "Tanks", "Tank swap"). The title shows in the backoffice only:
Discord heads each post with the boss's name, and the raid warning starts with it, then the
boss's marker (the backoffice's `raidWarning.ts`). The game config check (`gameConfigProblems`)
refuses an unknown script, an option it doesn't take, a wrong value, a boss's marker that isn't
one, and an `assign` naming a boss the raid hasn't, so a typo stops the API starting rather than
writing nonsense.

## Adding

- **A raid**: a file in `raids/`, listed in `config.ts`. Its bosses in the order they're usually
  killed; a boss with no `assignments` is fine (it is there for when there are some).
- **A base script**: add it to `ScriptUse` and to `BASE_SCRIPTS` in `scripts.ts`, with its
  options, title, problems and `run`, and a test in `scripts.spec.ts`. Document it in the table.
- **A fight map**: a `.png` in `src/game/<version>/maps/` (its README says what it must be), named
  by a `map` assignment. A raid naming one the version hasn't stops start-up.

## What a script sees, and the guilds' own scripts later

A script gets plain data, `RaidPlayer`s (entry id, name, class, role, the roles their character
plays, group, slot) and the version's `cures`, `cureTotems` and `interrupts`, and gives back
plain assignment lines and notes.
Nothing else: no database, no Discord. That's on purpose: a guild's own scripts, kept in the
database and run on the server in a sandbox (as the posts' show expressions are,
`tasks/show-sandbox.ts`), can take the same input and give the same output, and a raid's config
could then name one next to the base scripts. Not built yet.

## Where the bosses' needs come from

Sérgio's strategy, in the **forever-raid-bosses** skill, written from his tactics posts (Hyjal
Summit's since 2026-12-14): change the skill, then the raid file. Never from a guide. Barrow
Deeps's one dispel still comes from the December 2026 guides until his post for it replaces it
(marked _(guides)_ in the skill).
