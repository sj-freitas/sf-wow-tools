# Fight maps

A picture of where a fight is fought, one `.png` a fight, named as the raid's config names it
(`council-of-thorns.png`). Autosort writes the names onto a copy of it and puts it under the
boss's assignment in Discord (the `map` script, `../../raid-scripts/README.md`).

- PNG, 8 bits a channel, not interlaced, RGB or RGBA, at most 4 MB. A screenshot saved from the
  game and exported as PNG is all of that. Start-up stops with a reason if one isn't.
- Around 1200 px wide suits Discord, which shows an image about 550 px wide in the message and
  the whole thing when it is clicked. These are 1200 px wide.
- **The picture carries everything but the names** (Sérgio, 2026-12-21): its raid markers, its
  role icons (tank shield, healer cross, DPS sword, ranged bow) and the boss names are drawn into
  it already, and the API writes nothing but who is on each spot. These five came out of his
  PowerPoint; a new one is made the same way.
- The raid's config says where each name goes, in **this image's own pixels**, counted from the
  top left, and whether that point is the name's left edge, its right edge or its middle
  (`align`) — so a name always grows away from the icon beside it. `room` says how many pixels it
  has before it would run into something; a longer name is written smaller to fit. Take the
  coordinates from the picture itself: the spot's `y` is the **baseline** of its first name, and
  further names sit under it.
- `ink` is the colour the names are written in: `light` by default, `dark` for a light picture
  (Elder Minderel's snow).

| File | The fight |
| --- | --- |
| `council-of-thorns.png` | The Council of Thorns, four tanks (the default strategy) |
| `council-3-tanks-3-healers.png` | The Council with three tanks and three healers |
| `council-3-tanks-4-healers.png` | The same with a fourth healer, who has a spot of their own |
| `elder-minderel.png` | Elder Minderel: the Skull and Cross tanks, the Star and Circle ranged |
| `nythus.png` | Nythus the Dreambound: the tanking spot, and the Diamond and Square soakers |
