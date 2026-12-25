# Hyjal Summit (20 players)

Open since 2026-12-09. The bosses are in the posts' order, wing by wing: Bandalar first, Rootspire
last (it opens once every other boss is dead).

**Source:** Sérgio's tactics posts, posted 2026-12-13 in the guild's raid tactics channel: "Hyjal
Summit Tactics" (Bandalar to Kathris) and "Hyjal Summit Tactics Last Part" (Rootspire). "What we
do" is them, shortened; read them whole with the Guild Assistant connector (`list_posts` with the
query "Hyjal", then `get_post`). Where a post only says "dispel", the debuff's type is Wowhead's
Forever spell data, marked _(Wowhead)_. Sérgio's chat notes are dated where they're used.

**Assigned** (Sérgio, 2026-12-20: "I want to re enable all boss assignments for Hyjal"): every
boss below that has assignments. In the order their posts go out: Old Gloomlurker, Kathris the
Haunted, Ancient of Decay, Time-Lost Battalion, Sylvestris Dusksong, Anara Chillwind, Elder
Minderel (his order, 2026-12-16), then Rootspire's Council of Thorns, **Nythus the Dreambound**
(new on 2026-12-21, which is where its assignments put it) and The Wild King.

## The 2026-12-21 revamp

Sérgio's notes of 2026-12-21, with a PowerPoint of new base images (the three maps below). What
changed for the whole raid:

- **Three fight maps**, not one: Elder Minderel, the Council of Thorns (a new picture, replacing
  the old one) and Nythus. Each base image already carries its raid markers, its role icons (tank
  shield, healer cross, DPS sword, ranged bow) and the boss names: the API draws **only the
  names**, at the spots the art leaves for them, in **Aptos Bold** — the font the pictures
  themselves are set in. A spot can hold several names, stacked downward, and is left-aligned,
  right-aligned or centred to suit the art. Text is black on Minderel's snow, white on the
  Council's and Nythus' stone.
- **A map spot is no longer only a tank.** Minderel's Star and Circle take three ranged DPS each;
  the Council's spots take a tank, a healer, an interrupter or a Tranquilizing Shot; Nythus' take
  two tanks and a soaker each.
- **Assignments read as sentences, under a category.** Sérgio, 2026-12-21:

  ```
  ## Council of Throrns
  ### Tank assignments:
   - :diamond: **Baelin** tanked by: <@324324234234> healed by <@345345345345>.
  ```

  So a line now has a **category** ("Tank assignments"), a **target** in bold, a raid marker in
  front of it, and a sentence naming who does what — not today's `**Task:** @a @b`.
- **Preset generators.** Autosort still writes every boss's assignments, but each boss's generator
  is also runnable on its own: an officer adds an assignment by hand, picks the boss's preset, gets
  the same result, tweaks it, and **Redraw map** draws the picture from the tweaked lines.
