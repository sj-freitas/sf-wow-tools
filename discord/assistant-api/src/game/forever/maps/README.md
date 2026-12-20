# Fight maps

A picture of where a fight is fought, one `.png` a fight, named as the raid's config names it
(`council-of-thorns.png`). Autosort draws the tanks' names onto a copy of it and puts it under the
boss's assignment in Discord (the `map` script, `../../raid-scripts/README.md`).

- PNG, 8 bits a channel, not interlaced, RGB or RGBA, at most 4 MB. A screenshot saved from the
  game and exported as PNG is all of that. Start-up stops with a reason if one isn't.
- Around 1200 px wide suits Discord, which shows an image about 550 px wide in the message and
  the whole thing when it is clicked.
- The raid's config says where each name goes, in **this image's own pixels**, counted from the
  top left. Take the coordinates from the picture itself.
