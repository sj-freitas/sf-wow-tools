# GuildAssistant Database

## 1.11.6

- Recipe data from the game's build 1.60.1.71427.
- What players found of how recipes are obtained, up to date.

## 1.11.5

- Recipe data from the game's build 1.60.1.71309.
- What players found of how recipes are obtained, up to date.

## 1.11.4

- Recipe data from the game's build 1.60.1.71139.
- What players found of how recipes are obtained, up to date.

## 1.11.3

- **Never the same guildmate twice**, even on a client that has never said which realm you are on:
  a character GuildAssistant Professions saved without a realm is left out while that character is
  also saved with one.
- **Never an empty list** because the realm was read wrongly: a remembered realm is only used while
  some character is actually on it.

## 1.11.2

- **No guildmate listed twice** while the client hasn't said which realm you're on: the realm
  GuildAssistant Professions last recorded is used, instead of falling back to every realm's
  characters at once.
- Recipe data from the game's build 1.60.1.71037.
- What players found of how recipes are obtained, up to date.

## 1.11.1

- **Only the realm you are on.** The Guild and Attunements tabs, what a guildmate can make and who
  can craft a recipe no longer mix in characters from another realm: one of yours with the same
  name there was listed twice, once as "(you)" and once as "(alt)". GuildAssistant Professions
  keeps every character of your account; these lists are of where you are.
- **Your characters are all "(you)"**, whichever one you are playing: "(alt)" is gone, and the name
  says which character a row is. A character's page says "You" for all of them too.
- **Who can craft it is the guild you are in**: a guildmate from a guild you have left is no longer
  listed among the crafters.

## 1.11.0

- **The Attunements tab comes sorted by its first raid, the attuned first**, rather than by name.
- **Sort it another way**: click **Name** above the guildmates for A to Z, again for Z to A, or a
  **raid's icon** above its column for the attuned first, again for the attuned last. The question
  marks stay at the bottom either way, and guildmates the raid reads the same way come in name
  order. One of the two sorts the list at a time, and **Reset** puts it back.

## 1.10.0

- **Attunements tab**: every guildmate with a tick for each raid they are attuned to (Onyxia's Lair
  so far), a dash where they aren't and a question mark where nobody's addon has looked yet. Your own
  characters come first, their names in bold. Pick a raid on the left for just those attuned to it,
  or search by name.
- Each raid is **its own icon from the game**, which heads its column; hover it for the raid's name.
- A guildmate's **attunements show on their page**, raid by raid, in the Attunements tab and under
  their professions in the Guild tab.
- Needs GuildAssistant Professions 1.6.0, which records them in game and shares them with the guild.

## 1.9.1

- Recipe data from the game's build 1.60.1.70938.
- What players found of how recipes are obtained, up to date.

## 1.9.0

- **The Guild tab's guildmates sort too**: **Name**, **Skill** and **Profession** above the list
  work as Skill and Level do in Recipes. Click one and the list comes in its order, click the one
  it's sorted by to turn it around, and the chevron beside each says how: gold on the column the
  list is sorted by, grey on the ones breaking its ties. Names and professions go A to Z, skills
  lowest or highest first.
- Without a click the guildmates come as they always have: by profession, and each profession's
  highest skill first. **Reset** puts that order back.
- **Guildmate** is now **Name**, and a name has more room, so a long one with "(you)" or "(alt)"
  after it isn't cut short. The profession beside it gives up that room; hovering the row still
  says it in full.

## 1.8.0

- **Sort the list by Skill or Level**: click a column's title above the list. The chevron beside it
  says how the list is sorted: pointing up for the lowest first, down for the highest; clicking the
  column it's sorted by turns it around.
- **The two compound**: the gold chevron is the column the list is sorted by, the grey one breaks
  its ties, and clicking a column makes it the gold one. So Skill up with Level down lists by
  skill, and recipes of the same skill by the highest level first.
