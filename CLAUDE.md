# Working on this repo

Guild Assistant (a Discord bot, its API and backoffice in `discord/`) and WoW addons (`addons/`).
Each part's README explains it; `MAINTAINING.md` is how each kind of change goes from start to
finish. Tasks are on the Botlog board (project GA), not in TODO.md.

## Always

- **Commit, push and deploy** once a change's checks pass: one task (or one chat request) = one
  commit on `main`, so keep each change to its task, and end the message with the co-author line.
  Pushing to `main` deploys: Render (workspace "My Workspace", service "Website, API and Bot",
  `srv-dalbqjn40ujc73df0vv0`) builds it, and the container runs the migrations as it starts
  (`prisma migrate deploy` in the Dockerfile's `CMD`). Check the deploy
  goes **live** (about two minutes) and say so; if it fails, read its logs and say what broke.
- **Botlog:** never move a task past **Development Completed**; Deployed / Testing and Done are
  Sérgio's. Never archive.
- **Manual steps** (anything beyond running a migration or a command: a URL to register, a page to
  edit, a setting to change) become a **To do** task on Botlog assigned to Sérgio
  (`user:a9f2ac22-c8eb-4216-880d-74e8fc6df1fc`), saying exactly what to do and where.
  Migrations run on deploy; commands (`npm run commands:register`) just go in the summary.
- **Don't upload** an addon to CurseForge (`--dry-run` only) and don't write into the WoW install
  (`~/Applications/World of Warcraft/…`) unless asked: give the command instead.
- Run the checks of what changed before calling it done (tests, lint, build), and say what wasn't
  checked (a browser, the game, Discord).

## Skills

- Changing an addon (`addons/`): follow the **addon-change** skill (tests, a change note in
  `addons/changes/` rather than a version bump or CHANGELOG edit, the publish task for Sérgio).
- Working the board ("check the board", "do GA-<n>"): follow the **board-task** skill (refined To do
  tasks only, one at a time).
- Any backoffice UI (`discord/assistant-backoffice`), from a task or from chat: follow the
  **ui-rules** skill: always responsive, never a horizontal scroll, nothing that appears
  (tooltips, search results, messages, spinners) changes a row's or the layout's height, and no
  emojis (the site's own icons, `Icons.tsx`).
- A UI change Sérgio asked for in chat (not from a board task): when it's done, follow the
  **ui-test-ticket** skill: a "Test: …" ticket assigned to him, one per feature.
- Buff, aura, blessing or totem assignments for WoW Forever (the raid setup's Suggest or Autosort,
  a buff or totem planner, what Raid Sort exports for them): the **forever-buffs** skill has what
  reaches the raid or only the party, what needs a talent or a book, the totem slots, and what is
  still unverified.
- How many tanks, healers and DPS a raid of each size takes, flex players, and who the raid setup's
  Autosort picks from the bench (Officers first, the event's raid size): the **raid-composition**
  skill.
- A Forever raid's bosses: the guild's strategy and what Autosort assigns per boss (dispels,
  interrupts, jobs), who removes or interrupts what, the raid files: the **forever-raid-bosses**
  skill. It is Sérgio's to edit and the only source: never add an assignment it doesn't ask for.
