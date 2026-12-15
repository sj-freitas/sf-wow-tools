# GuildAssistant Professions

## 1.8.1

- The recipes it checks at login, from the game's build 1.60.1.71427.

## 1.8.0

- **Renamed guildmates no longer show up twice.** The addon reads the guild's roster, and a guildmate's character the roster doesn't name -- renamed, gone from the guild or deleted -- is forgotten (the chat says so), and not taken back from a guildmate who still has it. The new name shows up on its own, from that character's next login.
- `/ga-prof status` says what the client's guild roster answered and whether it is used: only when it names every member, and you by your full name.

## 1.7.6

- **Fixed: your characters are shared with the guild again** on WoW Forever. Where the client won't
  say which realm you're on -- build 16001 has gone whole sessions without -- the addon could not
  work out which realm a character it hadn't saved before belongs to, so it recorded nothing of it,
  put nothing in the upload and sent nothing to the guild: your guildmates' addons heard from you
  all session and never got a thing. A guild is one realm's, so a guildmate's character now says
  which realm you are on too, and a character of yours that 1.7.3 set aside without a realm is put
  back where it belongs, with everything it knew.
- A guildmate's character arriving is enough: a character that couldn't be recorded when you logged
  in is read and shared there and then, instead of waiting for your next login.
- **`/ga-prof status` says what the client answered when asked which guild you're in.** Nothing is
  shared outside the guild it names, so a client that won't say is now plain to see.

## 1.7.5

- The recipes it checks at login, from the game's build 1.60.1.71309.

## 1.7.4

- The recipes it checks at login, from the game's build 1.60.1.71139.

## 1.7.3

- **The copies 1.7.1 left behind are folded back in.** 1.7.2 stopped new ones being saved, but a
  client that doesn't name the realm at all couldn't tidy up the ones already there. A copy saved
  without a realm now goes back into the character's own entry -- the entry of the same name that
  has a realm says which realm that is, so it works whatever the client says -- and keeps every
  profession, recipe and attunement either of them had.
- **A character is still recorded and shared when the client names no realm at all**: the realm it
  is already saved on is the one it keeps. Without that, a client gone quiet would record nothing
  and share nothing with the guild.
- **`/ga-prof status` says which realm your characters are keyed by** and what the client answered
  when asked, so a client that won't say is plain to see rather than something to guess at.
- **A guildmate's old copy of your character under its first name alone** ("Shivan" where you are
  "Shivan Darkwhisp") is dropped and no longer taken back: it was listed and counted as another
  player.

## 1.7.2

- **A character is no longer saved twice.** On WoW Forever the client doesn't always say which
  realm you're on by the time you log in, and 1.7.1 then saved the character a second time under a
  name with no realm after it -- listed apart from itself, shared with the guild and uploaded as if
  it were somebody else. The realm the game last named is remembered and used, and the stray copies
  already saved are folded back into the character they belong to.
- The recipes it checks at login, from the game's build 1.60.1.71037.

## 1.7.1

- **Every profession is recorded as you log in**, with no window to open. The game takes a moment
  after login to say what a character has; the addon asked once, too early, and gave up, so a
  character whose profession windows were never opened kept nothing. It now waits for the game.
- **A profession you train is recorded as you train it**, like a recipe you learn, without a relog.
- A rank of recipes learned at a trainer is still read once, a moment after the last of them.

## 1.7.0

- **A recipe you find says who it's for**: hover any pattern, plans, formula or recipe that doesn't
  bind when picked up and its tooltip lists the characters the addon knows that already know it, and
  those who could learn it (the profession at the skill and specialization it asks for). Your own
  characters and your guildmates who use the addon. When nobody wants it, it says that too --
  "Nobody in <your guild> can use this recipe." -- so "nobody" isn't mistaken for the addon not
  having looked.
- `/ga-prof tooltip off` stops those lines (`on` brings them back); they're on to begin with. Type
  `/ga-prof tooltip` and shift-click a recipe to see what the addon makes of that one.

## 1.6.1

- **Attunements are read as soon as the game can answer**: the quests a character has completed
  reach the client a moment after login, so they are read again when the quest log arrives and a
  few seconds later. No more logging in, or `/reload`ing, to be recorded as attuned.
- A raid is only recorded as **not** attuned once the game has sent the character's quests: until
  then it stays "nobody has looked", so nobody is shown -- or shared with the guild -- as unattuned
  when they simply hadn't been asked yet.

## 1.6.0

