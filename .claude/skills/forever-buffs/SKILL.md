---
name: forever-buffs
description: Use when working on who buffs what in a WoW Forever raid — buff, aura, blessing or totem assignments in the raid setup (Pally Power's Suggest, Autosort's rules, a buff or totem planner), what Raid Sort exports for them, or any question about Forever's buffs. Which buffs reach the whole raid and which only the caster's party, which need a talent or a dropped book, one totem per element and which totems share a slot, what stacks, the kinds of assignment that follow, and what is still unverified.
---

# Buffs in a WoW Forever raid

The game facts an assignment algorithm builds on. Researched 2026-12-14.

Forever is not Classic here: it made most stat buffs reach **the whole raid**. So most of what a
Classic raid split up by group ("priest A buffs groups 1 and 2") is one player's job for the whole
raid now. What still depends on groups is paladin auras and the totems that reach only the party,
**and the big cast buffs** (Fortitude, Shadow Protection, Gift of the Wild): Sérgio, 2026-12-15,
calls them party-wide and wants them split by groups, whatever the tooltip says (below).

## Where this comes from, and how sure it is

- **The spell text in Forever's client**, as Wowhead's Forever database shows it, is the source of
  every "Raid" and "Party" below. `wowhead.com/forever/spells/abilities/<class>` and
  `…/spells/talents/<class>` embed every spell with its description, level and source
  (`WH.Gatherer.addData(6, …)` and `listviewspells`). I read them with `fetch()` from the in-app
  browser on wowhead.com. They also list Season of Discovery runes and old Classic talents (level
  0–1, no source), which are not Forever's: ignore those. Wowhead puts up a human-verification
  page after about 40 quick fetches. Stop there; never get round it.
- **The guides** (RankedBoost, ConquestCapped, Warcraft Tavern, Timesaver) disagree on party vs
  raid for about half of these. Where a guide and the tooltip disagree, the tooltip wins. Reddit
  had nothing indexed on Forever. Blizzard's own October 2026 beta notes, which made Battle Shout,
  Trueshot Aura, Leader of the Pack, Moonkin and four totems raid-wide, I only saw secondhand.
- **None of it has been seen in game.** It is tooltip text, not behaviour. Before building on
  anything marked _guides only_, or listed under **Open questions**, have Sérgio check it in game
  (the same habit as for any client API: watch it answer before keying on it).

**Raid**: everyone in the raid (within range, for an aura or totem). **Party**: the caster's own
group of five. **One**: one player, cast on them. Spell ids are Wowhead Forever's, top rank, for
looking a spell up or checking `IsSpellKnown` in an addon.

## Buffs by class

| Class   | Buff                                              | Reach                                              | Learned                                                          | Spell id            |
| ------- | ------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------- | ------------------- |
| Priest  | Power Word: Fortitude (+70 Stamina, 1 h)          | One                                                | Trainer                                                          | 10938               |
|         | **Prayer of Fortitude**                           | **Party** (Sérgio 2026-12-15; tooltip: raid)       | **Dropped book**: Codex: Prayer of Fortitude (L48), and II (L60) | 21562, 21564        |
|         | Divine Spirit (+40 Spirit, 1 h)                   | One                                                | Trainer, L30 (a talent in Classic)                               | 27841               |
|         | Prayer of Spirit                                  | Raid, one cast                                     | Trainer, L60                                                     | 27681               |
|         | Shadow Protection (+60, 10 min)                   | One                                                | Trainer                                                          | 10958               |
|         | **Prayer of Shadow Protection** (20 min)          | **Party** (Sérgio 2026-12-15; tooltip: raid)       | **Dropped book**: Codex                                          | 27683               |
|         | Fear Ward                                         | One                                                | Trainer, L20 (whether still race-locked: not seen)               | 6346                |
|         | Power Infusion                                    | One                                                | Talent, L40                                                      | 10060               |
|         | Vampiric Embrace, Dark Inspiration (party Spirit) | Party                                              | Shadow talents                                                   | 15286, 1326159      |
| Druid   | Mark of the Wild                                  | One                                                | Trainer                                                          | 9885                |
|         | **Gift of the Wild**                              | **Party** (Sérgio 2026-12-15; tooltip: raid)       | **Dropped book**: Book: Gift of the Wild, both ranks (L50, L60)  | 21849, 21850        |
|         | Thorns, Innervate                                 | One                                                | Trainer                                                          | 9910, 29166         |
|         | Leader of the Pack (+3% crit, cat or bear form)   | Raid, 45 yd                                        | Feral talent                                                     | 17007               |
|         | Moonkin Form (+3% crit, all kinds of crit)        | Raid, 45 yd                                        | Balance talent, L40                                              | 24858               |
| Mage    | Arcane Intellect (+31 Intellect, 1 h)             | One                                                | Trainer                                                          | 10157               |
|         | **Arcane Brilliance**                             | Party, taken as the others (not seen)              | **Dropped book**: Tome of Arcane Brilliance (L56)                | 23028               |
|         | Amplify Magic, Dampen Magic                       | One                                                | Trainer                                                          | 10170, 10174        |
| Paladin | Blessing of Kings (+10% stats, 1 h)               | One                                                | Trainer, L20 (baseline in Forever)                               | 20217               |
|         | Blessing of Might (+133 AP), of Wisdom (+40 mp5)  | One                                                | Trainer; top ranks from Librams                                  | 25291, 25290        |
|         | Greater Blessing of Kings, Might, Wisdom          | Every player of the target's class in the raid     | Trainer (L60, L52, L54)                                          | 25898, 25916, 25918 |
|         | Devotion, Concentration, Retribution Aura         | **Party**, 30 yd                                   | Trainer                                                          | 10293, 19746, 10301 |
|         | Fire, Frost, Shadow Resistance Aura (+60)         | Raid, 30 yd                                        | Trainer                                                          | 19900, 19898, 19896 |
| Warrior | Battle Shout (+140 AP, 3 min)                     | Raid, **20 yd** (30 with the Booming Voice talent) | Trainer; top rank from a Manual                                  | 25289               |
| Hunter  | Trueshot Aura (+90 ranged AP: helps hunters only) | Raid, 45 yd                                        | Marksmanship talent (L25), then trainer ranks                    | 20906               |
|         | Aspect of the Wild (+60 Nature resistance)        | Raid, 30 yd                                        | Trainer                                                          | 20190               |
|         | Aspect of the Pack                                | Party (dazes: off in raids)                        | Trainer                                                          | 13159               |
| Warlock | Blood Pact (Imp, Stamina)                         | Party, _guides only_                               | Imp                                                              | —                   |
| Rogue   | nothing for others                                |                                                    |                                                                  |                     |

