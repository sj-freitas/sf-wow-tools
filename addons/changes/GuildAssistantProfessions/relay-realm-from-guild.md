---
bump: patch
---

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
