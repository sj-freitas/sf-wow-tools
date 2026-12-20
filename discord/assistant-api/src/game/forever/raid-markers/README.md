# Raid target markers

One image per raid target marker, named exactly: `Skull.png`, `Cross.png`, `Square.png`,
`Moon.png`, `Triangle.png`, `Diamond.png`, `Circle.png`, `Star.png`.

- PNG, JPEG or GIF, at most 256 KB (Discord's emoji limit). Square, around 64–128 px, looks best.
- Assignments show them instead of the marker's name ("Darkshivan tanks 💀"): the bot uploads each
  as a Discord emoji of the application, and the website shows the same file.
- A marker without an image is written as text, e.g. `[Circle]`, and is left off a fight's map
  altogether (`../maps/README.md`).
- They are the client's own art. `Circle.png` was pulled from it with
  `self-addons/scripts/client-ui` (`Interface/TargetingFrame/UI-RaidTargetingIcon_2.blp`, one file
  per marker, numbered as Raidsort's `Core.MARKS`) and scaled to 18×18.
