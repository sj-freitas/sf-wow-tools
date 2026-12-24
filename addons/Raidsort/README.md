# GuildAssistant RaidSort

Paste a raid setup and RaidSort puts everyone in the raid into their groups, then hands out the
raid roles: leader, assists, master looter, tank, healer and DPS roles, main tanks, main assists
and raid marks.

Made for WoW Forever; works on Classic Era too.

## Quick start

1. Plan the raid in Guild Assistant: open the event's **Setup** tab and press **Export for addon**,
   then **Copy**. (Or write a setup by hand, see [The setup](#the-setup).)
2. In game, type `/ga-rs` and press **Upload Config**.
3. Paste the setup and press **Save**.
4. Press **Invite & Sort**: it invites everyone, makes the group a raid and sorts it as they join.

The setup stays loaded until you close the game or upload another one. Nothing is saved between
sessions.

## Commands

| Command            | What it does                                                           |
| ------------------ | ---------------------------------------------------------------------- |
| `/ga-rs`           | Opens (or closes) the RaidSort window                                  |
| `/ga-rs upload`    | Opens the window to paste a setup                                      |
| `/ga-rs sort`      | Sorts the raid by the loaded setup                                     |
| `/ga-rs invite`    | Invites everyone in the setup who isn't in your group yet              |
| `/ga-rs auto`      | Turns [Auto-Invite](#auto-invite) (and whispered `inv`) on or off      |
| `/ga-rs blessings` | Sends the setup's [Pally Power config](#pally-power-blessings) to the paladins |
| `/ga-rs post 2`    | Posts the setup's [message](#messages-raid-warnings) number 2 as raid warnings, and marks the bosses it names (no number: lists them) |
| `/ga-rs help`      | Lists the commands                                                     |

`/garaidsort` and `/ga-raidsort` work too (`/raidsort`, before 2.2.0, no longer does).

`sort`, `invite` and `auto` open the upload window when no setup is loaded.

## The windows

**GuildAssistant RaidSort**, with no setup loaded:

- **Upload Config**: opens the upload window.
- **Close**.

**GuildAssistant RaidSort (Config Loaded)**, once a setup is loaded. It shows the event's name and how many
groups and players the setup has.

- **Re-upload Config**: opens the upload window with the current setup in it, to change or replace.
- **Invite & Sort**: invites everyone in the setup who isn't in the group, turns the party into a
  raid, and sorts it (see [Invite & Sort](#invite--sort)).
- **Send Blessings**: there only when the setup carries a Pally Power config (see
  [Pally Power blessings](#pally-power-blessings)).
- **Close**.
- **Raid warnings**: when the setup carries [messages](#messages-raid-warnings), a button for each
  (up to 12; the rest with `/ga-rs post <number>`). Click one to post it, and to put its raid
  markers on the bosses it names.

**Upload window**: paste the setup into the text box.

- **Save**: loads it. If something is wrong with it, a red line under the box says what, and
  nothing is loaded.
- **Close**: goes back without changing anything.

Drag a window by its title bar. Escape closes it.

## Invite & Sort

**Invite & Sort** does the whole thing: it invites everyone in the setup who isn't in your group
(see [Inviting](#inviting)), then sorts the raid. If you're already in a raid it sorts right away,
and again each time someone joins, with a short "Sorted; waiting for: …" while people are still
missing. Once everyone is in, you get the full report below. It stops waiting after 2 minutes,
sorting one last time; press it again for anyone joining later. The click also sets the setup's
main tanks and main assists who are in the raid (see [Main tanks](#main-tanks)).

## Sorting

`/ga-rs sort` only sorts, without inviting. You need to be the raid leader or an assistant, out of
combat.

- Everyone in the setup goes to their group. Moving players takes the game a moment, so RaidSort
  moves them in rounds and checks the raid after each one, until everyone is in place.
- Full groups are handled: players are swapped.
- People in the raid who aren't in the setup stay in their group if it has room. Otherwise they
  move to the free places, filling from group 8 back.
- Then it hands out the raid roles, and says in chat:
  - "Raid sorted."
  - who in the setup isn't in the raid;
  - who in the raid isn't in the setup;
  - anything it couldn't set (see below).

### Raid roles

Roles are only set for people who are in the raid, and only added: RaidSort never takes assist,
a main tank or a mark away from anyone.

| Role                   | Who can set it            | Notes                                                       |
| ---------------------- | ------------------------- | ----------------------------------------------------------- |
| Assist                 | Raid leader               | Given to anyone in the setup with assist who lacks it       |
| Tank, healer or DPS    | Raid leader or assistant  | The group role the raid frames show (as their Set Role menu) |
| Main tank              | Raid leader or assistant  | Only on a click of Invite & Sort (see below)                |
| Main assist            | Raid leader or assistant  | Only on a click of Invite & Sort                            |
| Raid mark              | Raid leader or assistant  |                                                             |
| Master loot            | Raid leader               | Only changed when the master looter is in the raid          |
| Leader                 | Raid leader               | Done last, as it hands your leader rights over              |

A group role is set when it isn't the setup's already. If the game won't let RaidSort set them, it
says "Couldn't set the tank, healer and DPS roles" and carries on.

If you're an assistant, RaidSort sorts the raid and sets what it can, then lists what only the
leader can set. WoW Forever may not have master loot. If it doesn't, RaidSort says
"Couldn't set master loot: this game doesn't seem to have it" and carries on.

### Main tanks

The game lets only its own code make someone main tank or main assist (the raid frames' menu, or
`/maintank` and `/mainassist`), on a click. So **Invite & Sort** is a button that runs those
commands when you click it, for the setup's main tanks and main assists who are in the raid (out
of combat). Anyone who joins after your click, or a sort from `/ga-rs sort` or a whispered `inv`,
gets "Press Invite & Sort again to set main tank …": one more click sets them.

## Inviting

`/ga-rs invite` invites everyone in the setup who isn't in your group. A party only holds 5,
so it invites 4 first. When someone joins, it turns the party into a raid (if you're the
leader) and invites the rest. You need to be the leader or an assistant if you're already in a
group.

## Auto-Invite

When the setup comes from a Guild Assistant event with an **invite time**, the window shows an
**Auto-Invite (from 19:45)** checkbox (or use `/ga-rs auto`). While it's on, from the invite
time it invites everyone in the setup who isn't in your group, once a minute, until the raid
starts or everyone is in; then it turns itself off and says why. Before the invite time it just
waits. Loading another setup turns it off. Times are the realm's clock.

**Whisper "inv":** while Auto-Invite is on (before the invite time too), someone in the setup who
whispers you `inv` is invited at once, and the raid is sorted as soon as they join. They're known
by their name in the setup (a realm after it doesn't matter), or by their first name when only
they in the setup have it; the invite goes to the setup's name. Anyone not in the setup isn't
invited, and the chat says so, with the name the game gave. You need to be the leader or an
assistant if you're in a group; a full party is made a raid first.

## The setup

A setup is up to 8 groups of up to 5 players. Each player is written as their name:

```lua
{
  { "Dark Shivan", "Wwolf Test", "Tearyn" },   -- Group 1
  { "Some Name", "Other Name" },               -- Group 2
}
```

Leave a group empty with `{}`. Names are matched ignoring upper/lower case, spaces and dashes
("Dark Shivan" is "dark-shivan"). If no name matches exactly, a name also matches by its first
word when only one player has that first word.

### Adding raid roles

Write a player as `{ name = "…", … }` to give them roles:

```lua
{
  { "Dark Shivan", { name = "Wwolf Test", mainTank = true, mark = "skull" } },
  { { name = "Some Name", assist = true }, "Other Name" },
}
```

Or list roles for the whole setup, after the groups:

```lua
{
  { "Dark Shivan", "Wwolf Test" },
  { "Some Name", "Other Name" },
  leader = "Dark Shivan",
  masterLooter = "Some Name",
  assists = { "Wwolf Test", "Other Name" },
  mainTanks = { "Wwolf Test" },
}
```

| On a player              | For the whole setup        | Means                                     |
| ------------------------ | -------------------------- | ----------------------------------------- |
| `leader = true`          | `leader = "Name"`          | Raid leader (one player)                  |
| `assist = true`          | `assists = { "Name", … }`  | Raid assistant                            |
| `masterLooter = true`    | `masterLooter = "Name"`    | Master looter (one player)                |
| `mainTank = true`        | `mainTanks = { … }`        | Main tank                                 |
| `mainAssist = true`      | `mainAssists = { … }`      | Main assist                               |
| `role = "tank"`          | `tanks = { … }`, `healers = { … }`, `dps = { … }` | Group role: `tank`, `healer` or `dps` |
| `mark = "skull"`         |                            | Raid mark: `skull`, `cross`, `square`, `moon`, `triangle`, `diamond`, `circle`, `star`, or 1-8 |

Everyone named in a role must be in one of the groups.

`event = "Molten Core"` names the setup; it's shown in the window. Guild Assistant's export adds
it, along with a comment line at the top (`-- …`), which is fine to keep.

### Pally Power blessings

A setup can carry a Pally Power config, which **Send Blessings** (or `/ga-rs blessings`) hands to
the [PallyPower](https://www.curseforge.com/wow/addons/pally-power) addon:

```lua
{
  { "Holy Hands", "Dark Shivan", "Tearyn" },
  blessings = {
    ["Holy Hands"] = {
      classes = { WARRIOR = "might", ROGUE = "might", HUNTER = "might" },
      players = { ["Tearyn"] = "salvation" },
    },
    ["Dark Shivan"] = { classes = { MAGE = "wisdom", PRIEST = "wisdom", WARLOCK = "wisdom" } },
  },
}
```

`classes` is the blessing each class gets from that paladin; `players` gives one player something
else. Blessings are `wisdom`, `might`, `kings`, `salvation`, `light` and `sanctuary`; the classes
are `WARRIOR`, `ROGUE`, `PRIEST`, `DRUID`, `PALADIN`, `HUNTER`, `MAGE`, `WARLOCK` and `SHAMAN`.
Every name, paladin or player, must be in one of the groups. Not every server has every blessing:
**WoW Forever has no Blessing of Salvation**, and Guild Assistant only offers the ones your server
has.

Sending it needs PallyPower running and you as the raid leader or an assistant: PallyPower takes a
config from nobody else. It goes to every paladin in the raid the same way PallyPower's own
**Preset** button sends one, so, as with Preset, a paladin the config says nothing about is
cleared. Your own saved preset is left as it was. Send it once everyone is in the raid: a paladin
joining later tells the raid what their own PallyPower holds.

### Messages (raid warnings)

A setup can carry messages to post in the raid, such as who drops which totem or who dispels on a
boss. The main window lists them, a button each with the message's title; clicking one posts its
lines as **raid warnings**, a line at a time (the title only names the button). Guild Assistant
packs each of its assignments into as few lines as hold it: what it is about in brackets, its raid
mark, then each job and who does it, so a boss is usually one raid warning. `/ga-rs post 2` posts
the second one (handy in a macro).

```lua
{
  { "Dark Shivan", "Tearyn" },
  messages = {
    {
      title = "Kathris the Haunted: Interrupts, curses",
      lines = {
        "[Kathris the Haunted] {diamond} Interrupt (Shriek): Dark Shivan / Dispel Curse: Tearyn",
      },
    },
  },
}
```

A raid warning needs you to lead the raid or be an assistant; without that the message goes to
raid chat (party chat in a party), and RaidSort says so. A line longer than the chat takes (255
characters) is posted in pieces. Raid marks written as `{skull}`, `{cross}`, … show as their icons.
While the game locks the chat (during some encounters), nothing is posted: post it after.

**Marking the bosses.** A message can also carry `marks`: the mobs its raid markers belong on, by
the name the game gives them. Clicking the message puts them there as well as posting it, so the
raid sees the same marker on the boss as the fight's map shows.

```lua
      marks = {
        { name = "Baelin Ashleaf", mark = "diamond" },
        { name = "Mave Whisperwind", mark = "circle" },
      },
```

It marks whatever it can see at that moment — what you have targeted, what your mouse is over, the
nameplates, and what everyone in the group is targeting — so pull the bosses into view (or just
target one) and click again for any it couldn't find; it says which those were. A boss already
carrying the right marker is left alone, and marking needs lead or assist, as the game has it.

### What Guild Assistant exports

The event's groups (not the bench), the leader, the master looter and the assists, as long as they're in
a group, everyone's role (`tanks`, `healers`, `dps`; melee and ranged are both DPS), the tanks as
`mainTanks`, and when the event and its invites start (`startsAt`, `invitesAt`, Unix time, for
Auto-Invite). The event's **Pally Power** blessings go in it too, when it has any, and its
**assignments** as messages (the Totems one that the raid setup's Autosort writes among them). The
export window says if anything was left out.

## When Save says something is wrong

| Message                                   | Fix                                                        |
| ----------------------------------------- | ---------------------------------------------------------- |
| That isn't a Lua table: …                 | A missing `}`, `"` or `,`. Compare with the examples above |
| Group 3 has 6 players; a group holds 5    | Move someone to another group                              |
| A raid has at most 8 groups               | Remove the extra groups                                    |
| Name is in the setup twice                | Keep them in one group only                                |
| Name: unknown setting "asist"             | A typo in a role name: see the table above                 |
| Name: assist must be true or false        | Write `assist = true`, without quotes                      |
| Name: "bard" isn't a role                 | Use tank, healer or dps                                    |
| Name has two roles: tank and healer       | Keep them in one of `tanks`, `healers` and `dps`           |
| "banana" isn't a raid mark                | Use one of the mark names, or 1-8                          |
| leader: Name isn't in any group           | Put them in a group, or remove the role                    |
| Only one player can be leader             | One leader and one master looter at most                   |
| blessings: Name isn't in any group        | Put them in a group, or take them out of `blessings`       |
| blessings: Name: "banana" isn't a blessing | Use wisdom, might, kings, salvation, light or sanctuary   |
| Group 1: put each player in its own braces | Write `{ { name = "A", assist = true } }`, not `{ name = "A", assist = true }` |
| messages: message 1 has no title          | Give it `title = "…"`                                      |
| messages: Buffs: each line is text        | Put each line in quotes                                    |

Quotes pasted from documents or chat (“ ”) are fine. The pasted text can only describe a setup:
it can't run anything.