- **Strategies: a boss can be fought more than one way** (Sérgio, 2026-12-21, round 2: "add an
  option for multiple strategies on fights, for example Council 3 tanks and Council 4 tanks. This
  can be a dropdown in the specific assignment, it'll default to always use 4 tanks but we can use
  the option for 3 tanks there and regenerate the assignments"). So a boss's assignments are a
  **named strategy**, one of them the default; the assignment carries which it was made with, the
  backoffice offers the others in a dropdown, and picking one generates again — new lines, new
  picture. Only the Council has two so far: **4 tanks** (the default) and **3 tanks**.
- **~~440 defense = beefy.~~** Dropped (Sérgio, 2026-12-21: "ignore the 440 defense requirement"),
  and still dropped in round 2, where he writes it again. The Council's tank order is the raid's
  own tank order, the first tank taking Baelin, and the beefy tank goes first in group 1. Defense
  **is** stored now — since 2026-12-24 the armory keeps a snapshot of each character's gear, with
  its defense, health and armor, per spec — but nothing reads the defense: the check stays dropped
  because he dropped it, not for want of the number. **Health is read**, by one spot: Lady
  Starsong's tank (below).

Still to settle with him, and marked _(open)_ below where it bites: what `:diamond:` is (a custom
guild emoji or Unicode), which debuffs Minderel's three cures name, and Nythus' own marker.

**In the posts, not assigned:** what Sérgio kept out on 2026-12-14 ("remove all boss specific
assignments except dispels, and for Old Gloomlurker (2 hunters to spot) and Kathris the Haunted
interrupts"). Each would need an Assignments line here to be assigned:

- every boss's tanks and taunt swaps, except the Council of Thorns' four (below);
- Council of Thorns: an interrupter (a shaman, and the protection warrior) on Mave Whisperwind's
  Tranquility, and hunters to Tranquilizing Shot Baelin;
- Elder Minderel: kiters for the Druids of the Claw ("Assign decursers and kiters");
- The Wild King: Tremor Totems (and the fear dispel) in Dread Raven Form, Grounding Totem in
  Thunder Lizard Form.

## Bandalar

What we do: 2 tanks. Force of Nature: the off tank takes the other adds and they're AoE'd down.
Entangling Roots roots 5 players. Heaven's Wrath on 3 players: run from the raid (Geddon bomb
style) to one of the 3 marked spots within 6 seconds, without outranging the healers.

No assignments.

## Ancient of Decay

Verdant Labyrinth. Trash: don't overpull; fire damage drops the Steel Bark Ancient's shield.

What we do: 2 tanks, taunt rotation at 2 stacks; taunt off a tank with Mycosis. The raid stacks in
a line behind the boss. Mycosis (the mushroom icon) isn't dispelled right away: they move left
(counterclockwise), then it's dropped there. Its puddle gives the disease to whoever steps in.
A tank with it drops it somewhere safe while tanking, then moves the boss a bit. Putrefaction:
mushrooms spawn, and the whole raid moves to the other side.

Marker: Skull.

Assignments:
- Cure disease: Mycosis. (Sérgio, 2026-12-16: "keep it single just mention who are the disease
  dispellers"; when to drop it is in What we do.)

## Time-Lost Battalion

Trash: split the infernals.

What we do: 2 tanks. A new boss joins when the current one is at 50% and leaves at 35%. The off
tank grabs it; the DPS stay on the current boss and nuke the adds.
- Vaelorian: tanked near the entrance, raid spread. The tank keeps moving on Fire Brand. Magic
  dispel Fel Kindling as fast as possible. Spread on Metamorphosis.
- Basalthus: Ball Toss is a one-shot boulder: run sideways.
- Astraea: taunt swap at 2 stacks of Phasic Rend. Arcane Bloom: drop the debuff away from the raid.
- At Astraea's 35% Vaelorian is back, and they're killed one by one.

Marker: Cross.

Assignments:
- Dispel magic: Fel Kindling.

## Sylvestris Dusksong

With Stormwraith. Trash: don't skip too much.

What we do: 2 tanks, a shared health pool, a heal check, 3 phases. Phase 1: stay spread, ranged
and healers around the boss, dodge Rain of Arrows. Phase 2 (75%): Stormwraith lands and
Sylvestris can't be damaged; dispel Ruination as soon as possible. Phase 3: both at once (cleave
them), Stormwraith hits harder in melee, more raid damage: stay spread.

Marker: Circle.

Assignments:
- Decurse (2 decursers): Ruination. _(Wowhead: a curse)_ **Mages first** here — Sérgio,
  2026-12-21: "Decurser Prio: Mages > Balance druids (ranged DPS druids) > Healing Druids 2
  decursers". That is this boss's own order, not the raid's rule 3 (Boomkins and Resto druids
  first): a per-boss override.
- Resistance reminder: **Armor Aura & Nature** (2026-12-21) — the paladins' Devotion Aura, and
  Nature resistance from the shaman's Nature Resistance Totem and the hunters' Aspect of the Wild.