- **Raid attunements**: each character's attunement is recorded as you log in, enter the world or
  hand a quest in (Onyxia's Lair so far), and shared with your guild like professions. An
  attunement is never taken back, and a character nobody has looked at isn't shown as unattuned.
- The upload carries them to Guild Assistant, and GuildAssistant Database shows who is attuned to
  what in game.
- `/ga-prof status` says how many of your characters are attuned to each raid.

## 1.5.2

- The recipes it checks at login, from the game's build 1.60.1.70938.

## 1.5.1

- **Fixed** on WoW Forever: an error ("attempt to compare a secret string value", Sources.lua) when
  a recipe dropped in combat or in a dungeon. The game hides a creature's identity from addons
  there, so the drop is now recorded without who dropped it. A vendor or a trainer the game hides
  is skipped.

## 1.5.0

- **Specializations** on WoW Forever: your character's (Weaponsmith, Goblin Engineer, Tribal
  Leatherworking…) is recorded with its profession as you log in, shared with your guild, and in the
  file you upload. GuildAssistant Database's Guild tab shows each guildmate's.
- **Trainers**: what a recipe requires besides the profession is recorded too, as the trainer's
  window says it (a specialization: "Goblin Engineer" at a Goblin Engineering trainer), whether
  you have it or not. GuildAssistant Database shows it with the recipe, and it's shared with your
  guild and carried by the file you upload, like the rest.

## 1.4.0

- **WoW Forever: no more opening each profession's window.** Your recipes are recorded, quietly,
  as you log in and when you learn one, from what the game says your character knows
  (`/ga-prof status` shows them). They're shared with your guild as before. (Classic Era still
  needs the windows.)
- At login, your character goes to the guild once, with what was just recorded.

## 1.3.0

- What you find of how recipes are obtained (vendors, trainers, loot, quest rewards) is shared with
  your guild, quietly: each new finding as it's made, and at login what guildmates are missing.
  What two players found of the same recipe is put together.
- The file you upload to Guild Assistant carries those findings too, so the next GuildAssistant
  Database release can include them for everyone.

## 1.2.0

- Records, quietly, how recipes are obtained, for GuildAssistant Database: the recipes a vendor
  sells (when you open its window), what a profession trainer teaches and for how much, plans and
  patterns you loot from a creature, an object or fishing, and those a quest gives. GuildAssistant
  Database shows them with each recipe.
- `/ga-prof status` says how many it has recorded.

## 1.1.0

- What is saved no longer grows forever. A guildmate's character not heard of for 90 days is
  forgotten, and so is a profession link not changed for 60 days. At most the 1,000 most recent
  characters of each guild are kept. Your own characters are always kept, and Guild Assistant
  keeps what it already imported.
- Your character is restamped at login once a month, so guildmates keep it while you play it.
- Logging in to a big guild is smoother: the export is rebuilt once for a batch of characters
  received, not once for each.
- Guild messages are paced properly (a few at once, then one a second), and a character is sent
  once, not again for each guildmate who asks while it waits.
- A guildmate's message that stops halfway (they logged out, a piece was lost) is given up after a
  minute, instead of being held until the next reload.

## 1.0.3

- WoW Forever: your characters are saved under their full name ("Shivan Darkwhisp"), not just the
  first name, and under the realm's rule set ("RP") instead of the server's full name ("CAMWOW EU4
  Realm 10 RP"), which could change. What was already saved is renamed when you log in.
- Copies of your characters that guildmates on older versions still have under the old name
  aren't taken back.

## 1.0.2

- Renamed GuildAssistant Professions (it was Guild Assistant Professions), like Guild Assistant's
  other addons. Same addon, same commands and saved data.

## 1.0.1

- `/ga-prof save` writes what is recorded to the file (it reloads the screen); it's the new name
  of `/ga-prof log`, which still works.

## 1.0.0

- Shares professions with your guild: the addons of a guild send each other what they know,
  quietly, so one guildmate's upload to Guild Assistant carries everyone's. Missing or newer data
  is caught up at login from whoever is online.
- The most recent copy of a character wins on which professions it has: one unlearned and
  replaced (Blacksmithing for Engineering) goes everywhere, and an older copy can't bring it back.
  Recipes within a profession are only ever added.
- Remembers when each profession was learned and last changed, so Guild Assistant can tell a
  profession learned again from an old copy of a dropped one.
- `/ga-prof status` lists your characters and counts the guild's, with what was shared and
  received.
- The export is format 2 (dated by the game server): Guild Assistant no longer imports files from
  older versions, and asks to update the addon.

## 0.9.1

- Unlearning a profession drops it (and its recipes) from what is saved, and the chat says so:
  `/ga-prof log` writes it to the file for Guild Assistant.
- Logging in no longer risks dropping every profession when the game hasn't listed them yet.

## 0.9.0

- First version (experimental): remembers every character's professions and recipes, and those of
  profession links you open, for Guild Assistant. The export is kept in the saved variables file,
  which is uploaded on the website: `/ga-prof log` writes it, `/ga-prof status` says what is saved,
  when, and where.
- Says "Loaded." at login, and reports its errors in the chat (the game hides them by default).
- Reads WoW Forever's client, which has the modern API (`GetProfessions`, `C_TradeSkillUI`) and
  not Classic Era's; an event the client lacks no longer stops the addon.