Forever's paladins have **no** Salvation, Light or Sanctuary, and no Improved Blessing talents
(`paladinBlessings` in the game config). Utility that is no buff (Soulstone, Healthstones,
Innervate, Power Infusion, Fear Ward) is single-target and given per fight, not part of the
standing buffs.

## Totems

| Element   | Raid                                                                  | Party                                                                                                             | Neither (damage, control)       |
| --------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| **Earth** | Strength of Earth (+53 Str) 25361                                     | Stoneskin 10408, **Tremor** 8143                                                                                  | Earthbind 2484, Stoneclaw 10428 |
| **Fire**  | Flametongue 16387, Frost Resistance 10479                             |                                                                                                                   | Searing 10438, Magma 10587      |
| **Water** | **Fire Resistance** 10538                                             | Mana Spring 10497, Healing Stream 10463, Mana Tide 1325256, **Poison Cleansing** 8166, **Disease Cleansing** 8170 |                                 |
| **Air**   | Windfury 10614, Grace of Air (+89 Agi) 25359, Nature Resistance 10601 | Grounding 8177, Windwall 15112                                                                                    | Sentry 6495                     |

The rules:

- **One totem per element per shaman.** The Totem Bar has a slot per element, and Call of the
  Elements, of the Ancestors and of the Spirits (L20, L30, L40) each place a preset of up to four
  totems, one per element. A new totem replaces that shaman's totem of the same element: **Tremor
  takes the place of Strength of Earth or Stoneskin, Poison or Disease Cleansing the place of Mana
  Spring, Grounding the place of Windfury or Grace of Air.**
- Watch the odd ones: **Fire Resistance is a Water totem** (it costs Mana Spring), Frost Resistance
  is Fire, Nature Resistance is Air.
- Every totem reaches 30 yd from where it stands and lasts 5 min. Totemic Call (L22) moves them
  all to the shaman; Totemic Recall gives back 25% of their mana. All are trainer spells except
  Mana Tide (Restoration talent, then trainer ranks).
- **The same totem from two shamans doesn't stack** (Warcraft Tavern): one is enough for everyone
  in range.
- **Windfury and Flametongue Totem don't stack with each other** (forum players and both guides;
  the tooltips don't say). A shaman under someone else's Windfury might as well spend the Fire
  slot on Frost Resistance, Searing or Magma.