## Anara Chillwind

Southern Peaks. Trash: careful with the snow giants.

What we do: 2 tanks, tanked in the outer circle. A dedicated dispel for the tanks: a tank with
Lunar or Umbral Fire moves to the dispel point, the off tank taunts, and the dispeller removes it
once the tank is in the safe spot. She alternates two phases:
- Lunar: Lunar Mark on 5 players: they move out and get dispelled, dropping it anticlockwise (the
  DoT hurts more than the stars it leaves). Starfall: the raid moves clockwise. Cascade: 3
  raid-wide knockbacks, then Umbral.
- Umbral: Umbral Mark on 3 players, as Lunar, but dispelling it leaves black holes that drag and
  kill. Singularity pulls everyone to her: don't be in the middle when it finishes. If she
  finishes it, both phases overlap (an enrage): full defensives.

Marker: Moon.

Assignments:
- Dispel magic (1 dispeller): Lunar and Umbral Fire. _(Wowhead: magic)_ The tanks' dedicated
  dispeller, and it goes to a **melee DPS paladin** (Sérgio, 2026-12-21: "Tank Dispel (both umbral
  and lunar fire): Melee DPS Paladin 1 dispeller") — he wants the melee paladin here, not a healer,
  because the dispeller stands at the dispel point with the tank. **Only** a melee paladin: with
  none in the raid Autosort leaves it and says so, rather than giving it to someone he didn't
  name. _(open: whether he'd rather it fell back to another dispeller.)_
- Dispel magic (2 dispellers): Lunar and Umbral Mark. _(Wowhead: magic)_ **Healing Paladin >
  Healing Priest > Shadow Priest** (2026-12-21).
- Resistance reminder: **Armor Aura & Shadow Resistance Aura** (2026-12-21).

## Elder Minderel

What we do: 2 tanks, 2 phases. Phase 1, adds: the Huntresses 30 yards apart at the Elder's sides;
when one reaches 50% she casts Lunar Rage: swap to the other (tanks can move out of it). Sentinels
die first. Druids of the Claw are kited with slows (they can be stunned). Druids of the Talon are
the ranged priority (they damage Ala'ro). Phase 2 starts once Ala'ro is fully healed: the adds
keep coming (the off tank takes them) and the Elder is active: taunt swap at Faerie Fire; on
Cyclone move out of where he faces, then move him away. Moonfire is healed through; Prismatic
Affliction is decursed as soon as possible. RL notes: assign decursers and kiters.

Marker: Star.

Assignments (all of them Sérgio's, 2026-12-21):
- 4 spots on the map `elder-minderel.png`, said in Discord and in game: a tank on {Cross} and a
  tank on {Skull},
  then the **ranged DPS split between {Star} and {Circle}** — one pool divided as evenly as it
  allows, up to four a side (his slide shows three; four is so a 20-man's ranged all fit).
  Standing there is a place, not a job: these ranged still decurse. The names are written as the
  slide writes them: black, the two tank spots one name each, the two ranged spots stacked.
- Decurse (2 decursers): Prismatic Affliction. **Mages > balance druids > healing druids > feral
  druids**, this boss's own order.
- Dispel magic (2 dispellers): **paladin healers > priest healers > priest DPS > paladin tank >
  paladin DPS**. _(open: he says "2 dispellers for each kind of affliction" but doesn't name the
  magic debuff — the post doesn't either.)_
- Cure poison (2): **paladin healers > druid DPS > druid healers > shamans**. _(open: the poison
  isn't named either.)_

His words: "Assign 2 dispellers for each kind of affliction: 2 decursers: mages > balance druids >
healing druids > feral druids / 2 dispellers: paladin healers > priest healers > priest dps >
paladin tank > paladin dps / 2 poisons: paladin healers > druid DPS > druid healers > shamans.
Assign a Tank for skull position. Assign a Tank for cross position. split the range DPS between
circle and star."

(He writes the boss "Elder Mindrel"; the posts and this file say **Elder Minderel**, which is what
the raid file uses.)

## Tracker Stillwind

What we do: 2 tanks, swap on Pierce Armor. A tank with Burning Blade damages everyone near when
dealing damage. Freezing Arrow traps: dodge them; they stay all fight and help in Howling Winds.
Howling Winds: move against the wind, boss in the middle. Dodge Multi-Shot. The tank takes a lot
from the weapon enchants; a healing-heavy fight. Enrages at 15%. Drops the Tranquilizing Shot book.

No assignments.

## Old Gloomlurker

Undergrove. Trash: mostly stealthed.

What we do: 2 tanks. You see 24 yards around the boss; the adds start stealthed. The Foglurker is
hunted down and tanked by the off tank, and nobody attacks it. Every DPS burns a Mist-Forgotten
Horror as soon as it's found (it deals raid damage). The off tank stays second on threat; the tanks
can trade after Mournful Blow (a threat wipe).

Marker: Triangle.

Assignments:
- 2 hunters: Spot (Horrors). (Sérgio, 2026-12-14, in chat)

## Gharalis the Abyssal

What we do: find the 3 Pearls of Elune in the water to make it targetable. 2 tanks. Phase 1
(crocodile): the tank moves out of the acid pools, the debuffed are healed, swap on Vicious Bite;
Boiling Scream (after Rotting Spit) is healed through; Reeking Miasma hits 3 players every 15–20
seconds: they dip in the water to remove it. Phase 2, Kathris (ghost): tanked; not at 40% by 30
seconds and Gharalis's corpse comes back and must be burned down.

No assignments.

## Kathris the Haunted

What we do: 2 tanks, taunt rotation on Shrouding Bolt. Soul Tether at 30, 20 and 10% (5, 8 and
10 adds): the tank moves the boss to the drop-off point (3 sections, on the post's map), the DPS
slow down for it, those with the debuff spread from each other, the first to walk go furthest
back, and the third goes as far as possible. Shriek needs 2 interrupters. Tortured Mind needs
several decursers. Adds: let them come close, stun and CC them, AoE them fast. During the channel,
melee at max range (fear).

Marker: Diamond.

Assignments:
- 2 interrupters on Shriek.
- Decurse: Tortured Mind.

## Council of Thorns

Rootspire, once every other boss is dead.

What we do: one shared health pool, a tank each.
- Mave Whisperwind (bottom left): Tranquility is the interrupt priority (1.5 s cast): a shaman on
  interrupt duty, and the protection warrior.
- Baelin Ashleaf (bottom right): a tank buster: defensives for the Mauls in bear form. Hunters
  Tranquilizing Shot him (the book drops from Tracker Stillwind). Tanked behind the pillar to
  block his aura.
- Lady Starsong (top left): dispel Moonfire off the tank instantly; the tank leaves the Arcane
  Weakness pool. Mass Insect Swarm (10 players): poison cleanse as soon as possible. A warlock
  tank is worth a try.
- Elder Sendariel (middle right): the main DPS boss. 6 Treants: hold AoE until the tank has
  threat, and save the big AoE for when several are up. Hurricane every 30 s: move at once, tanks
  too. Barkskin: the ranged swap if few Treants are up; the melee finish them.

Marker: none. The four below tag the council members instead, which is this fight only.

**Wants 4 or 5 healers** if the raid has them (Sérgio, 2026-12-21: "Needs 4 or 5 healers if
available"), one per tank plus a spare.

Assignments (the map and its pairs rewritten 2026-12-21):
- Spots on the map `council-of-thorns.png` (**a new picture** as of 2026-12-21), said in Discord
  and in game. A
  council member per corner, each with its marker, and the names the art leaves room for:

  | Member | Marker | Spots on the picture |
  | --- | --- | --- |
  | Baelin Ashleaf | {Diamond} | tank, healer, Tranquilizing Shot |
  | Elder Sendariel | {Triangle} | tank, healer |
  | Mave Whisperwind | {Circle} | tank, healer, interrupter |
  | Lady Starsong | {Star} | tank, healer |

- **The tanks, in this order** (2026-12-21, reordered 2026-12-24): **1. Baelin**,
  **2. Starsong**, **3. Sendariel**, **4. Mave**. Baelin takes the raid's **first** tank — the
  beefy one, since the "beefy" check is dropped (the revamp note above): put them first in group 1.
  **Starsong takes the beefiest of the tanks left** (Sérgio, 2026-12-24: "for tanking in Council
  make the tank with the most HP that isn't the tankiest handle Starsomething lady boss"), by the
  health in that tank's stored gear snapshot, unbuffed; with no snapshot for any of them, the next
  free tank. She was fourth before and is second now because the spots are filled in the order
  written here, so her turn has to come before the tanks who are picked by class.
  The last two say which tank they would rather have, and take the first free one that matches
  (2026-12-21, round 2): **Sendariel a druid**, "because of swipe (aoe)" for the Treants, else a
  paladin, and **Mave a warrior**, "because of interrupts" — a warrior tank can interrupt her
  Tranquility. _(open: Mave is last now, so she gets whichever tank the first three leave, and with
  only three tanks hers is the spot an offspec DPS fills — the warrior she wants is the preference
  most likely to go unmet. Flagged with him: he may want her third instead.)_
- **A healer per tank** (2026-12-21):
  - Baelin → a **paladin** healer;
  - Sendariel → a **shaman or druid**;
  - Starsong → a **priest** healer, or a paladin healer if there is one, and that healer
    **dispels** too;
  - Mave → a **shaman or druid**.
- **Tranquilizing Shot on Baelin**: whoever carries the **"Tranq Shot"** character attribute, else
  any hunter (2026-12-21: "Currently the list of people that can tranq shot is set via an
  attribute. 'Tranq Shot' in the player. So this is what will be used, otherwise a random
  hunter.").
- **An interrupter on Mave**: **rogue > shaman** (2026-12-21). The shamans by the role they
  signed up as, so a healing shaman is left healing.
- How the lines read (2026-12-21): the marker, the member in bold, then the sentence —
  "{Diamond} **Baelin** tanked by Shivan Darkwhisp healed by Cassian Sanctiel", and where the
  healer dispels, "{Star} **Starsong** tanked by Shivan Darkwhisp healed and dispelled by Cassian
  Sanctiel".
- With only 3 tanks, the fourth spot goes to someone in the raid whose character tanks, and
  Autosort says who in its note (Sérgio, 2026-12-20: "If the raid has only 3 tanks, promote
  someone with the tank offspec in that raid group"). Never a healer.
- The picture is drawn once and kept, so a sign-off changes the lines but not the picture;
  **Redraw map** on the assignment draws it again from its own lines, which is how anyone on it is
  switched. Picking another way to fight it draws a new one, each way having its own picture.
- **Said in game too** (2026-12-21): each member's sentence is its own raid warning,
  `{diamond} Baelin tanked by Shivan Darkwhisp healed by Cassian Sanctiel`. Elder Minderel's and
  Nythus' are too — he asked for both the same day — so every map a Hyjal boss has is said in
  game as well as drawn.
- **The markers go on the bosses in game** (2026-12-21): pressing the Council's button in Raid
  Sort marks **Baelin Ashleaf** {Diamond}, **Elder Sendariel** {Triangle}, **Mave Whisperwind**
  {Circle} and **Lady Starsong** {Star} — the names the game gives them, which he confirmed.
- Dispel magic: Moonfire. _(Wowhead: magic)_ — Starsong's, and her healer is the one who takes it.
- Cure poison: Mass Insect Swarm.

### Strategy: 3 tanks

Sérgio, 2026-12-21 (round 2). The same fight with one tank fewer: **Mave and Sendariel are
tanked by the same tank**. Wants **3 tanks** and **3 or 4 healers**.

- Its own pictures, because the icons are drawn into them: `council-3-tanks-3-healers.png`, and
  `council-3-tanks-4-healers.png` when the raid has a fourth healer — the only difference is the
  extra healer spot at the top middle. The map's `imageWithout` picks the file: the one without
  that place when nobody fills it.
- **The tanks, in this order** (reordered 2026-12-24): **1. Baelin**, **2. Starsong** (the
  beefiest of the tanks left, as in the four-tank way of fighting it — the same boss wants the same
  body), **3. Mave + Sendariel** (warrior preferred, one tank on both). So the lines come out
  Baelin, Starsong, then Sendariel + Mave, whatever order his example below writes them in.
- **The healers**: Baelin → a **paladin** healer; Starsong → a **shaman or druid**; Mave +
  Sendariel → a **priest** healer, or a paladin healer if there is one, and that healer
  **dispels** too.
- **A fourth healer** is the **middle healer**, assigned to the raid (the top-middle spot).
- **Two interrupters on Mave**: **rogue > DPS warrior > shaman** (two, where the 4-tank strategy
  has one).
- **Tranquilizing Shot on Baelin**: the same rule as above ("same rule").
- How the lines read, from his example:
  - `{Diamond} **Baelin** tanked by … healed by …`
  - `{Triangle}{Circle} **Sendariel + Mave** tanked by … healed and dispelled by …`
  - `{Star} **Starsong** tanked by … healed by …`

  _(He wrote "Starsong" on the `{Triangle}{Circle}` line as well as the `{Star}` one — a slip:
  Triangle is Sendariel and Circle is Mave, and it is their healer he said should dispel, so that
  line is theirs. Flagged with him.)_

## Nythus the Dreambound

What we do: 2 tanks. The boss faces left; melee and healers stack on the right flank, ranged
spread right and south so Emerald Lightning doesn't chain. Phase 1: swap at 2 stacks of Breath of
Decay; Crushing Brambles die before the cast finishes (the top priority; the brambled hit their
own, and a bramble about to finish is CC'd; the tank can be brambled). Phase 2 at full mana: a
knockback, then 30 s of mana regeneration and haste, then a 10 s stun taking double damage: save
cooldowns for it and ignore the Brambles cast just before. RL notes: mark spread spots, call
swaps and CC on the Brambles. A bug stops his mana after one phase.

Marker: none. _(open: he hasn't given this boss one; the picture's Skull is where the boss is
tanked and its Diamond and Square are the soak spots.)_

Assignments (new, Sérgio 2026-12-21):
- 3 spots on the map `nythus.png`, said in Discord and in game: the **tanking spot**, which takes
  **both tanks**,
  the raid's main tanks first, their two names stacked there; then **{Diamond}** and **{Square}**,
  a **Soaker** each.
- The soakers are DPS, picked **Warlock > Mage > Balance Druid > ranged Hunter > ranged Shaman**
  (2026-12-21: "Assign 2 random DPS … for the Diamond and Square position called 'Soakers'").

## The Wild King

Valdrus Blackthorne.

What we do: 2 tanks, 3 phases. Phase 1: a random form every 30 s.
- Spider: poison dispels, kill the cocoons (sappers saved for the phase 2 Spider forms).
- Dread Raven: Tremor Totems; he fears (dispellable); a taunt swap.
- Thunder Lizard: Chain Lightning on the main tank, who stays away from the raid; Grounding Totem
  helps.

Phase 2 at 60%: keep him off the room's edges. Wisps fixate on someone and kill everyone near when
they explode; burning them down is safe. Fixated: play defensively. Phase 3 at 45%: every form's
abilities at once, wisps too: a DPS race. Avoid Assimilation's green puddles.

Assignments:
- Cure poison — in Spider Form. (The post doesn't name it.)
