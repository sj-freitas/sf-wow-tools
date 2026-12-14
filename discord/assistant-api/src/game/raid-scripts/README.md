# Raid scripts: what Autosort assigns per boss

The raid setup's **Autosort** (the wand) ends by writing each boss's assignments: who tanks what,
who removes which debuff from which groups, who does a job. They come from the raid's config, and
the API works them out from the groups Autosort just arranged.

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
   assignment** "for the boss", titled after its scripts ("Tanks, poisons"), owned by Autosort
   under `raid/<raid>/<boss>`: running it again rewrites it. One edited by hand since is kept,
   and the backoffice asks before writing over it. One it has nothing for now (another raid, a
   boss nobody in the groups can cure) goes, unless edited by hand.
4. **What a script couldn't do** comes back as notes ("Council of Thorns: Nobody to tank Mave
   Whisperwind.") for Autosort's message.

## The base scripts (`scripts.ts`)

| Script      | Options                                                           | Writes                                                                                                                       |
| ----------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `tanks`     | `targets`: up to 8 names                                          | A tank per target, with a raid marker in order (Skull, Cross, …). Then DPS whose character tanks (a flex, noted).            |
| `tank-swap` | `on`: what forces the swap                                        | The first tank "tanks first", the second "taunts after each `on`".                                                           |
| `cures`     | `type`: curse, poison, disease or magic; `debuff`: its name       | Who can remove it (the version's `cures`, by class; healers first, never a tank), at most 4, each given a run of the groups. |
| `task`      | `task`: what to do; `count` (1); `roles` (ranged, then melee DPS) | `count` players of those roles, on one line: "Ann, Bo kill the Wild Spirits".                                                |

Every script also takes a `title`, to name its part of the assignment's title instead of its own
("Tanks", "Tank swap", "Curses", "Jobs"). The game config check (`gameConfigProblems`) refuses an
unknown script, an option it doesn't take, and a wrong value, so a typo stops the API starting
rather than writing nonsense.

## Adding

- **A raid**: a file in `raids/`, listed in `config.ts`. Its bosses in the order they're usually
  killed; a boss with no `assignments` is fine (it is there for when there are some).
- **A base script**: add it to `ScriptUse` and to `BASE_SCRIPTS` in `scripts.ts`, with its
  options, title, problems and `run`, and a test in `scripts.spec.ts`. Document it in the table.

## What a script sees, and the guilds' own scripts later

A script gets plain data, `RaidPlayer`s (entry id, name, class, role, the roles their character
plays, group, slot) and the version's `cures`, and gives back plain assignment lines and notes.
Nothing else: no database, no Discord. That's on purpose: a guild's own scripts, kept in the
database and run on the server in a sandbox (as the posts' show expressions are,
`tasks/show-sandbox.ts`), can take the same input and give the same output, and a raid's config
could then name one next to the base scripts. Not built yet.

## Where the bosses' needs come from

Fan guides of December 2026, read 2026-12-14, not the game: each raid file says which, and the
**forever-buffs** skill has the sources. Change a boss once it's been seen in a fight.