- Windfury and Grace of Air are both Air, so having both takes two shamans.
- Fire Nova is a spell now (it bursts from the shaman's Fire totem), not a totem. Tranquil Air
  Totem is gone (one guide).

## What stacks

- **One Blessing and one Aura per paladin** on each player (the tooltips). With three blessings,
  three paladins give everyone everything; a fourth adds an aura but no blessing. Pally Power's
  Suggest already works this way (`blessings.md`).
- Battle Shout stacks with Blessing of Might (RankedBoost).
- The same buff from two casters doesn't add up: only one counts (guides, and how WoW has always
  done it).

## The kinds of assignment that follow

An algorithm sorts every buff into one of these. They need different answers:

1. **The big cast buffs, by groups**: Prayer of Fortitude, Prayer of Spirit, Prayer of Shadow
   Protection, Gift of the Wild, Arcane Brilliance. Each caster of the class takes a run of the
   raid's groups, as a Classic raid does it: the priests since 2026-12-14, the druids and mages
   since 2026-12-15, when Sérgio called these big buffs party-wide and asked for the splits. Four
   of the five come from a dropped book, so only a player who learned it can; the single-target
   version is the fallback. We don't know who learned a book unless the addon reports it
   (`IsSpellKnown(<id>)`).
2. **By class for the raid**: Greater Blessings. Already done: Suggest (`blessingPlan.ts`).
   **Hunters follow the role they signed up as** (Sérgio, 2026-12-21: "Hunters get wisdom if
   ranged but might if melee"): a hunter as ranged DPS wants Wisdom first, as the class list
   already says; one as melee DPS wants **Might** first — a role exception in `blessingRules.ts`,
   like the Retribution paladin's and the feral druid's.
3. **Being there, in range**: the raid totems, resistance auras, Battle Shout, Trueshot Aura,
   Leader of the Pack, Moonkin, Aspect of the Wild. Nothing is cast on anyone, so groups don't
   matter, but distance does. Decide **which shaman owns which raid totem** (one each:
   Strength of Earth, Windfury, Grace of Air, plus a resistance totem when a fight needs one) and
   which paladin runs a resistance aura. **Which auras the raid runs** (Sérgio,
   2026-12-21: "Auras: Armor Aura and Resistance Aura (Nature if Hyjal or Shadow)"): the **Armor
   aura** (Devotion) and one **Resistance Aura** — and since no paladin aura covers nature, in
   Hyjal that resistance is the shaman's Nature Resistance Totem and the hunters' Aspect of the
   Wild, while elsewhere it is **Shadow** Resistance Aura. A boss can say it again as a reminder
   on its assignment (Sylvestris: "Armor & Nature"; Anara: "Armor & Shadow Aura" — the
   forever-raid-bosses skill). The melee totems (Windfury, Strength of Earth, Grace of
   Air, Flametongue) belong to a shaman standing with the melee, 30 yd being the reach. A shaman
   who owns no raid totem in an element has that slot free for their own group.
4. **Per group**: everything that reaches only the party, so it follows how the groups are sorted
   (Autosort):
   - each group's paladin aura (Devotion, Concentration or Retribution);
   - each shaman's Water totem for their group (Mana Spring, Healing Stream, Mana Tide; or Poison
     or Disease Cleansing when the fight needs it), and Earth or Air when they own no raid totem
     there (Stoneskin or Tremor; Grounding or Windwall);
   - Blood Pact, and a Shadow priest's Vampiric Embrace and Dark Inspiration.

   Autosort's rule "mana users should have a Shaman" is Mana Spring being party-only, and "a
   Shadow Priest" is Vampiric Embrace and Dark Inspiration.

**Per fight**: Tremor (fear, charm, sleep), Poison Cleansing, Disease Cleansing, Grounding and the
resistance totems and auras are wanted only on some bosses. Each costs a shaman's slot, so give
them first to shamans who own no raid totem of that element, then per group where the fight needs
it; the cost to the group is the totem it replaces (Mana Spring, usually).

## Forever's raids and the resistance they want