- A search, a limit or a filter now lists what matched **by the level the item needs**, recipes of
  the same level by skill, instead of by skill alone. A profession you're only looking at is by
  skill as before.
- The Guild tab's recipes (what a guildmate can make) sort the same way. **Reset** puts the order
  back.

## 1.7.0

- **Binds on pickup** in the Filter (Binding: On pickup): only the recipes whose item binds when
  picked up, as the game's data says. With the other filters, it lists what's both: plate that
  binds on pickup, say.
- A recipe's details say "Binds when picked up" when its item does.

## 1.6.0

- **Guild tab** (with GuildAssistant Professions): your guildmates' professions, each with its
  skill and specialization ("Shivan Darkwhisp  190  Blacksmithing - Weaponsmith"), by profession on
  the left. Search by name, profession or specialization; click a guildmate to see what they can
  make, and a recipe for its details. **Recipes** is the tab for the recipes, as before.
- **Specializations**: a recipe whose plans or pattern need one says so in its details, as their
  tooltip does: Dark Iron Helm "Requires Armorsmith". 116 recipes: Armorsmith, Weaponsmith and its
  Master Axesmith, Hammersmith and Swordsmith, Dragonscale, Elemental and Tribal Leatherworking,
  Gnomish and Goblin Engineer.
- **Search by specialization**: `weaponsmith` lists the Weaponsmith's recipes (the Master
  Swordsmith's too), `armorsmith`, `tribal`, `dragonscale`, `gnomish engineer`.
- Recipes a specialization's trainer teaches (Goblin and Gnomish Engineering's) are marked too once
  someone has opened that trainer's window with GuildAssistant Professions 1.5.0: right away for
  them and their guild, and for everyone in a later release, with what players found.

## 1.5.1

- **Shift-click an item** anywhere while the window is open (your bags, a link in the chat, a
  reagent in the details) with the chat box closed: it's searched for, and a stack's split box
  doesn't open. With the chat box open, it's linked in the chat as before.
- The search also finds a recipe by its plans or pattern (`plans: runed copper breastplate`).
- Shift-click links in the chat the same way the game does on WoW Forever's client.

## 1.5.0

- **Only guild**, in the Filter while you're in a guild: only the recipes someone in your guild can
  craft (your characters there, and guildmates who use GuildAssistant Professions). It works with
  the rest: a search, Not known yet (what you don't know but a guildmate does), armor and slots.

## 1.4.10

- **`/gadb *`** opens the window with the search cleared (`/gadb` keeps your last search, as before).

## 1.4.9

- **Craft**: a button above the item of a recipe this character knows crafts one, as the profession
  window's Create button does. It's enabled when your bags hold the reagents; hovering it says for
  how many, or which reagents are missing.

## 1.4.8

- **Click the item** at the top of a recipe's details to open your profession window at that
  recipe, when this character knows it (hovering it says so). Where the game only lets an addon
  open the profession, it opens that; where it allows neither, the chat says so.

## 1.4.7

- The window's bottom line is shorter: where the recipes come from (the game's data, its build and
  the sources) is now a tooltip on the recipe count, and the addon's version shows in grey on the
  right.

## 1.4.6

- **Found by players**, the first ones: what players' GuildAssistant Professions saw, gathered by
  Guild Assistant from their uploads. Trainers' names and costs for 48 recipes (Alphonse Dumas,
  Nissa Firestone, Tally Berryfizz, Vosur Brakthel) and where 14 recipe items come from (vendors in
  Ironforge, Hillsbrad Foothills, Loch Modan, Tanaris and Riverglades, and Mangeclaw's drop in
  Dun Morogh).

## 1.4.5

- **Click a name** under Who can craft it to whisper them: the chat box opens as the game's own
  Whisper does, with the whole name ("Shivan Nightpath" too).

## 1.4.4

- **Shift-click** a recipe in the list to link the recipe in the chat (to craft it), as the game's
  profession window does; shift-click the item at the top of its details to link the item.
  Reagents and plans link themselves, as before.

