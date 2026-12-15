# Raid scripts: what Autosort assigns per boss

The raid setup's **Autosort** (the wand) ends by writing each boss's assignments: who removes
which debuff, who interrupts, who does a job. They come from the raid's config, and the API works
them out from the groups Autosort just arranged. **What each boss gets is Sérgio's**: the repo's
**forever-raid-bosses** skill (`.claude/skills/forever-raid-bosses/`) is the source, and a raid's
file says what it says and nothing more.

## How it fits together

1. **A raid is a file**: `src/game/<version>/raids/<raid>.ts`, `defineRaid({...})`, listed in the
   version's `raids` (`config.ts`). It has a `name`, `aliases` (how an event's location may say
   it), `resistances` (for the paladins' resistance auras, the backoffice's `buffs.md`), and its
   `bosses` in order. A boss lists its `assignments`: **base scripts by name, with options**.
   The raid can have `assignments` of its own too, written "for the raid".
2. **An event names its raid in its location** (free text; then its name): "Hyjal", "hyjal
   summit - first clear". `raidOf` reads it as whole words, ignoring case and punctuation.
3. **Autosort calls** `POST …/events/:eventId/raid-assignments` with the groups it arranged
   (`raid-assignments.ts` → `planRaidAssignments`). Only the groups that hold the event's raid
   size are the raid (`raidGroupCount`: groups 1–4 for a 20-man): someone in a later group stands
   by, and no script sees them. Each boss with lines becomes **one
   assignment** "for the boss", titled after its scripts ("Interrupts, curses"), owned by Autosort
   under `raid/<raid>/<boss>`: running it again rewrites it. One edited by hand since is kept,
   and the backoffice asks before writing over it. One it has nothing for now (another raid, a
   boss nobody in the groups can cure) goes, unless edited by hand.
4. **What a script couldn't do** comes back as notes ("Kathris the Haunted: Only 1 of 2 to
   interrupt Shriek.") for Autosort's message.

## The base scripts (`scripts.ts`)

| Script       | Options                                                                                 | Writes                                                                                                                                                                                                                            |
| ------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cures`      | `type`: curse, poison, disease or magic; `debuff`: its name; `count` (3, at most 3); `detail`: how, said after the debuff | Where the version has a totem for it (`cureTotems`: poison), each group's first of that class drops it, on one line. For the groups without one, or with no totem, `count` from the version's `cures`, best first, on one line, no groups: "Ann, Bo and Cy remove Tortured Mind (curse)", "Ann removes Moonfire (magic) off the tank instantly". |
| `interrupts` | `target`: what to interrupt; `count` (1)                                                | `count` from the version's `interrupts`, best first, on one line: "Ann and Bo interrupt Shriek".                                                                                                                                 |
| `task`       | `task`: what to do; `count` (1); `roles` (ranged, then melee DPS); `classes` (any)      | `count` players of those roles (and classes), on one line: "Ann, Bo spot the Horrors".                                                                                                                                           |
| `tanks`      | `targets`: up to 8 names                                                                | A tank per target, with a raid marker in order (Skull, Cross, …). Then DPS whose character tanks (a flex, noted). No raid uses it now.                                                                                            |
| `tank-swap`  | `on`: what forces the swap                                                              | The first tank "tanks first", the second "taunts after each `on`". No raid uses it now.                                                                                                                                          |

`cures` and `interrupts` pick with `pickBy`: by the first entry of the version's list a player
matches (a class, or a class as a role: a Boomkin is a Druid as RANGED_DPS), then healers, then
group order, and never a tank. The lists are in Forever's `config.ts`, and the skill says why.

A boss's scripts run in order, and each gets who the earlier ones named (`taken`): `pickBy` and
`task` ask them only when nobody else can, so each player has one job on the boss where the raid
has the people (Anara's dedicated dispeller for the tanks, listed first).

Every script also takes a `title`, to name its part of the assignment's title instead of its own
("Curses", "Interrupts", "Jobs", "Tanks", "Tank swap"), and a `marker`, the raid marker put in
front of its lines instead of its own (`SCRIPT_MARKERS`): a dispel in its debuff's colour (magic
Square, curse Diamond, poison Triangle, disease Circle), an interrupt the Cross, a task the Star,
and none for the tanks (their lines end with the marker they tank). In game each assignment is one
raid warning where it fits, each job behind its marker (the backoffice's `raidWarning.ts`). The game config check (`gameConfigProblems`) refuses an
unknown script, an option it doesn't take, and a wrong value, so a typo stops the API starting
rather than writing nonsense.

## Adding

- **A raid**: a file in `raids/`, listed in `config.ts`. Its bosses in the order they're usually
  killed; a boss with no `assignments` is fine (it is there for when there are some).
- **A base script**: add it to `ScriptUse` and to `BASE_SCRIPTS` in `scripts.ts`, with its
  options, title, problems and `run`, and a test in `scripts.spec.ts`. Document it in the table.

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