Two raids, open since 2026-12-09: **Barrow Deeps** (10) and **Hyjal Summit** (20). Sérgio
confirmed on 2026-12-14 that there are only these two (some fan sites also listed Onyxia's Lair:
it isn't in Forever). Molten Core, Blackwing Lair, Zul'Gurub, Ahn'Qiraj and Naxxramas aren't
either. From fan guides of December 2026 (read 2026-12-14; several were written before the raids
opened and disagree), not seen in game:

| Raid         | Wants resisted, most first  | Who deals it                                                                                                                                                                                       |
| ------------ | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Barrow Deeps | Frost, Nature, Arcane, Fire | Well of Sorrow (Merciless Flood, Hydraulic Press); Khalith the Dreadspinner (Ruinous Blight); Amethrax (Geode Pulse); Elder Tangleclaw's Fire Nova totem. The three bosses behind the door: unread |
| Hyjal Summit | Nature, Shadow, Fire        | Nythus (Emerald Lightning), the Wild King; Sylvestris and Stormwraith's curse, Kathris; Tracker Stillwind's blades, the Time-Lost Battalion's Fel Fire                                             |

Each raid is a file, `discord/assistant-api/src/game/forever/raids/<raid>.ts`: its resistances
(this table: change both together), its bosses in order, and what the setup's Autosort assigns
per boss. **The bosses and their assignments are the forever-raid-bosses skill's**, from Sérgio's
strategy, never from these guides.

Sources: wowforever.be (Barrow Deeps), talentsforever.com (Barrow Deeps), timesaver.gg (both),
mmonerds.com (Hyjal Summit), metammo.com (Hyjal Summit), wowhandbook.com (Hyjal Summit),
lfcarry.com (Barrow Deeps, pre-release). Disagreements: Sonya Darkhallow (two sites and a game
statistic) or Darkhollow (Timesaver); Barrow's open bosses' order depends on the entrance.

Nature is Hyjal's main need, and no paladin aura covers it: the shaman's Nature Resistance Totem
(Air, raid) does. The totem planner gives it to a third shaman in every raid since 2026-12-17
(Sérgio: "Nature Resistance on 3rd shaman - it's air totem"), in Grace of Air's place.

**Who removes what and who interrupts**, best first (`cures`, `cureTotems` and `interrupts` in
Forever's config): the forever-raid-bosses skill.

## Open questions

Seen nowhere first-hand; check in game before an algorithm depends on them:

- Whether Arcane Brilliance and Prayer of Spirit reach a party, as Sérgio says the other big buffs
  do (2026-12-15), and how far they reach.
- Whether Leader of the Pack and Moonkin's 3% crit stack (the guides disagree).
- Whether two paladins' identical auras stack.
- Whether Shadow Resistance Aura stacks with Prayer of Shadow Protection, and Fire or Frost
  Resistance Aura with the shaman's totem of the same school. The planner gives caster groups'
  paladins Shadow first all the same; if they don't stack, Shadow Resistance Aura is wasted
  while a priest keeps Prayer of Shadow Protection up.
- Blood Pact's reach (guides only).
- Windfury Totem with Windfury Weapon or Flametongue Weapon on the same shaman: the guides contradict
  each other (doesn't change who gets assigned what).

## In the code

- What a version has: `discord/assistant-api/src/game/forever/config.ts` (`paladinBlessings`).
  `raidBuffs`/`groupBuffs` on a specialization are in the config type, but only Balance sets them
  and nothing reads them yet: a buff list built from this file should replace them, not sit next
  to them.
- The pattern to follow, in `discord/assistant-backoffice/src/signup/`: a rules file that is the
  only thing to edit, a plan that applies it, a `.md` that explains it, and tests.
  `blessingRules.ts` / `blessingPlan.ts` / `blessings.md` (Pally Power's Suggest) and
  `raidGroupRules.ts` / `raidGroups.ts` / `autosort.md` (Autosort).
- **The totem planner** built on this file: the version's `raidTotems` (which totems, in
  `discord/assistant-api/src/game/forever/config.ts`) and `planTotems` in
  `discord/assistant-api/src/game/raid-scripts/totems.ts` (who owns them), explained in
  `totems.md` next to it. The setup's Autosort has the API run it after sorting the groups
  (with the raid's boss scripts), and it writes the result as the event's **Totems** assignment
  (one Autosort owns and rewrites): Windfury, Strength of Earth and Nature Resistance (Grace of
  Air until 2026-12-17), a shaman each,
  the Square marker in game. The API runs it again by itself when someone with a job signs off.
  Only those since 2026-12-16 (Sérgio: "Shaman Totems one -> Perfect. Everything else, remove
  it, the paladin ones are hidden and handled by pally power"; Mana Spring "don't need to be
  announced"; "Not any resistance totems now"). Kinds 1, 2 and 4 and the per-fight utility are
  left to the players and Pally Power. Until then the backoffice wrote a **Buffs** assignment
  covering kinds 1 to 4, with resistance auras for the event's raid.
- Into the game: **Export for addon** (`addonExport.ts`; the contract is
  `addons/dev/Raidsort/export.fixture.lua`) carries `blessings`, which Raid Sort's Send Blessings
  hands to PallyPower, and the event's assignments as `messages`, which Raid Sort posts as raid
  warnings from its window (`/ga-rs`).

## Keeping it true

Forever is patched often (hotfixes 2026-11-10, -13, -16, 12-04 and 12-11 so far, and class
tuning announced for mid-December). When a buff's reach, a talent or a rule changes, fix it here
with the date and where it came from, and answer an open question here once Sérgio has seen it
in game.