## 1.4.3

- **Ctrl-click** a recipe, a reagent or plans to try the item on in the dressing room (a recipe:
  the item it makes), as in the game's own windows. What can't be worn does nothing.

## 1.4.2

- **Tab** moves from the search box to the level and skill boxes and round again; **Shift-Tab**
  goes back. The box's text is selected, so typing replaces it.

## 1.4.1

- A recipe's details no longer end with a grey "Sources: …" line: hover **How to learn it** to see
  where it comes from.

## 1.4.0

- **Show unknown recipes** has its own section in the Filter: recipes no one knows how to get
  (unreleased, removed, or not found yet). Unticked at first; once ticked it stays ticked, also
  after Clear, Reset or logging out.
- A recipe whose plans (pattern, formula…) someone found is known now, even if it wasn't before:
  it shows without ticking anything, and no longer says "No known source".

## 1.3.0

- What players found of how recipes are obtained, gathered by Guild Assistant from their
  GuildAssistant Professions, is included with each release ("found by players" under a recipe's
  sources). What your guild finds shows after a /reload, through GuildAssistant Professions 1.3.0.

## 1.2.0

- How to learn a recipe is back: trainers and their costs, where plans and patterns drop, who sells
  them, which quests give them, from what is known as of November 2026. Items show their stat values
  again, and recipes no one knows how to get (unreleased, removed) are hidden unless you tick
  **Recipes with no known source** in the Filter.
- What is found from now on comes from GuildAssistant Professions 1.2.0, which records it as you
  play: the recipes vendors sell, what trainers teach and for how much, plans you loot or fish, and
  plans quests give. It shows here after a /reload.
- A recipe someone you know has learned (through GuildAssistant Professions) is shown even if it
  wasn't known before.

## 1.1.0

- The recipes now come from the game's own data files for WoW Forever, and are
  updated with each new build of the game. Every recipe the game has is listed, with its reagents,
  skill and skill-up colours, the item it makes (slot, type and stats) and the plans, pattern or
  formula that teach it.
- How to learn a recipe says what the game knows: learned with the profession, automatically at a
  skill, or from the item listed below it. Where plans drop, who sells them and trainer costs aren't
  in the game's files, so they're no longer shown; an addon that knows them can add them (a
  "sources companion").
- With a sources companion installed, recipes it doesn't know are hidden unless you tick **Recipes
  with no known source** in the Filter.
- Items the game's data lacks are named as the game names them in play.

## 1.0.0

- The first full release: no longer experimental. Everything from 0.1.0 to 0.3.1: every
  profession's recipes (WoW Forever), searchable by name, stat, slot or reagent, with
  level and skill limits and a Filter for armor types and slots; how many match in each
  profession; each recipe's item, reagents, how to learn it and who can craft it (with
  GuildAssistant Professions); your recipes not known yet; and the minimap button.

## 0.3.1

- Thanks to Makalak Violeteye, whose idea this addon was, in its description.

## 0.3.0

- A minimap button, GuildAssistant's clip: click it to open or close the window, drag it around
  the minimap. `/gadb minimap` hides it (or brings it back). Where it sits is remembered.
- The clip is the addon's icon in the game's addon list too.

## 0.2.0

- While you search, each profession on the left says how many of its recipes match (in gold), so
  you see where to look; with no search, it shows how many it has.
- A profession picked with no matches says how many the others have.
- A cross in the search box clears it.
- Filter (next to Skill): tick armor types (Cloth, Leather, Mail, Plate) and slots (Head, Chest,
  One-Hand, Ranged…).

## 0.1.0

- First, experimental version: every profession's recipes (WoW Forever), searchable
  by name, stat, slot or reagent, within a level and skill range (`/gadb`).
- A recipe's details: the item it makes, its reagents, how to learn it (trainer, drop, vendor,
  quest) and, with GuildAssistant Professions, who you know that can craft it.
- Not known yet: your professions' recipes you don't know yet, and whether you can learn them now.
