# assistant-api

A NestJS app that is **both** the REST API used by [`assistant-backoffice`](../assistant-backoffice)
and the Discord bot — one process, one Nest DI container, organized into modules by concern
(`players/` for data, `bot/` for everything Discord-specific). It's the only service that talks to
Postgres.

## Getting started

```bash
cp .env.example .env   # fill in DATABASE_URL, DISCORD_* (see below)
npm install
npm run prisma:generate
npm run prisma:migrate # applies prisma/migrations against your Supabase database
npm run commands:register
npm run start:dev
```

## Tests

`npm test` runs the specs (`src/**/*.spec.ts`) with Node's built-in test runner through ts-node;
no extra dependencies. They cover the permission rules, the Discord sync (roles, cooldown, expired
authorization), the character and guild rules, token encryption and name parsing.

## Scripts

| Script                            | Purpose                                             |
| --------------------------------- | --------------------------------------------------- |
| `npm run start:dev`               | Run the API with hot reload (`nodemon` + `ts-node`) |
| `npm run start:worker` / `:dev`   | Run the background worker (see below)               |
| `npm run build`                   | Compile TypeScript to `dist/`                       |
| `npm run start`                   | Run the compiled API from `dist/`                   |
| `npm run commands:register`       | Push `src/bot/commands.json` to Discord             |
| `npm run prisma:generate`         | Regenerate the Prisma client                        |
| `npm run prisma:migrate`          | Create/apply a dev migration                        |
| `npm run prisma:deploy`           | Apply pending migrations only (CI/production)       |
| `npm test`                        | Unit tests (Node test runner + ts-node)             |
| `npm run lint` / `lint:fix`       | ESLint (flat config, typescript-eslint)             |
| `npm run format` / `format:check` | Prettier                                            |

## Endpoints

| Method | Path                                   | Purpose                                                                                                                                                     |
| ------ | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/guilds/:id/players`              | The guild's roster: its players only, any member of the guild                                                                                               |
| GET    | `/api/auth/login`                      | Starts "Login with Discord" (OAuth2, scopes `identify guilds`)                                                                                              |
| GET    | `/api/auth/callback`                   | OAuth2 redirect target; creates the session cookie                                                                                                          |
| GET    | `/api/auth/me`                         | Current user, or 401                                                                                                                                        |
| POST   | `/api/auth/logout`                     | Destroys the session                                                                                                                                        |
| POST   | `/api/discord/interactions`            | Discord's HTTP Interactions Endpoint — see below                                                                                                            |
| GET    | `/api/recipe-sources`                  | How recipes are obtained, as players' addons found it (no login) — see Professions                                                                          |
| GET    | `/api/guilds/:id/live-tags`            | What a post's tags can use: the roster's labels, roles and shape, and the sample reactions (Officers)                                                       |
| POST   | `/api/guilds/:id/live-tags/preview`    | `{ content }` with its tags filled in, for the post form's "Try the tags" (Officers; saves and posts nothing)                                               |
| GET    | `/api/guilds/:id/audit/enchants`       | Characters scored on the enchants their version expects: the roster (Officers), else your own — see Raid kit audit                                          |
| POST   | `/api/guilds/:id/audit/enchants/post`  | `{ serverId, channelId }`: puts that report in the channel (Officers) — see Raid kit audit                                                                  |
| GET    | `/api/guilds/:id/audit/raids`          | The raid nights whose combat log has been read, most recent first: the guild's (Officers), else the ones one of your characters was at — see Raid kit audit |
| POST   | `/api/guilds/:id/audit/raids`          | `{ fileName, gzip }`: reads a night's combat log and keeps the audit (Officers) — see Raid kit audit                                                        |
| GET    | `/api/guilds/:id/audit/raids/trends`   | The last 20 nights per raider, worst average first: every raider (Officers), else your own characters — see Raid kit audit                                  |
| GET    | `/api/guilds/:id/audit/raids/:auditId` | One night: every raider and every pull (Officers), else your own characters' rows of it; a night none of them was at is a 404 — see Raid kit audit          |
| DELETE | `/api/guilds/:id/audit/raids/:auditId` | Forgets one night's audit (Officers) — see Raid kit audit                                                                                                   |

Backoffice auth: Discord OAuth2 login using the **same Discord application** as the bot (add the
redirect URI under OAuth2 → Redirects; set `DISCORD_CLIENT_SECRET` and
`DISCORD_OAUTH_REDIRECT_URI`). On login, the user's Discord guilds are intersected with the `guilds`
table and stored in `guild_access`; a 7-day server-side session (`sessions`, httpOnly cookie) is
created. Guild membership is only refreshed at login. `/api/discord/interactions` has its own,
different auth: every request is signature-verified against `DISCORD_PUBLIC_KEY` (see below).

Everything not matching `/api/*` falls through to serving `assistant-backoffice`'s static build
(`public/`, populated by the root `Dockerfile`) — see `ServeStaticModule` in `app.module.ts`.

## The `bot/` module — Discord without a gateway connection

This bot **does not** open a WebSocket to Discord's gateway. Instead it uses Discord's
[HTTP Interactions Endpoint](https://discord.com/developers/docs/interactions/overview): Discord
POSTs every slash command invocation straight to `/api/discord/interactions`, signed with
Ed25519, and we're expected to answer within 3 seconds. That fits how this bot actually works —
it only handles slash commands (no message content, presence, or voice), so there's no need for a
persistent connection — and it means the bot needs no separate process, port, or container: it's
just another controller.

- `src/bot/commands.json` is the **source of truth** for command definitions (name, description,
  options). `npm run commands:register` (`src/bot/register-commands.ts`) pushes it to Discord's
  REST API — a one-off CLI script, not part of the running server, run manually whenever
  `commands.json` changes.
- `src/bot/decorators/command.decorator.ts` exposes `@Command('name')`, a method decorator
  (analogous to `@Get()`/`@Post()` on a controller) marking a provider method as the handler for
  that command name. See `src/players/players.command.ts` for the `list-players` example — it
  injects the same `PlayersService` the REST controller uses, no HTTP round-trip needed since
  everything's in one process.
- `src/bot/command-explorer.service.ts` uses Nest's `DiscoveryService` to scan every provider in
  the DI container on startup and register `@Command()`-decorated methods into
  `CommandRegistryService` — so adding a command elsewhere in the app (e.g. inside `PlayersModule`)
  needs no registration wiring here.
- `src/bot/discord-interactions.controller.ts` verifies the request signature (`discord-interactions`
  package, using Nest's `rawBody: true` option — see `main.ts` — so the exact raw bytes are
  available for verification alongside the normally-parsed JSON body), handles Discord's `PING`
  verification handshake, and dispatches `APPLICATION_COMMAND` interactions to
  `CommandRegistryService`, turning the returned string into a `CHANNEL_MESSAGE_WITH_SOURCE`
  response.

### Setting up the Discord application

1. In the [Developer Portal](https://discord.com/developers/applications), copy **Application ID**
   → `DISCORD_APPLICATION_ID`, **Public Key** → `DISCORD_PUBLIC_KEY`, and create/copy a **Bot
   Token** → `DISCORD_TOKEN`.
2. Run `npm run commands:register` (set `DISCORD_GUILD_ID` first for instant guild-scoped
   registration while developing; omit it for global registration, which can take up to an hour).
3. Set **Interactions Endpoint URL** (General Information tab) to
   `https://<your-deployment>/api/discord/interactions`. Discord will immediately send a test
   `PING` to verify it — the app must already be deployed and reachable for this to succeed.
4. For the Guild Chat Profession Listener plugin only: turn on **Message Content Intent** (Bot tab,
   Privileged Gateway Intents), so the bot can read the text of messages. Without it the plugin
   says so on its card in the Plugins tab, and everything else works as before.

### Guilds and access levels

The admin role name is a single setting, `adminRoleName` in `src/config/app.config.ts`
(`Guild-Assistant`). Access to a guild has three levels, combinable per user:

| Level                                         | How you get it                                                                            | What you can do                                                                                                                                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Guild-Assistant** (`guild_access.is_admin`) | Hold the role in **every** Discord server of the guild                                    | Create guilds; configure them: details, delete, add/remove servers, main server, Officer role. **Not** other people's characters                                                                      |
| **Officer** (`guild_access.is_officer`)       | Hold the guild's Officer role in its **main** server (the Guild-Assistant picks the role) | Add, edit and remove **every** player's characters, **and** configure the guild like a Guild-Assistant (except that adding a server still requires holding the Guild-Assistant role in _that_ server) |
| **Member** (any `guild_access` row)           | Be in any Discord server attached to the guild; no role needed                            | Add, edit and remove **your own** characters, and read **your own** characters' audit results                                                                                                         |

Officers being able to configure the guild is also the recovery path: because a Guild-Assistant needs
the role in _every_ server, a guild whose servers lose their role holders would otherwise be stuck.

The rules live in `src/auth/access-rules.ts` (pure functions, unit tested).

**Guild role mappings (optional):** besides the Officer role, an Officer can map two more guild roles,
**Raider** and **Social**, each to a role of the guild's main server
(`PUT /api/guilds/:id/role-mappings/RAIDER|SOCIAL`, `roleId: null` clears; role choices come from
`GET /api/guilds/:id/role-options`). They are stored in `guild_role_mappings` and shown in "Manage
guild" but don't grant anything or affect the roster yet; they're groundwork for roster setup. Like
the Officer role they belong to the main server, so changing the main server clears them.

**Rank column:** the character list shows a "Rank" per player: the guild roles they hold, as
Officer, Raider and/or Social, comma separated. It is worked out live from the player's Discord
roles in the main server (`GET /api/guilds/:id/ranks`, any guild member) and never stored. Discord's
member list is read once per request when the Server Members intent allows it, otherwise players are
looked up one by one (up to 100). Results are kept in memory for 60 seconds (`ranksCacheMs`) and
dropped whenever the guild's settings change.

Everyone with a `guild_access` row can see the guild's players. Changing the main server clears the
Officer role, since roles belong to a server. A guild always keeps at least one server and its main
server can't be removed directly.

- **Expired login:** if the session expires, or the stored Discord token can't be renewed (below)
  or Discord rejects it, the API ends the session and answers 401, and the backoffice sends the user
  through Discord login again (no consent screen if already approved). Transient Discord errors
  don't log anyone out.
- **Creating a guild:** any logged-in user (`POST /api/guilds`) picks name, realm, faction, game
  version and the Discord servers to attach, and which one is main. Only servers where the user holds
  the admin role, the bot is installed, and that don't belong to a guild yet are offered
  (`GET /api/guilds/eligible-servers`, after `POST /api/guilds/sync`). The creator becomes a Guild-Assistant of the new guild.
- **Player search:** `GET /api/guilds/:id/people` lists every human member of the guild's Discord
  servers (Discord's list-members endpoint, up to 10,000 per server) with their names and the names
  of their characters; the backoffice searches it, typo tolerant, when adding a character. This
  needs the **Server Members Intent** enabled for the application (Developer Portal → Bot →
  Privileged Gateway Intents; no gateway connection is used). Without it the search falls back to
  players we already know and says so. Adding by Discord ID only works for members of at least one of
  the guild's servers (checked with the bot token, which also gives the username). Discord usernames
  are stored on `players` when the bot sees the user, when a character is added, and lazily when
  players are listed.
- **How roles are read:** at login the API lists the bot's servers (bot token), and for each of the
  user's servers that the bot is in, reads the user's role ids (their token, scope
  `guilds.members.read`) and the server's roles (bot token). Officer status only needs the user's
  role ids in the main server. Results are stored in `guild_access` and `user_admin_servers`.

### Backoffice pages and routes

**Old guild addresses.** A guild's address comes from its game version, region, realm and name, so
renaming it (or changing those) changes it. The old address is kept (`guild_path_aliases`) and
leads to the new one: the server redirects page loads (a link in Discord, a bookmark) with a 302,
keeping the page and query, and the backoffice resolves in-app links with `GET
/api/guilds/resolve-path?path=`. A guild that takes an old address over removes its alias.

**Before logging in** every address shows the public landing page (`PublicPages.tsx`): what Guild
Assistant does, an **Add the bot to your server** button, and a secondary **Log in with Discord**.
`/privacy` is the privacy policy, readable logged in or out. Both read `GET /api/public/info` (no
login): the bot invite link (`BOT_INVITE_URL`, or, when unset, built from `DISCORD_APPLICATION_ID`
with the bot's permissions — the same link the guild setup instructions use), the admin role name, and
the contact address shown on the privacy page (`CONTACT_EMAIL`, optional). The public pages use the
app's own purple-and-gold colours and say plainly that the site is fan-made and not affiliated with
Blizzard or Discord; a Discord-coloured page that is only a "log in with Discord" button looks like a
phishing kit to Google Safe Browsing, which flagged the site once.

The backoffice is a single-page app with real addresses (the API serves `index.html` for any path
outside `/api`, so deep links and reloads work). `/` goes to the guild you last opened (remembered in
a cookie holding the guild id, so renaming a guild doesn't matter); with none, or one you have left,
it shows the **Overview** (`/overview`): your guilds, to pick one or add one. The **user menu** (top
right, your Discord username) links to the Overview, lists your guilds to switch between, adds a
guild, and logs out.

Every guild page lives under the guild's own address, built by the API (`path` on each guild):
`/<version>/<region>/<server>/guilds/<guild-name>`, all lower case with hyphens, for example
`/forever/eu/firemaw/guilds/relic-hunters`. "Server" is the WoW realm. The literal `guilds` segment
is there so this never collides with a character's own address (below), which sits at the same
depth: `/<version>/<region>/<server>/characters/<name>`. Two guilds can't share an address: the
database keeps name, realm, game version and region unique and the API also compares names ignoring
case and punctuation, and renaming a guild moves its address (the settings page follows it).

| Path                                                 | Page                                                     | Who                               |
| ---------------------------------------------------- | -------------------------------------------------------- | --------------------------------- |
| `/`                                                  | Your last guild, else `/overview`                        | anyone logged in                  |
| `/overview`                                          | Overview: your guilds                                    | anyone logged in                  |
| `/guilds/create`                                     | Set up a new guild                                       | anyone logged in                  |
| `/<version>/<region>/<server>/characters/<name>`     | A character's own page (guild-agnostic, below)           | anyone logged in                  |
| `/<version>/<region>/<server>/characters/<name>/bio` | Writing its bio                                          | its own player                    |
| `<guild>/`                                           | Welcome: the guild's welcome post                        | everyone in the guild             |
| `<guild>/edit`                                       | Write the welcome post                                   | Officers                          |
| `<guild>/roster`                                     | Roster (a character's name links to its own page, above) | everyone in the guild             |
| `<guild>/roster/create`, `/edit/:id`                 | Add / edit a character                                   | members: their own; Officers: any |
| `<guild>/roster/notes/:characterId`                  | The Officer note about a character, and its log          | Officers                          |
| `<guild>/posts?q=&page=`                             | Posts (search and page in the address)                   | Officers                          |
| `<guild>/posts/create`, `/edit/:id`                  | New / edit post                                          | Officers                          |
| `<guild>/audit`, `/audit/raids/:id`, `/audit/trends` | Raid audit: a night's combat log, read                   | everyone in the guild             |
| `<guild>/audit/enchants`                             | Enchant audit: the roster scored on its enchants         | everyone in the guild             |
| `<guild>/applications`                               | Applications: who applied with `/apply`                  | everyone in the guild             |
| `<guild>/plugins`, `/create/:kind`, `/edit/:id`      | Plugins: add one, the guild's plugins and honeypots      | Officers                          |
| `<guild>/officer-requests`, `/:id`                   | Members' messages to officers; officers reply            | Officers                          |
| `<guild>/settings`                                   | Guild settings, incl. the welcome post                   | Guild-Assistants and Officers     |

Members see Welcome, Roster, Professions, Events, **My audit** and Applications in the navigation; opening any other
page sends them to the guild's welcome page. The audit pages are the same pages an Officer opens, with
only what is theirs on them ("Who sees what", below). An address that isn't one of your guilds says so and links back to the Overview. Save and
Cancel on a create/edit page return to the list you came from, search included. After logging in
you land back on the page you were on. A character's own page is the exception: it isn't under any
guild's address (see "Characters, players and guilds" below), so there is no "list you came from" to
return to — its own back link falls back to the Overview.

**Welcome post.** Optional markdown text on the guild (`guilds.home_markdown`, null until an Officer
writes one), shown on the Welcome page to everyone in the guild (`GET /api/guilds/:id/home`) and written by
Officers only (`PUT /api/guilds/:id/home`, up to 10,000 characters; an empty text removes it), on the home page's edit link or in guild Settings, with a Preview toggle. It is
rendered with `react-markdown` (GitHub flavour) which only builds elements and never raw HTML, so
what an Officer writes can't inject scripts into what members see.

### Guild picture and banner

- The guild header shows the **picture of the guild's main Discord server** on the left, with the name
  above and "Realm · Faction · Version · Region" below. The icon hash is stored on each server
  (`discord_servers.icon`) and refreshed whenever a member's Discord sync runs (login, or a stale
  re-sync), so a newly added server shows its picture after the next sync. Servers without an icon
  show the guild's first letter.
- An optional **banner** goes above the guild name (Settings → Banner; Guild-Assistants and Officers).
  PNG, JPEG, GIF or WebP up to 2 MB; the type is checked from the file's bytes (SVG is refused as it
  can carry scripts). It is stored in the database (`guild_banners`) and served, to members of the guild
  only, by `GET /api/guilds/:guildId/banner?v=<version>`; `PUT` (raw image body) and `DELETE` on the same
  path set and remove it. Guild DTOs carry `bannerVersion` so a new banner is a new, cacheable URL.

### Buttons and forms (Discord components)

Clicks on message buttons and submitted pop-up forms (modals) arrive at the same interactions endpoint
as slash commands, so nothing extra is configured in the Developer Portal. Handlers are methods marked
`@Button('prefix')`, `@Select('prefix')` (select menus) or `@Modal('prefix')`
(`src/bot/decorators/interaction-handler.decorator.ts`); the component's `custom_id` is
`<prefix>:<state>`. A handler answers with a private message (text, or `{ message }` with embeds and
components, which a slash command can answer with too), opens a modal, or (`{ update }`) replaces the user's own private message it was clicked
on — used to step through a flow like the event sign-up's character and role menus. Unknown or failing buttons get a private
"no longer available" / "something went wrong".

- **Reply button** (`contact-reply:<guildId>:<conversationId>`) under an officer's answer in the
  member's DM: opens a "Your message" form and, on submit, runs the same code as `/contact-officer`
  with that conversation id (so the cooldown, length limit and lock apply). It first checks that the
  clicker started the conversation, so a forwarded DM can't be used by someone else.
- `npm run commands:register` also prints every command's id (the number in `</name:id>` mentions).

### Images in officer requests

- `/contact-officer` and `/contact-officer-reply` take an optional **`image`** (PNG, JPEG, GIF or WebP, up
  to 5 MB, one per message); the backoffice reply box has an **Attach image** button.
- The bot downloads the file (only from Discord's own CDN), checks its bytes, and re-uploads it under a
  neutral name (`image.png`) in the request channel and in the member's DM, so the member's file name
  never shows. **Metadata inside the picture (EXIF, what the picture shows) is not removed**, so an
  anonymous sender can still be identified by the picture itself.
- Discord's file links expire, so a copy is also kept in `officer_attachments` (one per message, deleted
  with the message and the conversation). The backoffice shows it from
  `GET /api/guilds/:guildId/officer-requests/:id/messages/:messageId/image` (Officers only).
- `/contact-officer`, `/contact-officer-reply` and the Reply button's form answer "sent" at once and
  do the work afterwards, so a big image can't go over Discord's 3-second limit; the answer is then
  replaced with the result, or with what went wrong.

### Live reactions in a post's text

A post's text can show who reacted to a message:
`{{reactions sourcePost="Raid signup" emoji=👍 show="reactions.map((r) => r.displayName)"}}`.

- **`sourcePost`** says which message to read: its Discord **message id** (Copy Message ID, or **Copy ID** on
  a live post) for any message in one of the guild's servers, a **link** (Copy Message Link; the way to
  reach a message in a thread), or the **name** of a scheduled post of the guild (case does not matter;
  it must be unique). Leave it out for the post the text is in. A bare id says which message but not
  which channel, so on save it is looked for: first among the bot's own posts, then in every text channel
  of the guild's servers that the bot can see (8 channels at a time, stopping when found), and remembered
  as channel + message so the search happens once. A link is refused unless its server belongs to the
  guild, its channel really is in that server and the bot can read the message (View Channel + Read
  Message History, which the invite link grants). So a post can show the reactions of messages nobody
  scheduled here, e.g. a Raid-Helper signup or an officer's own message.
- **`emoji`** is 👍 or a server emoji `<:name:id>` (or `<a:name:id>`; type `\:emoji:` in Discord to get
  it). Custom emoji are stored as `name:id`, and the reactions of any emoji on the message can be read,
  whichever server it comes from.
- **`show`** is a **JavaScript expression** (there are no keywords), evaluated with `reactions`: an array
  with one object per person who reacted:
  `{ id, tag, name, displayName, characters }`. `tag` is `<@id>`; `name` the Discord name (global display
  name, else username; never the id, which is `id`); `displayName` the nickname they have in the
  message's server, else `name`; `characters` their characters in the guild (an empty array if none),
  oldest first, each `{ name, firstName, lastName, attributes, class, race, roles, mainSpec, level,
classIcon, roleIcons }` (`name` is "Merric Stone", `attributes` the names of the guild attributes it has, A–Z
  (a guild says what a main is with one, e.g. "Main"), `race` empty when it is unknown, `roles` a list of "Tank",
  "Healer", "Melee DPS", "Ranged DPS"; `mainSpec` the one of them it mainly plays **in this guild**
  (written the same way), or `null` when no one has set it — it lives on the character's membership
  (`character_guild_memberships.main_spec`), so the same character can be another guild's healer;
  `classIcon` the class's icon as Discord emoji text, ready to
  put in the post — `<:i_druid_…:123>`, the bot's own emoji, uploaded the first time it is needed —
  and `roleIcons` each role's the same way, in the order of `roles`; '' where there is none). Left out, `show` is
  `reactions.map((r) => r.name)`. An array result is joined with ", ". Examples: `reactions.length`,
  `reactions.map(r => r.tag)`, `reactions.map(r => (r.characters.find(c => c.attributes.includes('Main')) || r).name)`
  (the character with the guild's "Main" attribute, else the Discord name), `reactions.flatMap(r => r.characters).filter(c => c.roles.includes('Tank')).map(c => c.name)`.
  Options may come in any order; a value with spaces goes in quotes, inside which `}}` and `${…}` are
  just text (use `\"` for a double quote, or single quotes). Up to 5 tags per post; a wrong tag, an
  unknown source or an ambiguous name is refused on save.
- **Sandbox:** expressions run in QuickJS (a JavaScript engine compiled to WebAssembly, via
  `quickjs-emscripten`), not in Node: no files, network, `process` or `require`, a fresh engine for every
  evaluation, stopped after 100 ms and 16 MB. Each expression is run once on sample data when the post is
  saved, so a syntax error or an unknown name is refused with its reason; a failure that only happens with
  real data shows in the post as `⚠️ (TypeError: …)` instead of breaking it. It only runs when the people
  changed (the hash), so the cost is small.
- **Tracking:** saving a post keeps one `post_tracking` row per source and emoji in line with its text
  (rows appear, stay or go with the tags; deleting a post removes them). A row remembers how the text
  pointed at the message (`post_ref`) and which one that was when saved (a scheduled post, or the channel
  and message ids), so renaming the other post does not break a post that is already up; saving the text
  again looks the name up afresh. The post's text is the _template_; what is in Discord is kept in the
  task state (`renderedContent`).
- **Refreshing:** every scheduler tick (a minute) the worker reads, for each tracked post that is in
  Discord, who reacted (the bot's own reaction left out), looks up their characters in the database
  (no Discord calls) and hashes the list. Only when the hash changed (someone reacted, un-reacted,
  renamed, or a character of theirs changed) is the message edited, and only if the rendered text really changed. Edits
  that show people never ping them. A scheduled post is rendered right before it goes out. A message
  longer than 2000 characters is cut. Names come free with Discord's reaction list (no server nicknames,
  which would need a lookup per person).
- **Backoffice:** clicking a reaction on a post shows who reacted. The post form has a collapsible
  "Live tags" help with this syntax, a message's own Preview tab marks the tag without filling it in,
  and **Try the tags** beside the help fills it in for real (see below).
  Tracking has no end date: remove the tag (or the post) to stop it.

### The guild roster in a post (`{{roster …}}`)

`{{roster show="roster.map((c) => c.name)"}}` in a message's text is replaced by whatever the
`show` expression makes of the guild's characters. It works like the reactions tags (same options
syntax, same QuickJS sandbox, checked on save with sample data, `⚠️ (…)` if it fails with real data).
Its only option is `show` (left out: every character's name); the list is called `roster`.

- **`roster`** is an array with one entry per character of the guild, sorted by name:
  `{ name, firstName, lastName, attributes, class, race, roles, mainSpec, level, armoryLink, discordUser }`
  (the same character fields as `characters` in a reactions tag, plus `armoryLink`: the character's armory
  page from the game version's `armoryLink` template, or `null` when the version has none). `roles` and
  `mainSpec` are the ones this guild plays it as, not another guild's (see "Roles and main spec (per
  guild)"). A character belongs to a player (`players.discord_user_id`), so
  `discordUser` is the Discord user who plays it: `{ id, tag, name, displayName, roles }` where `tag` is
  `<@id>`, `name` the Discord name we know (else the id), `displayName` their nickname in the guild's main
  server (else `name`) and `roles` the **names of their Discord roles** in that server (`@everyone` left
  out). Examples: `roster.length`, `roster.filter(c => c.attributes.includes('Main')).map(c => c.name)`,
  `roster.filter(c => c.discordUser.roles.includes('Raider')).map(c => c.name)`,
  `roster.filter(c => c.attributes.includes('Switcher')).map(c => c.name)`,
  `roster.filter(c => c.mainSpec === 'Healer').map(c => c.name)` (the guild's main-spec healers),
  ``roster.filter(c => c.attributes.includes('Main')).map(c => `${c.classIcon} ${c.name}`)`` (the
  guild's mains with their class icon). There is no built-in "main": each guild uses its own
  attribute for it. Attributes are part of the
  roster hash, so giving or taking one updates the posts that show it.
- **Nicknames and roles come from Discord**, so they are read with one member listing and one role listing
  of the main server (the bot's Server Members Intent), or one lookup per player (at most 100) when that
  intent is off, and kept for 5 minutes. They are part of the roster hash, so a role change shows in a post
  within a few minutes. If Discord cannot be reached, users show their Discord name and no roles until the
  next attempt.
- **Updating:** each pass of the worker (a minute) looks at the posts in Discord whose config has a
  roster tag, loads the guild's roster once per guild and compares its **hash** with the one the post was
  last written from (`state.rosterHash`). Only when it differs are the post's messages written again, and
  a message is edited only if its text really changed. So an unchanged roster costs one query per guild;
  no change tracking on characters is needed. Edits that show people never ping them.
- The roster is also filled in when a message is first sent, and when a live message is saved. It is not
  limited to Officers' view: it lists every character of the guild.

### Links to other posts and events (`{{link …}}`)

`{{link id=<uuid> text="Sign up here"}}` in a message's text becomes a link to the Discord message of one
of the guild's posts (a `scheduled_tasks` row) or events (`signup_events`), by its id: the UUID at the end
of its backoffice address (`…/posts/edit/<id>`, `…/signup/<id>`). Same options syntax as the other tags.
It can also be written as a Discord link, `[Sign up here]({link:<uuid>})`: the same tag with that text,
for the first message (`part` needs the `{{link …}}` form); `\[` and `\]` put brackets in its text.

- **Options:** `id` (required, a UUID; anything else is refused on save), `text` (what the link says:
  `[text](https://discord.com/channels/<server>/<channel>/<message>)`; left out, the bare message link,
  which Discord shows as the message it opens; `[` and `]` in it are escaped) and `part` (which message
  of a post, from 1; default 1. An event has one, its sign-up post, so `part=2` of an event goes nowhere).
  Up to 20 per message, of either form.
- **Resolving** (`TrackingService.resolveLinks`): one query for the ids among the guild's posts and one
  among its events, both filtered by `guild_id`, so another guild's id finds nothing. A post's link is
  its `part`-th message from `state.messages` (not deleted); an event's is `server_id`/`channel_id`/
  `message_id`, unless it is archived. Not found, another guild's, not posted yet (a draft or scheduled
  post, a scheduled event), deleted in Discord or archived: the tag is **left out entirely** (text
  included), so there is never a broken link nor a raw tag in Discord. Nothing is refused on save for
  pointing nowhere: the target may well be posted later.
- **Updating:** like roster tags. Each pass of the worker looks at the tracked posts in Discord whose
  config has a link tag (`config::text ~ '[{][{][[:space:]]*link|[{][[:space:]]*link[[:space:]]*:'`), resolves their links and compares
  the hash of the addresses with the one the post was last written with (`state.linksHash`). Only when it
  differs are the messages written again, and a message is edited only if its text changed. So a link to a
  post sent later appears within a minute of it, and disappears when that post is deleted. Links are also
  filled in when a message is first sent, when a live message is saved, and on every re-render for
  reactions or the roster.
- **Backoffice:** the message's Preview tab marks the tag (`⟦ link · text ⟧`); **Try the tags** fills it in
  from the guild's real posts and events (a toast says how many go nowhere) and lists the guild's 5 latest
  posts and 5 latest events (`linkTargets` in `GET /api/guilds/:id/live-tags`), a click putting a link to
  one in the box.

### Trying a tag before posting (`live-tags`)

**Try the tags**, beside the live-tags help in the post form, fills a message's tags in without
saving or posting anything (`live-tags-preview.ts`, Officers only):

- `POST /api/guilds/:id/live-tags/preview` renders the text through the very same
  `renderContent` a post goes through, so what it shows is what the post would say. A roster tag
  runs on the guild's **own roster**; a link tag on its **own posts and events** as they are in
  Discord now (`links` and `missingLinks` say how many it has and how many go nowhere); a reactions
  tag runs on the **made-up people** of
  `SAMPLE_REACTORS`, the ones every expression is already checked against on save, because the post
  whose reactions it reads has usually not been sent yet (and a preview must not depend on Discord,
  nor on anyone having reacted). The drawer says so beside the result, with how many they are.
- A tag written wrongly comes back as `error`, in the words saving would refuse it with; an
  expression that _fails_ stays inside the text as `⚠️ (…)`, exactly as the post would show it.
- `GET /api/guilds/:id/live-tags` gives the drawer what the expressions can match: every guild
  attribute and Discord role **in use on the roster** (A–Z, each once), the first few characters as
  an expression sees them, the roster's size, and the sample people. The names matter because a
  filter on a label the guild does not have renders nothing and still saves cleanly: the save-time
  check runs on sample characters, whose attributes are only `Main` and `Switcher`.

### Clearing a channel (`/clear-channel`)

- **`/clear-channel [channel]`.** Deletes every unpinned message of the channel (default: the one you
  are in). Only for holders of the guild's Officer role in its main server; anyone else gets a private
  "you don't have permission" answer. The channel must be a text channel of the same server.
- The answer is private. Deleting takes longer than Discord's 3 seconds, so the command answers
  "Clearing…" at once and edits that message with the total (or the error) when it is done.
  Messages younger than 14 days go 100 at a time; older ones one by one, so a big old channel takes a
  while. One clear per channel at a time. There is no confirmation step.
- The bot needs View Channel, Read Message History and Manage Messages in that channel (the invite
  link's permissions include them). Run `npm run commands:register` after deploying.

### Plugins

Officers add plugins in the backoffice's **Plugins** tab: features that run on their own, on a
schedule (or, for a _live_ kind, as messages arrive). Each is an instance of a plugin **kind**; the tab lists the kinds to add, then the guild's
plugins with their next run and last 5 runs, and Run now / Edit / Pause / Remove.

Honeypots (below) and Roster Simulators (below) are listed there too, as the **Honeypot** and
**Roster Simulator** kinds, though they aren't plugins in the API: they keep their own table and endpoints (`/api/guilds/:id/honeypots`, `/api/honeypots/:id`),
so `plugin-kinds` and the MCP plugin tools don't include them. The backoffice adds Honeypot to the
kinds to add (`/plugins/create/honeypot`) and its honeypots after the guild's plugins, each with
Log / Go live (or Back to test mode) / Pause / Remove; they can't be edited. The old Honeypots tab's
addresses (`/honeypots`, `/honeypots/create`, `/honeypot`) lead there. The list can be searched
(name, type, channel, schedule, what it does, its mode) and filtered by type, Honeypot included,
both kept in the address (`/plugins?q=raid&type=honeypot&type=channel_cleanup`); all in the
backoffice, over what it already loaded.

A Roster Simulator is added the same way (`/plugins/create/simulator`) and listed with Open /
Filters / Remove; its own pages are `/plugins/simulator/:id` and `/plugins/simulator/:id/edit`, and
its endpoints are `/api/guilds/:id/roster-simulations` and `/api/roster-simulations/:id`.

- **Channel Clean Up** (`CHANNEL_CLEANUP`): deletes a channel's messages daily, weekly (a weekday) or
  monthly (a day 1-31; a shorter month runs on its last day), at a time in the guild's timezone.
  Two switches on its form say what survives, both on by default: **Keep pinned messages**
  (`keepPinned`) and **Keep messages from bots** (`keepBotMessages`: sign-up posts, Raid-Helper).
  With both off it empties the channel, pins and all, the way a Recurring Event does; a plugin
  saved before `keepPinned` existed keeps its pins, as it always did. It deletes the way
  `/clear-channel` does (`src/moderation/channel-cleaner.ts`).
  A run stops after 3 minutes (within the worker's 5-minute lease) and the next carries on a minute
  later from where it stopped, until the channel is done. Creating one asks for confirmation.
- **Recurring Event** (`RECURRING_EVENT`, event sign-ups' kind: `src/signup/recurring-event.plugin.ts`):
  weekly (e.g. every Wednesday at 23:00), it archives the events still open in its channel,
  deletes every other message there, pinned and bots' ones too (the Channel Clean Up code with
  `keepPinned: false`; a big channel carries on a minute later, and the event is posted once it is
  empty), and posts the
  next one from its saved event form (type, name, description, timezone, who can sign up, when
  invites start, and its raids: each one's location, size, teams and Loot System) for
  the next chosen weekday and time (e.g. next Wednesday at 20:00). Its **invite time** (`inviteTime`,
  "HH:mm", empty for none) is put on each event it posts, worked out for that event's own day like a
  single event's (`parseInviteTime`: the evening before when it is later than the event's time), so
  the posts say "📨 Invites from …" and RaidSort can invite from then without anyone editing the
  event. A week whose clocks change at that hour is posted without one, and the run says so. The events belong to the Officer
  who added the plugin. When it is added, its first event is posted right away or at a date and
  time picked in the form (`firstRun` on create: `now` or `yyyy-MM-ddTHH:mm`, any plugin kind);
  that first post archives and deletes nothing, then the weekly schedule takes over. Editing it changes the
  events it posts from then on, not the one already posted; **Pause** suspends it (nothing is
  archived or posted until resumed).
- **Loot System** (`LOOT_SYSTEM`, event sign-ups' kind: `src/signup/loot/`): a group of
  soft-reserves on softres.it, with its own settings (a main raid's, an alt raid's), picked per
  raid on an event's form or a Recurring Event's. A live kind ("Every minute"): the sign-ups' worker does its
  work. See Loot (soft-reserves) under Event sign-ups below.
- **Guild Chat Profession Listener** (`PROFESSION_LISTENER`, professions' kind:
  `src/professions/crafter-listener.service.ts`): answers "who can craft …?" in a channel. See
  Professions below.
- **Live kinds** (`live: true` in the `PluginKindDef`): no schedule. It acts as things happen in
  Discord, so the worker's schedule never runs it: its schedule columns hold a placeholder (daily
  at 00:00, no timezone) and `next_run_at` stays null, and **Run now** is refused (and not shown).
  What it does is still logged as its runs (the Log), and its `notice` (what keeps it from working
  right now) shows as the card's one status line, with its last failure. Its card says "As
  messages arrive" where a schedule would be, or its `liveText` ("Every minute").
- **Timezone:** each plugin's schedule is read in its own timezone, picked in its form (`timezone`:
  null for the guild's server time, following its region; else a zone or offset, see
  `src/config/timezones.ts`). Posts take a `timezone` for their date the same way (not stored: the
  post keeps the instant).
- **Tables:** `guild_plugins` (one row per plugin: kind, name, schedule and its timezone, `config`
  and `state` JSON per kind, last run) and `plugin_runs` (history), in `prisma/plugins.prisma`.
- **Worker:** `PluginRunnerService` checks every minute, claiming due plugins like scheduled tasks
  (`FOR UPDATE SKIP LOCKED` plus a lease). A failed run is retried after 5 minutes, up to 3 times in
  30 minutes, then waits for the next occurrence.
- **API** (Officers): `GET /api/guilds/:guildId/plugin-kinds`, `GET|POST /api/guilds/:guildId/plugins`
  (`POST` needs `confirm: true`), `PATCH|DELETE /api/plugins/:id`, `POST /api/plugins/:id/run-now`.
- **A new kind:** add it to the `PluginKind` enum (and a migration), write a `PluginKindDef`
  (`label`, `description`, optional `scheduleKinds`, `parseConfig`, `run`) and give it a form in
  the backoffice (picked by kind in `src/plugins/PluginFormPage.tsx`). A built-in kind goes under
  `src/plugins/kinds/` and in `PluginKindRegistry` (`src/plugins/plugin-kinds.ts`); a feature that
  can be taken out on its own adds its kind with `PluginKindRegistry.add` from its own module, as
  sign-ups do. Scheduling, leases and run history are shared.

### Contacting the officers (`/contact-officer`)

Members write to the officers privately with the bot; officers answer from Discord and read the
history in the backoffice. Every answer the bot gives is ephemeral (only the person who used the
command sees it).

- **Channel.** A Guild-Assistant or Officer picks the **Officer Request Channel** in guild Settings
  (`PUT /api/guilds/:id/officer-request-channel`; the bot posts a short note there to prove it can
  write). Until it is set, `/contact-officer` answers "The Officer Request Channel is not setup for
  your guild, please contact an officer to set it up."
- **`/contact-officer message [anonymous] [conversation-id]`.** Posts an embed in the request
  channel. The first message creates a conversation with a random **8-digit id, unique within the
  guild**, and decides for good whether the member is anonymous (default: yes); later messages
  ignore `anonymous`. An anonymous member is shown as "Anonymous member"; otherwise as a profile
  link (no ping). The member is told the id and how to continue. Continuing needs `conversation-id`
  and only works for the member who started it (anyone else is told it doesn't exist). A member can
  send one message every 30 seconds.
- **`/contact-officer-reply conversation-id message`.** Only for holders of the guild's Officer role
  (checked in the main server); everyone else is told they don't have permission. The reply is
  posted in the channel as a reply to the request, showing the officer, saved, and sent to the
  member by **DM**: it names the guild, the officer, quotes the original request, and explains how to
  answer (`/contact-officer` with the conversation id). If the DM can't be delivered (DMs closed) the
  reply is still saved and posted, and the officer is told.
- **Privacy.** The member's Discord id is stored (the bot needs it to DM and to check who may
  continue a conversation) but is never returned by the API for an anonymous conversation: the
  conversation is fetched by its id, and the DTO leaves out the member entirely (unit tested). Officers
  are never anonymous.
- **Locking and deleting (backoffice, Officers).** _Lock_ (and _Unlock_) on the conversation page stops
  anyone writing to it: `/contact-officer` with that id and `/contact-officer-reply` (and the reply
  box) answer that the conversation is locked and that a new one can be started. _Delete_ removes the
  conversation from the database and deletes every message the bot posted for it in the Officer
  Request Channel (each message's Discord id is stored). DMs already sent to the member stay. Routes:
  `PUT /api/guilds/:guildId/officer-requests/:id/lock` (`{ locked }`) and `DELETE …/officer-requests/:id`.
- **Backoffice** (Officers only): **Officer requests** lists conversations, most recently active
  first, ten to a page, with a search by id or text (`/officer-requests?q=&page=`) and an "Awaiting
  reply" badge. `/officer-requests/:conversationId` shows the whole conversation and a reply box (same delivery as the command: a DM plus a post in the request channel), each
  message labelled as the member (anonymous or by name) or as an officer, by name.

Not built yet: deleting old conversations after a while, and blocking a sender.

### Applying to the guild (`/apply`)

A player applies from a server of the guild; the guild talks about it in Discord, and an Officer
decides on the website. `src/applications/`, tables `application_settings` and `guild_applications`
(`prisma/applications.prisma`).

- **`/apply character-name primary-role [optional-role] [referral] [private]`.** What an application
  shows is the gear and talents the character was last **logged out** in (that is what the armory
  has). The command first opens a form for a **written introduction** (up to 2000 characters, can be
  left empty), then answers, privately, with a reminder to log out in the raiding gear and spec, and
  a **Send application** button. The armory is read when the button is pressed. The draft
  waits an hour (in the cache); a send that failed for a reason that can pass (the armory or Discord
  not answering) keeps its button.
- **What it does.** The character is added to the guild's roster as the applicant's, with the roles
  applied for and the primary one as its main spec, and gets the **Applicant** tag. One that Guild
  Assistant knows already keeps its roles, and one that is on the roster already can apply too. Refused: a character of
  someone else's, of the other faction, or missing from the armory; a role its class can't play; and
  a second application while one is open.
- **The post.** An embed with the link to the character's page, level, race, class, the introduction,
  roles, spec, the referral, its **equipment** (armor, jewelry and weapons, each item a link to
  Wowhead) and its **picture** in the armory. The items are kept as they were when it was sent; the
  picture is Blizzard's address, which follows the character. A
  public application is a **post in a forum channel**; a private one is a message in a text channel
  with a thread. If Discord refuses the post, nothing is kept (a character added for it leaves the
  roster) and the problem is listed on Officer requests.
- **Deleting it.** Deleting the post in Discord (the forum post, or the message in the private
  channel) deletes the application from the database, decided or not, and takes the Applicant tag
  off if it was still open; the character stays on the roster. Deleting only the thread on a private
  one leaves it. The background worker hears of it as it happens, and when it starts it asks Discord
  about the newest 100, for those deleted meanwhile (`ApplicationPostsService`).
- **The Applications tab** (`/applications`). Everyone in the guild sees the public applications;
  only Officers get the private ones, who decided, the settings (the two channels, the Applicant tag
  and the Rejected tag: guild attributes, all four optional) and **Approve** and **Reject**. A
  channel that isn't set takes no applications of its kind.
- **Deciding.** The post's name gets a check or a cross in front (none while it is open) and its
  thread is locked; the character loses the Applicant tag, and a rejected one stays on the roster
  with the Rejected tag. Discord goes first: if the post can't be changed, nothing is decided and the
  Officer is told why. Approving can also **message the
  applicant**, only when the Officer ticks it, with an optional text of theirs; rejecting never does.
- **Bot permissions.** In the forum: View Channel, Create Posts, Embed Links, Manage Posts, and the
  forum must not require tags. In the private channel: View Channel, Send Messages, Embed Links,
  Create Public Threads, Manage Threads. The tab warns when one is missing
  (`src/problems/channel-permissions.ts`). A private application is as private as its channel.
- Routes: `GET /api/guilds/:guildId/applications`, `GET`/`PUT …/applications/settings`,
  `POST …/applications/:id/approve` (`{ sendMessage, message }`) and `POST …/applications/:id/reject`.

### Background worker, posts and honeypots

Officers manage these in the backoffice: posts under a guild's **Posts** tab, honeypots among its
**Plugins** (Officers only). The worker that runs them is internal:
officers never see it.

**Running the worker.** `src/worker.ts` is a second entrypoint of the same codebase: a Nest
application context (no HTTP, no login) that needs only `DATABASE_URL` and `DISCORD_TOKEN`.

- `npm run start:worker` (`node dist/worker.js`); `npm run start:worker:dev` locally.
- On Render: a Background Worker (or any always-on service) built from the same Dockerfile with the
  start command `node dist/worker.js`.
- On a single instance you can instead set `WORKER_IN_PROCESS=true` on the web service and it runs
  inside the API process. Do not do both: two gateway connections would double-handle honeypots.

**Scheduler.** The worker checks for due work right at start-up and then every 60 seconds (a post
due at 20:00 goes out between 20:00 and 20:01). Due rows of `scheduled_tasks` are claimed in the
database (`FOR UPDATE SKIP LOCKED` plus a 5-minute lease), so several workers can run safely.
Times are entered and shown in the guild's region timezone (`src/config/regions.ts`, DST-aware).
Nothing is dropped: whatever is overdue runs, late rather than never. A failed run is retried after
5 minutes, up to 3 attempts, and the error is shown to the officer. Runs are at-least-once: if the
worker dies between posting and saving, one post can be repeated after the lease expires. The
schedule engine (`src/tasks/schedule.ts`, the catch-up of recurring tasks) also supports daily,
weekly and monthly schedules, unused by posts, for plugins (below).

**Posts.** A post is sent **once**, as **one or more messages** ("parts"), and one database row tracks
it (recurring events will be a separate flow). Markdown text goes to a channel of one of the guild's
servers at a chosen date and time, with optional reactions added by the bot (polls); the backoffice
previews the markdown with mentions shown by name. A post moves through these states:

- _Scheduled_: not sent yet. The date can be changed, "Post now" sends it right away, "Pause" holds it
  (resuming one whose time has passed sends it immediately).
- _Posted_: every message is in Discord. Saving edits those messages; the live reaction counts of each
  (`GET /api/tasks/:id/reactions?part=n`, without the bot's own vote) show right on the post and
  refresh every 10 s while the page is visible. The counts are kept on the post
  (`scheduled_tasks.reaction_counts`) and read from Discord again at most every 15 s per message,
  however many people have the page open (overlapping reads share one; if Discord fails, the last
  counts are shown). While it is live it cannot be sent again or moved to a new date or channel.
- _Tracked_ (on by default; **Track reactions and live tags** on the post, or `POST
/api/tasks/:id/tracked` with `{ tracked }`): the worker keeps the post's live tags (reactions,
  roster, links) up to date and its counts are re-read. Off, both stay as they last were: worth it for an
  old post, as the worker checks every tracked post every minute.
- _Partly posted_: a run stopped halfway (Discord refused the third message, say). What was sent is
  kept, and the retry (or "Post now") sends only the missing messages, so nothing is sent twice.
- _Deleted from Discord_ (**Delete post**, `POST /api/tasks/:id/delete-post`): every message is removed
  but the post stays, so it can be sent again with "Post now" or a new date.
- _Untracked_ (**Untrack**, `DELETE /api/tasks/:id`): the row and its history are removed from the
  backoffice and the database. Whatever it posted stays in Discord and can no longer be deleted from
  the backoffice (the UI warns about this; delete the post first if it should go too). The button is
  only offered while the post has a message in Discord; for one that was never sent (or was
  already deleted from Discord) the same call is labelled **Delete**, since there is nothing to leave
  behind.

**Several messages.** `config.parts` is the list (1 to 10) of `{ id, content, seedReactions,
embedLinks, delaySeconds, imageIds }`; `state.messages` records, per part id, the Discord message
(`messageId`, channel, the text as posted, its images and link-preview setting, and `deleted` when it
was removed in Discord). Both are JSON, so there is no table for parts. At the scheduled time the worker
sends the parts **one after the other, in order**, waiting `delaySeconds` (0 to 60, at most 240 in
total, so a sequence stays inside the worker's 5 minute lease) before each except the first. Progress
is saved after every message. Each part has its own text, reactions, link-preview setting and images.

- **Order is fixed once posted, and nothing can be added.** Messages already in Discord keep their order
  (Discord cannot move a message): they can be edited or removed, but no message can be added to a post
  that is in Discord (delete the post first). Messages that are not in Discord yet, including the
  rest of a post that stopped halfway, can be reordered and removed freely. **Removing** a posted
  message from the post deletes it from Discord.
- **Saving a live post edits only what changed**: the messages whose text, images or link previews
  differ (an image change replaces that message's attachments).
- The form has one card per message (move up/down, remove, text, images, reactions, links, wait), a
  preview of each message with its images, and a **preview of the whole sequence**.
- A `{{reactions …}}` tag can say which message it reads: `part=2` (default: its own message for a tag
  reading its own post, the first message of another post). **Copy ID** (a message's Discord id) is on the message's card in the edit form, and on the Posts
  list only for a post with a single message; **View in Discord** always opens the first message.

**Images and files.** Each message can have up to 4 images or files, 5 MB each, shown under its
text: images (PNG, JPEG, GIF or WebP) and PDF, TXT, CSV, ZIP, MP3, OGG, WAV, FLAC or M4A files (see
`post-files.ts`). An image is recognised by its content; a file's extension must be on that list and
its content must match, so programs, scripts and web pages are refused. The inside of a ZIP is not
checked. They are uploaded from the form (`POST /api/guilds/:guildId/post-images`, Officers; what
they are at `GET …/post-images?ids=`; preview, or download for a file, at `GET …/post-images/:id`)
and kept in the `post_images` table, because a post goes out later. One belongs to no post until the
post that lists it is saved; uploads never used are removed by the worker after a day, and those a
post stops listing are removed when it is saved. Deleting a post deletes them. Images are sent as
`image-1.png`, … (original names are not kept); files keep their cleaned-up name.

The list (`GET /api/guilds/:id/tasks?query=&page=`) shows ten posts to a page, newest date first.
The search covers every page: each word must appear in the name or the text of a message (case-insensitive,
partial words count). Pagination is by offset, so a post added while you browse can shift a page.

Posts never ping `@everyone`/`@here` (only user and role mentions are allowed).

**Honeypot.** A channel where anyone who posts is permanently banned, with their messages from the
last hour deleted (`delete_message_seconds = 3600`). Created from the backoffice: use an existing
channel or have the bot create one (with a description/topic and a first post), and pick a log
channel. It needs the guild's Officer role to be set (Officers are never banned). Also exempt: the
bot, other bots, the server owner and Administrators.

- **Test mode** (the default): nothing is banned; the bot only writes to the log channel what it
  would have done. Going live needs an explicit confirmation. Every action is stored in
  `honeypot_events` and the last ones show in the honeypot's Log. Someone who is exempt (an Officer, the
  server owner, an Administrator) is also logged in test mode, as "would **not** be banned: they are
  an Officer", so the honeypot can be tried out with your own account (once per 5 minutes per person;
  bots stay silent). Nothing is stored for them, and once the honeypot is live exempt people are not
  logged to the channel, only in the server logs.
- Enforcement uses the bot's gateway connection in the worker, with the non-privileged `Guilds` and
  `GuildMessages` intents only (message text is not read; no portal setting needed). The Guild Chat
  Profession Listener, which does read text, has a connection of its own (see Professions).
- Honeypots are reloaded from the database every 30 seconds, so changes apply without a restart.
- Bot permissions used: View Channel, Send Messages, Manage Channels (to create the channel), Ban
  Members. The bot's role must be above the people it bans.

**Not built yet:** the raid task (Raid-Helper integration, Botlog GA-14); channel cleanup is the Channel Clean Up plugin (see Plugins). Live updates between the worker
and the browser use polling until a shared bus (Redis or Postgres `LISTEN/NOTIFY`) exists.

### Fresh Discord data and live updates

- **Stored token:** at login the user's Discord access token is stored, AES-256-GCM encrypted with
  `SESSION_ENCRYPTION_KEY`, on their session (valid about 7 days, like the session). It is used to
  re-read their servers and roles later.
- **Renewed token:** Discord's refresh token is stored with it (`discord_refresh_token`, encrypted
  the same way). When the access token has less than a day left, the next sync renews it first
  (`AuthService.discordTokenOf`), for every session made from that login at once
  (`discord_grant_id`: the browser's and the MCP clients it connected), since Discord replaces the
  refresh token each time. A refusal from Discord (the user removed the app) leaves the session
  until its token ends; Discord being unreachable only matters once the token has expired (502,
  nobody logged out). Sessions from before this have no refresh token and end with their token.
- **Refresh:** opening "Create guild" (or the guild settings) first calls `POST /api/guilds/sync`,
  which re-reads the user's servers and roles, then reads `GET /api/guilds/eligible-servers` (a pure
  read). A user-triggered sync is skipped if the last one was under 30 seconds ago
  (`discordForceSyncMinIntervalMs`), so it can't be used to hammer Discord's rate limits. Any
  authenticated request also re-syncs servers, roles and `guild_access` if the last sync is older
  than a minute (`discordSyncMaxAgeMs` in `app.config.ts`); the backoffice asks again every minute while open, so role changes show up without a reload. A sync that fails because Discord is unreachable never wipes the roles already known: the old access is kept until the next attempt.
- **Usernames:** listing players never calls Discord. Names come from the bot's commands, from
  adding a character, from the user's own login, and from the Officers' "Refresh names" button
  (`POST /api/guilds/:id/players/refresh-names`, up to 100 lookups).
- **Bot requirement:** the bot must be in a server for its roles to be read. The backoffice shows
  the setup steps and the invite link (`GET /api/guilds/setup-info`, built from
  `DISCORD_APPLICATION_ID` and `botInvitePermissions`).
- **Server-side cache:** `src/cache` (`CacheService`) keeps slow or rate-limited Discord answers for
  a while: each server's channel list for 60 s (dropped when the bot creates a channel). It sits on a
  `CacheStore` (get / set with a TTL / delete, values as JSON): Redis when `REDIS_URL` is set (on
  Render, the Key Value instance's internal URL, shared by the API and the worker), else in memory
  (local runs). While Redis is unreachable the cache just misses; requests don't fail.
- **Old history** (post runs, plugin runs, honeypot events) older than 6 months is deleted by the
  worker once a day (`src/maintenance/retention.service.ts`).
- **Live updates:** `GET /api/events` is a Server-Sent Events stream. Character changes (from the
  bot or the backoffice) and server removals are published on an in-memory bus
  (`realtime.service.ts`) and forwarded to users with access to that guild; the backoffice reloads
  on each event. The bus is per-process, so running several API instances would need a shared one
  (Redis or Postgres `LISTEN/NOTIFY`).

### Character commands

Run inside a Discord server linked to a guild (a `DiscordServer` row). The first `/character-add`
registers you as a player of that guild. A character's realm and faction are its guild's. All replies are
ephemeral (only you see them).

| Command             | Options                                           | Purpose                          |
| ------------------- | ------------------------------------------------- | -------------------------------- |
| `/character-add`    | `name`, `class`, `role`, optional `level` (1-100) | Registers one of your characters |
| `/character-list`   | —                                                 | Lists your characters            |
| `/character-remove` | `name`                                            | Removes one of your characters   |

`/apply` also adds one, with the roles applied for ("Applying to the guild", above).

**Name format:** `Name` or `Name-Lastname`, a dash separating first and last name.

- Each part is 2-12 **letters of any alphabet** (accents and other combining marks are fine); no
  digits, spaces or punctuation. If a last name is given it must be valid too, so `Arthas-M` and
  `Arthas-` are rejected.
- Casing is normalized: first letter upper case, the rest lower case (`aRTHAS-menethil` →
  `Arthas Menethil`), and text is stored NFC-normalized.
- Last names belong to **game versions that say so**: a version's config has `requiresLastName: true`
  (Forever does, in `src/game/forever/config.ts`) and then every character needs one (2+ letters, like the
  first name); without it the version has no last names and the backoffice form does not show the field. This is enforced by the API
  for the bot and the backoffice, on create and on rename. The database itself only guarantees the
  minimum lengths (CHECK constraints on `characters.first_name`/`last_name`), since a CHECK can't
  read the guild's game version from another table.

**Ownership.** Every character is **claimed** by its player: whoever added it, or the member an
Officer added it for. A player can also have it **verified on Battle.net** (`characters.verified_at`):
from then on only they can change **what it is** (its name, class, race, level) or move it, not
Officers, who can still add it to their guild, take it off the roster, and set what the guild owns —
its roles there, main spec and attributes (`canEditCharacter` in `src/auth/access-rules.ts`,
`GUILD_OWN_FIELDS` in `src/characters/character-actions.service.ts`). The roster's edit form says so
and shows the player's fields as they are. The character's page shows which. **Verify with Battle.net** on that page (`src/battlenet`) logs the player in on
Battle.net (OAuth, `wow.profile`; the same Blizzard client as the armory, with
`BATTLENET_REDIRECT_URI` or `<site>/api/battlenet/callback` registered as its redirect URL) and
checks two things. **Is it theirs:** their account's characters
in the character's version and region (`/profile/user/wow` in its version's `armoryNamespace`,
all servers: Forever's list doesn't say which server each is on) include it, by Blizzard's
character id, else by full name. **Is it on its server:** the character itself in the armory (the
same lookup as "Load from armory") has the rule set of the server it is on here (`armoryRuleset`
in `allowedServers`, else its `ruleSet`: Forever's RP is the armory's "Roleplay", RP-PVP
"Roleplay PvP", PVP "PvP", PVE "Normal"). When both pass, the character is **verified**
(`verified_at` is set, `CharactersService.verify`) and **moves to that player** if someone else
had it, or no one (the previous player is removed when left with no characters). Not on the
account, on another server in the armory, or not in the armory yet: nothing changes. The page
(`/battlenet/:id`) shows the account's characters and the verdict.

Which characters are mains is up to each guild: an Officer gives them a guild attribute (e.g.
"Main") on the roster. An **Officer** can also move a character to another Discord
user (the Discord user field of the edit form, or `discordUserId` in `PATCH /api/characters/:id`): the
user must be in one of the guild's servers, and the previous player is removed once it has no characters
left. Members cannot move
characters, not even their own.

After changing `src/bot/commands.json`, run `npm run commands:register`. The class choices of
`/character-add` are a fixed list in `commands.json` (Discord needs them at registration); a test checks
that it matches the classes of the game versions in `src/game/*/config.ts`.

## Game versions

Each version of the game is a directory, `src/game/<version>/`, with a `config.ts` that default-exports
a config built with `defineGame` (`src/game/game-config.ts` has the interface). The versions are **found
by scanning those directories** at start-up (`src/game/games.ts`), so adding a version is adding a
directory; a directory without a config is ignored, and an invalid config stops the app with what is
wrong. The shape (volatile: expect it to grow):

- `gameVersion`: the name guilds store (`Forever`), unique.
- `requiresLastName` (optional): `true` when characters have a last name (`Name-Lastname`); left out, the
  version has none and the forms do not show the field.
- `armoryLink` (optional): an https link template for a character's armory page, with the placeholders
  `{name}`, `{lastName}`, `{region}` and `{server}` (filled from the character and the guild). Names go in
  as the armory writes them (`armoryNamePart`: lower case, accents kept and encoded, `Zoë` is `zo%C3%AB`),
  the same as "Load from armory" asks for them; region and server lower case with hyphens. Forever's is
  `https://worldofwarcraft.blizzard.com/forever/{region}/armory/character/{name}-{lastName}`, as the
  armory's own search links a character: no realm and no rule set (a name is the region's), no locale
  (Blizzard picks the viewer's). It feeds `roster[i].armoryLink`, Import from armory and the character
  page's **Armory** (the Roster's row menu links to the character page instead, `?stats=open`).
- `logsLink` (optional): an https link template for a character's Warcraft Logs page, with the
  placeholders `{region}`, `{ruleset}` (the realm as Warcraft Logs and the armory name the server's rule
  set: `RP` is `roleplay`, `RP-PVP` is `roleplay-pvp`), `{fullName}` (the first and last name in one
  segment, as a name part is written: `shivan%20darkwhisp`), and `{name}`/`{lastName}`/`{server}` as
  `armoryLink` takes them. Forever's is
  `https://forever.warcraftlogs.com/character/{region}/{ruleset}/{fullName}`: unlike the armory, the realm
  **is** in the address. It feeds the character page's **Logs**; left out, that button says the feature
  isn't there yet.
- `armoryNamespace` (optional): the Battle.net namespace of the version's characters, `{region}` for the
  guild's region (`profile-forever-{region}`). "Load from armory" asks it; left out, the version has none.
- `raids` (optional): the version's raids, one file each in `src/game/<version>/raids/`
  (`defineRaid`): a `name` ("Hyjal Summit"), optional `aliases` (`['Hyjal']`), optional
  `resistances` (the schools its bosses deal enough of to want resistance, most first: `fire`,
  `frost`, `shadow`, `nature`, `arcane`), and optional `bosses`, each with the `assignments` the
  raid setup's Autosort writes for it (base scripts by name with their options:
  `src/game/raid-scripts/README.md`). An event has no raid field: Autosort reads its free-text
  location (then its name) for a raid's name or alias, as whole words. It gives caster groups'
  paladins the resistance auras that raid wants (the backoffice's `src/signup/raids.ts` and
  `buffs.md`) and writes each boss's assignments (`POST …/events/:eventId/raid-assignments`).
  No two raids may share a name or alias, no raid may list a boss twice, and an unknown script
  or option stops the API starting. A boss can also be given the **fight's map with its tanks'
  names drawn on it** (the `map` script, Hyjal's Council of Thorns): the pictures live in
  `src/game/<version>/maps/`, the raid's config says where each name goes in the map's own
  pixels, and Autosort hangs the drawn copy under the boss's post in Discord. Those lines are
  Discord's alone — the picture says it, so the raid warning in game doesn't repeat it. The
  picture is drawn once and then left alone: a later run keeps it. **Redraw map** on the
  assignment draws it again from that assignment's own lines, so swapping who is on a line and
  pressing it is how the tanks on the picture are changed.
- `cures` (optional): which classes remove each kind of debuff (`curse`, `poison`, `disease`,
  `magic`), for the raids' `cures` scripts. Forever's are Classic's spells, not checked in game.
- `allowedServers`: the servers a guild can be on, **per region** (`EU`, `US`, the regions of
  `config/regions.ts`); a region that is missing is not available for that version. Each server is an
  object with a `ruleSet` (e.g. `'RP'`, `'PVP'`, `'Normal'`, `'Hardcore'`): the gameplay rules it
  enforces, not its name — several servers can share one, and features gate on the rule set instead of
  hard-coding server names (bios need `'RP'`, below).
- `classes`: every class, by name, each with its `specializations` (`{}` until defined; a specialization
  has `roles` and optional `raidBuffs`/`groupBuffs`) and an optional `color` (`#RRGGBB`).
- **Class icons** (optional) are files, not config: `src/game/<version>/class-icons/<Class>.png`, named
  after the class exactly (PNG, JPEG or GIF, at most 256 KB, square ~128×128). Event sign-ups show a
  class as its icon, or a dot in its `color` when it has no icon, instead of its name: in Discord as
  an emoji the bot uploads to its application once (`i_druid_<hash>` / `c_druid_ff7c0a`; a changed
  image or colour is uploaded as a new one, which needs `DISCORD_APPLICATION_ID`), and on the website
  from `GET /api/public/games/:version/classes/:class/icon`. Start-up stops if a file there isn't an
  image, is too big, or isn't named after a class. `npm run build` copies the folder into `dist/`
  (`scripts/copy-game-assets.js`).
- **Raid marker icons** (optional), the same way: `src/game/<version>/raid-markers/<Marker>.png` for
  `Skull`, `Cross`, `Square`, `Moon`, `Triangle`, `Diamond`, `Circle` and `Star`. Assignment targets
  show them (an emoji `m_skull_<hash>` in Discord, and on the website from
  `GET /api/public/games/:version/markers/:marker/icon`); a marker without one is written as text,
  `[Circle]`.
- **Role icons** (optional), likewise: `src/game/<version>/role-icons/` with `Tank`, `Healer`,
  `Melee`, `Ranged` and `Leader` (`.png`): the sign-up post's role columns and leader line, and the
  raid setup (emoji `r_tank_<hash>`; website: `GET /api/public/games/:version/roles/:role/icon`).
  One without an image keeps its emoji (🛡️ 💚 ⚔️ 🏹 👑).
- `factions`: by name (`Alliance`, `Horde`), each with its `races`, and each race with the `classes` it
  can be. **A race can only list classes that are keys of `classes`**: `defineGame` makes that a compile
  error, and the loader checks it again for the config it finds.

What uses it: the guild's game version (the API refuses an unknown version, a faction the version does
not have, a region it is not in, or a server it does not list for that region), the character class (a
class the guild's version does not have is refused, from the bot and the backoffice), the last-name
rule, and the backoffice: `GET /api/guilds/setup-info` includes `games` (every config as JSON), and the
guild forms (version, region, **server** from `allowedServers`, faction) and the character form render
from it: **race → class → roles**, each locked until the one before it is chosen, and each narrowed by it
(the roles of a class are those of its specializations; changing the race or class keeps what still
fits and clears the rest). The API also refuses roles a class cannot play in that version, from the bot and
the backoffice (a class whose specializations are not defined yet allows every role). The race itself is
also checked against the guild's faction and the chosen class, the same way, and stored on the character
(`characters.race`): it is **required**, both from the backoffice and the `/character-add` Discord command,
and a CHECK on the table refuses an empty one. (An old guard in the service still treats a blank race as
"unknown, don't check it", the same lenient fallback class and roles use for a game version it knows
nothing of — harmless since nothing can write one any more, but it means editing a character from before
this was required still offers every class, unlocked, instead of forcing a race on it retroactively.)

## Load from armory

The character form has a **Load from armory** button for anyone adding or editing a character: type
the character's name (and last name), press it, and race, class and level are filled in from Blizzard's
armory. Everything stays editable, and if the lookup fails (not found, Blizzard down, not set up) the
form shows why and the character is added by hand as before.

- **Where from:** the armory of the guild's game version, in the guild's region. The version's config
  says which (`armoryNamespace`: Forever's is `profile-forever-{region}`, so an EU guild asks
  `profile-forever-eu`). A version without one has no button.
- **How:** `GET /api/guilds/:guildId/armory/character?name=&lastName=` (anyone in the guild) asks
  `https://<region>.api.blizzard.com/profile/wow/character/<name>-<lastname>?namespace=…` (Forever has no
  realms: a character is its region and full name) with a token the server gets for itself (OAuth
  **client credentials**), so no player logs in and nothing is stored. The token is kept in memory until
  a minute before it expires, and renewed once if Blizzard refuses it. Requests time out after 8 seconds.
  Only public data is read: name, class, race, level, faction, rule set, and (EXPERIMENTAL) talents.
- **Set up:** create a client at [develop.battle.net/access/clients](https://develop.battle.net/access/clients)
  and set `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET` (on Render too). Without both the button is
  hidden (`setup-info` has `armoryTest: null`).
- **What the form does with the answer:** it picks the race if it is one of the guild's faction, then the
  class if that race can be it (the class stays empty otherwise), and the level; anything that does not fit
  is listed ("Orc is not a race of this guild's faction"). The name is left as typed. Blizzard's data can
  lag behind the game (a brand-new character can 404 for a while).
- **Kept in step in the background:** the worker looks every character up in its version's armory
  (`src/armory/armory-sync.service.ts`): every 10 minutes, the 50 checked longest ago (never, or over 6
  hours ago; `characters.armory_checked_at`), one request each. When the armory says otherwise it updates
  **race, class and level**, each only if it fits the game config (the race in the character's faction,
  a class that race can be); a class change keeps the roles the new class can play (its first role if
  none). A character of the other faction is taken for someone else with the same name and left alone, as
  is one the armory doesn't have (checked again 6 hours later). When Blizzard is down the pass stops and
  the next carries on. Open rosters reload; roster posts follow within a minute, as on any roster change.
- **Verify with Battle.net** (below) reads the same armory, on the character's own server (its
  rule set, `armoryRuleset`).

## Gear snapshots

What a character wears and which spec it is in are kept as dated snapshots
(`src/armory/armory-snapshot.service.ts`, `character_gear_snapshots`), so the gear and its derived
stats can be read **server-side** rather than computed live on every view of a character's page.
That is what a feature like "rank the tanks by defense" reads; before this there was nothing to read.

- **Who writes them:** the background sync, for every character it finds (above), and a view of a
  character's page, so the newest snapshot is never further behind than the page is.
- **What one holds:** Blizzard's `equipment` and `statistics` answers as they came, the inferred
  specs (`spec-roles.ts`), and `defense`, `health` and `armor` lifted into their own columns so a
  query can sort and filter on them without opening the JSON. The answers are kept raw so that
  `parseEquipment` and `statGroups` stay a view over them: those still change, and a change then
  reads old snapshots correctly instead of leaving them written in whatever the code said that day.
  Item icons aren't in there (a request each, cached a month, resolved when the page is read).
- **When a row is written:** only when the gear or the talents changed — the equipped items (slot,
  item, enchantment) and the talent trees are hashed (`gearHash`), deliberately not the whole
  answer, which would write a row every time Blizzard reworded a tooltip. An unchanged pass moves
  `last_seen_at` on the newest row instead, so a character that wears the same set for a month is
  one row, dated from when the gear was first seen.
- **How many are kept:** the newest 30 per character, except the newest of each spec, which always
  stays: those are the tabs on its page, and a spec played rarely would otherwise lose its only
  snapshot and disappear.
- **Reading them:** `latest(characterId)` for the newest, whatever spec; `latestPerSpec(characterId)`
  for the newest of each spec, newest first. The character page's gear is the second: **one tab per
  spec** the character has been seen in, the first what it wears now, the others the gear it was last
  seen in in that spec (a Paladin that tanked last month and heals now has both).

## Import from armory

Officers have **Import from armory** on the Roster (`/roster/armory`): the guild's members in its
version's armory, next to the roster, so the ones missing from it can be added and mapped to the Discord
user who plays each, without typing them in one by one.

- **How:** `GET /api/guilds/:guildId/armory/guild?name=` (Officers only) asks
  `https://<region>.api.blizzard.com/data/wow/guild/<guild>/roster?namespace=…` (Forever's guilds, like its
  characters, have no realm; `<guild>` is the name in lower case with hyphens, `relic-hunters`). `name` is
  the guild's name in the game when it isn't the one it has here (the page has a box for it). The roster
  gives each member's name, last name, level, rank (0 is the Guild Master; the armory has no rank names)
  and class and race as ids, named from the version's game data (`static-forever-eu`'s playable class and
  race indexes, kept in memory for 6 hours). Same client credentials as Load from armory.
- **Matched to the roster:** each member comes with the character we have by that name (whatever the
  case) on the guild's server, if any: on this roster, or known (another guild's) and not on it. Members
  are sorted by rank, then name.
- **Adding:** the page does it with the endpoints the character form uses, so the same rules apply. For a
  member we don't have, an Officer picks the Discord user (a guess is filled in when exactly one member of
  the guild's servers has the character's name, last name or full name as their Discord name); the page
  looks the character up (`armory/character`, for its specs) and adds it (`POST characters` with `discordUserId`):
  race, class and level from the armory, roles from its talents (the class's first spec without any). When
  that lookup fails (the armory's character pages lag behind its guild roster, or never have some), the
  character is added anyway from the guild roster's race, class and level, with its class's first role,
  and the note after adding says to check it. A known character is added as it is, for its own player
  (`POST characters/:id/migrate`). One at a time or all those with a player at once, each row saying what
  went wrong, if anything.

## Unclaimed characters

A character can be on a roster with **no player** (`characters.player_id` null): an Officer knows it is
in the guild (the armory says so) but not which Discord user plays it.

- **Added** by Officers only: `POST /api/guilds/:guildId/characters` with `unclaimed: true` (no
  `discordUserId`), Import from armory's **Add unclaimed**, or the MCP's `add_character`.
- **Shown** on the roster (`GET /api/guilds/:guildId/players/unclaimed`, any guild member) as
  "Unclaimed" with rank **Social**, since it has no Discord roles. It is never in sign-ups, assignments,
  reminders or roster posts: they all go by Discord user, so it is left out without a flag.
- **Claimed** by any member of the guild: **Claim** on the roster
  (`POST /api/guilds/:guildId/characters/:id/claim`, or the MCP's `claim_character`) makes it theirs, in
  every guild it is in. Only while it is unclaimed; Officers can move it to someone else if it was wrong.
  Adding a character whose name an unclaimed one has on the server (names are unique per server) claims
  that one instead, with the fields filled in, for whoever it is added for.
- **Assigned or unclaimed again** by Officers: the edit form's Discord user (or Import from armory's
  **Assign**) gives it a player; `PATCH` with `discordUserId: null` (or the MCP's `update_character`)
  makes a character unclaimed. Members can't edit an unclaimed character until they claim it.
- **Removed** from a roster: when it is then on no roster at all, an unclaimed character is deleted, so
  its name isn't taken by something no one can see.

## Characters, players and guilds (guild-agnostic characters)

A character belongs to a **player** (a Discord account) and a **server** (`gameVersion`/`region`/`realm`),
never to a guild directly. Which guilds a character is in is a separate table,
`character_guild_memberships` — usually one row, but a character can be in several guilds' rosters at
once, or none. This matters because, in the game, a character's _name_, _class_, _race_ and even
_faction_ can all change while it stays the same character (a rename, a race change, a faction change),
and because the same character might raid with more than one guild.

- **`Player`** is one row per Discord account, globally — not one per guild any more. Its
  `discord_user_id` is unique across the whole table. `CharactersService` upserts it by that id alone
  (`upsertPlayer`); nothing about a guild is on this row.
- **`Character`** carries its own `game_version`/`region`/`realm` (copied from the guild it was first
  created in, fixed from then on — moving a character to another realm is not supported), its `player_id`,
  and its own **`faction`** — stored explicitly, **not derived from race**. A race can't reliably say the
  faction: a race of both factions (like WoW's Pandaren) would have the same race string in both
  `factions.Alliance.races` and `factions.Horde.races` in the config. (Forever's Skyborne are two races,
  High Order Skyborne for the Alliance and Windshaper Skyborne for the Horde.) `faction` is set from the guild's when a character is created, and changes only on a
  deliberate edit (a "faction change": `CharacterUpdate.faction`). Its name is unique **per server**
  (`characters_unique_per_server`: version, region, server, name and last name), whoever plays it, as in
  the game; in Forever a server is a rule set. **Renaming** to a name another character has there
  says this one is that one (one added with a misspelt name, then corrected): the two merge
  (`CharactersService.mergeInto`). Everything that points at the renamed one moves to the other —
  its places on rosters (with the roles it had there, and its main spec when the other plays it and
  has none), attributes,
  Officer notes (added to the other's), sign-ups, and the professions and attunements the other has
  no record of — and its name is rewritten where people wrote it, as a rename would. The other keeps
  its own fields, player and bio (taking the renamed one's player or bio only when it has none), and
  the rest of the edit is not applied; then the renamed one is deleted. The other must be the user's
  own or no one's, unless an Officer renames, and of the same faction. The backoffice's form saves
  its attributes before the rename, so they come along. **Adding** a name already taken there
  is that same character, so it joins the guild's roster instead (`CharactersService.joinExisting`):
  one taken off this roster and added again, or one from another guild on the same server. It joins as
  it is (its fields and its player stay; the form's class, race and roles are not applied), except that
  an unclaimed one is claimed for whoever it is added for (see Unclaimed characters). Another player's
  character joins only when an Officer adds it; a member adding someone else's name is refused
  (`duplicate`), and so is the other faction's character (`wrong-faction`) or one already on the
  roster (`already-member`). The backoffice, the MCP's `add_character` and `/character-add` all go
  through it (`/character-add` as the member themselves).
- **`CharacterGuildMembership`** (`character_id`, `guild_id`) is the roster entry. **Removing a character
  from a guild's roster deletes this row, not the character** — `CharactersService.removeFromGuild`. The
  character (and its bio, and its other memberships, if any) are untouched. It also carries
  **`main_spec`**: the spec the character mainly plays **in that guild** (see below).
- **Migrating** a character into another guild — `POST /api/guilds/:guildId/characters/:id/migrate` —
  just adds one of these rows; it never copies the character. Officers can migrate for any member, like
  adding a character; everyone else only for themselves. It is refused when the character's server doesn't
  match the guild's (`wrong-server`) or its stored faction doesn't match the guild's (`wrong-faction`).
  `GET /api/guilds/:guildId/characters/migratable?discordUserId=` lists the candidates — that Discord
  account's characters already on this guild's server and faction, not in it yet — which the backoffice's
  "add character" form offers (as a dropdown) instead of creating a duplicate of the same character.
- Editing a character's own fields (`CharactersService.update`) takes no guild at all any more: `class`,
  `race`, `roles` and `faction` are checked against each other and the game version
  (`raceInFaction`/`classesOfRace`, same functions creation uses) — against the character's **own** stored
  faction, not any one guild's, since it may be in several (or none). Changing `race` alone must still fit
  the current faction; changing `faction` alone must find the current race on the other side too (Human,
  Alliance-only, can't without also changing race, and neither can High Order Skyborne: on the Horde
  it's Windshaper Skyborne). The permission check for _who_ may edit a
  character is done by the controller from the guild in the URL
  (`PATCH /api/guilds/:guildId/characters/:id`), separately.

Two migrations moved existing data over: `20261003090000_character_guild_agnostic` merges what used to
be one `Player` row per (guild, Discord user) into one global row per Discord user (the oldest wins), and
turns every existing character → player → guild chain into a `character_guild_memberships` row;
`20261004090000_character_faction` then backfills the new `faction` column from one of each character's
guild memberships (falling back to Alliance, an arbitrary tie-break, for the rare one left with none).

## Roles and main spec (per guild)

Both sit on the membership rather than the character, because the same character can be this guild's
tank and another's healer: `character_guild_memberships.roles` (a `Role[]`, empty by default) and
`character_guild_memberships.main_spec` (one `Role` — `TANK`, `HEALER`, `MELEE_DPS`, `RANGED_DPS` —
or null when no one has set it).

**Empty membership roles mean "the character's own"** (`characters.roles`). That is what every
membership starts as, so nothing had to be backfilled when the column arrived
(`20261218120000_membership_roles`) and a guild that has never said anything reads exactly as before.
Readers resolve the two with `rolesInGuild(character.roles, membership.roles)`
(`src/characters/role-labels.ts`); `playableMainSpec` is then given the roles that came out of it, so a
main spec is only ever read while the roles the character plays **in that guild** cover it.

`characters.roles` stays **what the character itself plays**: on no roster at all (a character on the
server a guild hasn't listed, which Discord sign-ups may still pick), on its own page
(`character-bio.service.ts`), and as the fallback above. The armory sync writes it directly, narrowing
it when a class change drops a role (`armoryPatch`), which is why readers check rather than trust what
is stored. It is also why a guild that has set roles of its own can keep one its new class cannot play —
the sync cannot reach a membership's own roles, the same caveat `playableMainSpec` carries for a main
spec.

- **Set them** in a character's edit form (**Roles in \<guild\>** and **Main spec in \<guild\>**), or set
  the main spec on the roster by clicking a role (the one ringed is its main spec; clicking it clears
  it). Both send `roles`/`mainSpec` on `PATCH /api/guilds/:guildId/characters/:id` (`null` clears the
  main spec). Its own player or an Officer may, **even when the character is verified on Battle.net**:
  `roles` and `mainSpec` are the only fields of that endpoint the guild owns rather than the player
  (`GUILD_OWN_FIELDS` in `character-actions.service.ts`), so an edit that asks for nothing else goes
  through where one that also touches the name, class, race, level or player is refused.
- **An edit writes `roles` twice over:** to this guild's membership
  (`CharactersService.setGuildRoles`), which its roster and posts read from then on, and to
  `characters.roles` (`CharactersService.update`), which is what a guild that has never said anything
  plays it as and what the character plays outside any guild. So two guilds play the same character
  differently by each saying so, and the character's own roles stay truthful (and class-valid — the
  same `rolesNotFor` check as before) instead of freezing at creation.
- **`CharactersService.setMainSpec`** refuses one that is **not among the roles it plays in this
  guild** ("mainSpec must be one of its roles in this guild"), checked against the roles that same
  request leaves it with, so widening the roles and naming a new main spec in one save works.
- **A main spec never outlives the roles:** changing a guild's own roles clears that guild's
  `main_spec` when they no longer cover it (`setGuildRoles`), and changing `characters.roles` clears it
  on every membership that **follows** them (`roles` empty) — those with roles of their own keep both
  (`CharactersService.update`). A guild is left with no main spec rather than one it can't play.
- **A character that plays a single role mains it**, said or not: `playableMainSpec`, which every
  reader goes through, answers that role. Nothing is stored for it, so it follows the roles by itself.
- **A merge carries them over** (`mergeInto`, see below): a roster place the other character hasn't got
  arrives with the roles and main spec this one had there; where it is already on that roster it keeps
  its own roles, and only a main spec it lacks is filled in.
- **Reading them:** the roster (`GET /api/guilds/:id/players`, and the MCP's `find_characters`, which
  filters by `role` and `mainSpec`) gives both per character for the guild asked for; post tags have
  them as `roles` and `mainSpec`, written for people ("Melee DPS") or `null` (see `{{roster …}}`
  above); the raid setup offers a sign-up's `characterRoles` for the guild whose event it is
  (`characterRolesInGuild`, `signup-events.service.ts`), and `setRole` refuses one outside them; and
  Discord's sign-up menu offers each character's main spec first, signing up a lone character as it
  (see "Events and sign-ups"). `/character-list` in Discord lists the roles of the server's guild.

## Guild attributes

Labels a guild gives some of its characters ("Switcher", "Recruit", "Bank alt"…), each with one of
12 colours (`ATTRIBUTE_COLORS` in `src/characters/guild-attributes.service.ts`; names are unique in
the guild, colours can repeat). Tables `guild_attributes` and `character_attributes`. Officers
manage them on the roster: **Attributes** (top of the roster) adds, renames, recolours and deletes
them, and the tag button on a character's row ticks which it has. Everyone in the guild sees them
under the characters' names. Roster post tags read them as `roster[i].attributes` (see above). Like
officer notes, they belong to the guild and the character, so they are kept if the character
leaves the roster and comes back.

Two switches on each label, both in the **Attributes** panel:

- **Hidden** (`hidden`): the roster leaves its characters out until the label is picked in its
  filter — what a guild does with "PuG", so its roster reads as the guild and not the pickup raids.
- **Given to every character added from Discord** (`given_on_join`): a character someone adds with
  **Add a character** on a sign-up post gets it, without an Officer touching the roster
  (`GuildAttributesService.giveOnJoin`, called by `SignupJoinService`). A guild that marks "PuG"
  this way has every newcomer labelled, and, with Hidden on the same label, out of its roster.

## Roster Simulator

A raid setup with nobody signing up, for Officers to try compositions with: every character on the
roster that passes the simulation's filters sits on the bench, and you put them in groups — or let
Autosort do it — to see what the ideal composition looks like. Nothing it does reaches Discord.
`src/roster-simulations`, table `roster_simulations`, Officers only.

Each simulation keeps only three things: its **name**, how many people it is **for** (5, 10, 20 or
40, which decides how many groups of 5 it has, exactly as an event's raid size does), and its
**filters** — a minimum level, the guild flags one of which a character needs, and the flags it
must have none of. Those are an event's sign-up criteria in every respect
(`src/signup/signup-criteria.ts`, the same `EventCriteriaFields` in the backoffice), read against
the roster instead of against who signs up, so "not PuG" or "Main, level 60 or higher" mean here
what they mean on an event. A flag the guild has since deleted is ignored, as it is for an event.

- **The bench is read fresh** every time the page loads (`RosterSimulationsService.find`), so a
  simulation follows the roster: a character that joins, changes flags or stops passing the filters
  is in or out the next time it is opened. Nothing is copied or frozen.
- **The arrangement** (`placements`: `{ "<characterId>": { group, slot } }`) is scratch data nothing
  else points at. A character that has left the roster, or no longer passes the filters, is dropped
  as it is read, so changing the roster never has to rewrite a simulation. It is saved 700ms after
  the last move, so a burst of moves is one write.
- **Each character counts as the spec it mains in this guild** (`playableMainSpec` over
  `rolesInGuild` — see "Roles and main spec (per guild)"), or as its only role when it plays one.
- **Autosort is the raid setup's own** — `pickRaid` and `arrangeGroups` in the backoffice, which
  take plain candidates and know nothing about events — so a simulation composes exactly as a raid
  night does: the same seats per size, the same flex tanks and healers, the same group numbering
  (melee and tanks, then ranged, then healers). A simulation has no sign-ups, so everyone counts as
  available and nobody outranks anybody (an event puts Officers first).
- **Unclaimed characters are on the bench too**: a simulation's places are keyed by character, not
  by Discord account, so it has nothing against a character no one has claimed — and, unlike an
  event (`signup_entries` holds one row per Discord user), it can hold two characters of the same
  player at once, which is the point of asking "could their druid tank instead?".

A guild can keep `MAX_SIMULATIONS` (20) of them.

## Officer notes about characters

Officers can keep a private note about any character on their guild's roster: markdown and up to
8 images (`character_officer_notes`, `character_officer_note_images`). The roster shows a note
button on each row for Officers (gold when the character has a note), which opens
`/roster/notes/:characterId`. Only the guild's Officers can read or write it — every route
(`/api/guilds/:guildId/characters/:characterId/note…`, `/api/guilds/:guildId/character-notes…`)
checks the Officer role — so the player never sees it, not even about their own character. A note
belongs to a guild and a character, not to the roster entry: it is kept if the character leaves
the roster and comes back, and goes when the guild or the character is deleted.

**The log**, under the note, lists what people changed about the character in this guild, latest
first, with who did it: added to or removed from the roster, its name, class and player, its roles
and main spec, its tags, the Officer note (that it changed, not what it said), and its applications.
Officers only, like the note (`GET /api/guilds/:guildId/characters/:characterId/log`, the 200 latest;
table `character_log_entries`). `CharacterLogService.track` (`src/characters/character-log.service.ts`)
wraps a change and records the difference it made, so a new way to change a character needs only
that. What Guild Assistant refreshes by itself (level, class and race from the armory) isn't logged.

## A character's own page, and its bio

Every character has one page, **guild-agnostic**: `/<version>/<region>/<server>/characters/<name>`
in the backoffice, the same address no matter which guild(s) it is in, or none — clicking a
character's name anywhere in a guild's roster goes there. **Anyone with its link can open it,
logged in or not** (the backoffice's `App.tsx` routes it outside the login): only writing a bio,
dropping a profession and Verify with Battle.net need a login. It shows the character's class,
race, level and roles, a link to its armory page (logs: a placeholder), its **gear** from the
armory (below), and — on a server whose **rule set is `'RP'`** only
(`allowedServers.<region>.<server>.ruleSet`, above) — its bio: free text and a few images, written
by its own player. `CharacterBioService` and
`CharacterBioController` (`src/characters/character-bio.*`) hold all of this; it does not go through
`CharactersService`, because the page is reached by server + name instead of by a guild, and the
bio's permission model is different from the rest of the character.

- **`GET /api/game/:gameVersion/:region/:realm/characters/:namePath`** (anyone, logged in or not —
  `OptionalAuthGuard` only tells its player apart; no guild membership check at all) returns the
  whole page: class/race/level/roles plus the bio as this viewer
  may see it, `armoryLink`, its page in Blizzard's armory (`armoryLinkFor` with its own version,
  region, server and name; null when the version has no armory, or `armoryPending`), and `logsLink`, its
  page on Warcraft Logs (`logsLinkFor` with the same, the realm included; null when the version has no
  logs site). The URL segments are case-insensitive (`resolveServer`, `src/game/games.ts`, matches
  them to the exact stored casing); `namePath` is `Name-Lastname` for a version with last names,
  `Name` otherwise, split on the first dash, matched case-insensitively among **all** characters of
  that server — not scoped to any one guild, since the page isn't either. Character names are unique
  per server, so it is that one.
- **Who plays it, by who is looking.** `claimed` says whether anyone does. `player` (their Discord
  id and name, linked to their Discord profile) is only for the player themselves and for a viewer
  in one of the guilds the player's characters are in (a `guild_access` row: they share a Discord
  server); null for anyone else. `otherCharacters` (the player's other characters, on any server)
  is only for someone logged in, empty for a logged-out viewer. Left out of the answer, not just
  hidden on the page.
- **Your characters:** `GET /api/game/:gameVersion/:region/:realm/characters` lists the
  logged-in player's on one server (`/<version>/<region>/<server>/characters`).
  `GET /api/characters/mine` lists all of them, on every server, by server (`/characters`, **Characters** in the
  user menu). Each comes with its guilds (linked), its bio (RP servers) and whether it is
  verified on Battle.net (`verified`). The pages offer **Verify with Battle.net** for one that isn't.
- **Visible globally, not at the guild level.** Whether the viewer can see the bio depends only on
  `bioVisible` (and whether they are the owner) — never on which guild, if any, they share with the
  character. `bioSupported` in the response is `false` when the server's rule set isn't `'RP'`: the
  whole bio section (text, images, `bioVisible`) doesn't apply then, rather than being merely hidden.
- **Only the character's own player writes it** — the Discord account that matches
  `characters.player.discord_user_id` — never an Officer, unlike everything else about a character.
  `PATCH /api/characters/:id/bio` (`{ bio?, bioVisible? }`) checks that and nothing else; a bio over
  `MAX_BIO_LENGTH` (20,000) characters is refused — generous on purpose, a few thousand words of
  backstory, not an open-ended text dump.
- **Written and stored as markdown**, the same renderer as the welcome post (`MarkdownView`, GitHub
  flavour — headings, bold, lists, links, images, tables; never raw HTML, so a bio can't inject
  anything into what other members see). The backoffice renders it full width with its images as a
  strip at the top, closer to a little personal page than a settings field; the editor has a
  GitHub-style Write/Preview tab switch and a drag-and-drop image dropzone.
- **Visible to the owner always; to everyone else only once `bioVisible` is set.** `bioVisible` defaults
  to `false`, so a bio is private until its player opts in. Images follow the same rule (hidden entirely,
  not just the text, when the bio isn't visible and the viewer isn't the owner).
- **Up to `MAX_BIO_IMAGES` (4) images:** `POST /api/characters/:id/bio/images` (multipart, field `image`,
  PNG/JPEG/GIF/WebP, same `MAX_IMAGE_BYTES` limit as post images), `DELETE .../images/:imageId`, both
  owner-only like the text; `GET /api/characters/bio/images/:imageId` serves the bytes to anyone
  (the id is only ever handed out through the page fetch above, which already applies the
  visibility rule — not rechecked on every byte fetch, the same trade-off as a Discord CDN link).
  Saving the editor sends the player back to the character's own (view) page.
- `characters.bio` (default `''`) and `characters.bio_visible` (default `false`) are plain columns on the
  character; `character_images` is a separate table (mirrors `post_images`), one row per image.
- **Gear:** `GET /api/characters/:characterId/equipment` (anyone) asks the character's version's
  armory for what it is wearing (`<character>/equipment` in its `armoryNamespace`,
  `ArmoryEquipmentService`): each item's name, quality, slot, permanent enchantment and tooltip,
  line by line as the armory writes it (`parseEquipment`, `src/armory/armory-equipment.ts`), its
  icon (`/data/wow/media/item/<id>` in the version's `static-…` namespace) and its Wowhead page
  (`wowheadPath`). `status` is `not-found` when the armory doesn't know the character, `no-armory`
  when its version has none (or the armory isn't set up). The answer is cached 10 minutes per
  character and each icon a month (`CacheService`), so a page opened often asks Blizzard once in a
  while. The page shows the armory's slots with the character between them (left column, the
  character, right column, weapons), on its Bio tab under the bio, or first on a server without bios.
- **Pictures**, in the same answer (`media`, each null when the armory doesn't give it):
  `<character>/character-media`, in the original (SD) models only, not the updated (HD) ones: the
  84×84 portrait (`avatar-sd`), beside the name in the page's header, and the 1600×1200 whole body
  (`main-sd-raw`), cut around the body between the gear's columns (every race stands on the same
  line in it). The backoffice asks the answer once for both (`useCharacterEquipment`).
- **Stats**, in the same answer (`stats`, null when the armory gave the gear but not them):
  `<character>/statistics`, grouped and written like the game's own character sheet
  (`statGroups`, `src/armory/armory-statistics.ts`: Forever's groups from its client's
  `PAPERDOLL_STATCATEGORIES`, Block only with a shield), without its Weapons group: General (health,
  and mana only, never rage or energy), Attributes, Enhancements (all of them, 0 included: attack
  power, Melee Hit and Spell Hit apart (ranged hit in Melee Hit's tooltip only when it differs),
  crit, haste, expertise as a percentage, armor penetration, spell power, healing, spell
  penetration), Defense, **Avoidance** against a boss three levels up with the client's own maths
  (`GetEnemyChanceToMiss`, `GetEnemyCritChance`: chance to be missed, dodge + parry + miss, with
  block, chance to be crit and how much defense is missing) and **Resistances**. Each stat has its
  tooltip lines (base and gear bonus, a hit's rating, each part of a best-of). Units, watched against guildmates'
  gear: hit, crit, haste and expertise come as percentages ("+10 Expertise" answers 1), spell power,
  healing and spell penetration as points. The page shows them folded under **Stats**; each group
  folds too. Retail-only stats in Blizzard's answer (mastery, versatility, its Avoidance rating) are
  left out.
- **Recipe tooltips:** `GET /api/characters/:characterId/recipes/:kind/:id` (anyone; `kind` `spell`,
  or `item` when the addon only gave the item made) is what the page shows on hovering (or tapping)
  one of its recipes, and `GET /api/guilds/:guildId/recipes/:kind/:id` (logged in) the same on the
  guild's Professions page, in the guild's game version (`RecipeTooltipService`): Wowhead's tooltip for the recipe's spell gives its
  tools, reagents with their counts, description and the item it makes with how many
  (`parseWowheadRecipe`, `src/armory/recipe-tooltip.ts`; Blizzard's recipes aren't keyed by spell),
  and the version's game data gives that item's tooltip in the gear's format
  (`/data/wow/item/<id>`'s `preview_item`, `tooltipLines`). Cached a week per recipe and version.

"Visible globally" means **public**: the page (and its professions, attunements and gear) needs
neither a backoffice account nor membership of any guild. It is `noindex`, though: shared by link,
not listed in search engines.

## Event sign-ups (`src/signup/`)

Like Raid-Helper, built in: events people sign up to from Discord or the backoffice, a raid setup
(groups) and assignments. Self-contained on purpose — its own folder here
(`src/signup/`) and in the backoffice (`assistant-backoffice/src/signup/`), its own tables
(`signup_*`, in `prisma/signup.prisma`) — so it can be taken out on its own (see below).

**Who can do what** (`signup-rules.ts`):

- **Anyone** who can see the event's post (or is in the guild, on the website) signs themselves up
  while it is open.
- **Officers** and holders of the guild's optional **EventCreator** role create events (Officers
  always count as EventCreators). Only Officers can post in a channel other than the guild's
  **event channel**. Both are set on the website's Events page (Guild-Assistants and Officers).
- The event's **owner** and **Officers** edit, lock, unlock and delete it, and add, change or remove
  anyone's sign-up — even after it has closed.
- They also organise it: raid setup, assignments, reminders, and reading the notes left with
  Late/Tentative. So an EventCreator runs their own events; Officers run everyone's.

**Creating** — `/create-event name [time] [date] [description] [timezone] [channel]` (no time: the next full or half hour, 15:15 → 15:30; no date: today, in the event's timezone), or the website's
form (date picker, timezone list). `date` is `YYYY-MM-DD` and `time` `HH:mm` (`8pm` works too), in
**server time** (`ST`: the region's zone, e.g. Europe/Paris for EU) unless `timezone` says
otherwise (`UTC`, `+02:00`, `Europe/Lisbon`). Discord shows everyone the time in their own zone.
Run `npm run commands:register` once so Discord knows the command.

**The sign-up post** lists everyone signed up under 🛡️ Tank, 💚 Healer, 🏹 Ranged and ⚔️ Melee,
then ⏰ Late, ❔ Tentative and ❌ Absent. Its buttons:

- **Sign up** → a private menu of your characters on the guild's server and faction (the bot knows
  you from the click; mains first), each character's **main spec** before its other roles → done.
  With **one character that has a main spec** there is nothing to decide, so the button signs you
  up as it at once: with the menu beside the confirmation when it plays more roles, and without
  any menu when it plays only that one. Someone changing an answer they already gave always picks.
  Picking a character that isn't on the guild's roster yet adds it there.
- **Add a character** (the same private answer, where the guild's game version has an armory):
  a form asks for the character's name — both parts where the version has last names — and the
  **armory fills the rest in** (race, class, level, and the roles of its talents, or every role its
  class can play when the talents say nothing). It goes on the guild's roster as the person who
  pressed the button, whose Discord name becomes their player, with every label the guild gives on
  join ("PuG", see Guild attributes). Then, where its class can play more than one role, **which
  roles do you play?** — a menu of its class's roles with the talents' answer ticked, saved as this
  guild's (`setRoles`, the same two writes a guild's edit makes on the website: the membership and
  the character itself). Then the usual sign-up menu, which with one role left to play signs them
  up at once. So their first character, the roles they play and their first sign-up are three
  picks in Discord, and **the website is never offered where the armory can be asked**: someone
  who has no character sees that one button and nothing else. `SignupJoinService` does it, through
  the same `CharactersService.addToGuild` the website uses, so a name that is someone else's
  character, of the other faction, or on another server of the armory is refused with the same
  words. **Edit characters** links to the roster for people who have characters already; a version
  with no armory to ask has **Add on the website** in place of the button.
- **Late** / **Tentative** → a form for an optional note to the organisers (after the same
  character steps if you hadn't signed up yet). Notes show only to organisers, on the website.
- **Absent** → no character needed.

**Two kinds of event** (`/create-event type:` or the website's form; fixed once created), set
up in `src/signup/event-kinds.ts`, which is the config for both:

- **Characters** (the default): sign up with a character and role; the setup is groups (8 of 5,
  `groupCount`/`groupSize`) and there are assignments. Everything above.
- **Members**: sign up as yourself (shown by server nickname): **Sign up** needs no menu, Late and
  Tentative go straight to the note. The post lists everyone in one "✅ Signed up" list. The setup
  is a single unlimited **Invited** list, everyone else on the bench, posted (optionally pinging
  the invited) like the raid setup. No assignments.

**Lead and loot** (Characters events only; Members events have none, `hasRaidRoles` in
`event-kinds.ts`). The setup post lists them under the groups, one line each with its label in
bold: the leader's crown and "Raid leader" (the event's creator unless changed), the bag and
"Master Looter", and a silver crown and "Assists" (not after names, where a narrow column wrapped
the icon onto a line of its own). The groups are two to a row (an empty full-width field ends each
row, so each group gets half the width and a long name stays on one line). The website's Raid setup tab shows them by names. Officers get assist
when they sign up; on the Raid setup tab organisers change the leader (to someone signed up;
whoever leads already stays without a sign-up, and the setup post then names no leader), the master
looter (optional) and who has assist, saved with the setup (`signup_events.leader_discord_user_id`,
`master_looter_discord_user_id`, `signup_entries.assist`). A name's menu in the setup also has
**Character page**, which opens its character's page here with its stats open (from the sign-up's
`characterPath`), and **Check armory**, which opens its character's armory page (each sign-up's
`armoryLink`, from `characterArmoryLink` in `src/game/games.ts`); both in a new tab, so the setup
stays as it is, and both on any event kind. On a Characters event
the menu also switches the sign-up's role to another its character plays (`characterRoles`; any
when the character's roles aren't known, as signing up allows), through
`PUT /events/:eventId/entries/:entryId/role` (organisers), which refreshes the sign-up post; the top
of the setup counts the tanks, healers, ranged and melee placed in groups, and its **Autosort**
rearranges who is in the groups by the rules in the website's `src/signup/raidGroupRules.ts`
(explained in `src/signup/autosort.md`). The sign-up post shows, right under its title and before the description, the 📍 location
and then the date ("🗓️ Sunday, 1 November 2026 at 19:00", in each reader's timezone); the number coming is in its title ("First Guild Meeting - 👥 8 (+2)", the + counting late
and tentative), and the leader is no longer shown.

**Scheduling.** On the website's form, **Post: At a date and time** (in the event's timezone,
before it starts) saves the event without posting it; the worker posts it then. Until then it is
a draft: only organisers see it (Officers all of them, others their own), it is
closed for sign-ups, and it can be edited and its setup and assignments prepared (not posted).
**Post now** posts it early. If Discord refuses, it stays scheduled, the reason shows on its page,
and the worker tries again each minute. `/create-event` always posts at once.

**Location** (optional, any text: a dungeon, a raid, a place) shows as `📍 …` at the top of the
post, above the time; `/create-event location:` or the website's form.

**Several raids on one event** (`raids.ts`; Characters events, up to 4): a night with Onyxia for
everyone and then Barrow Deeps in two teams of 10. **Add another raid** on the event's form, or on
a Recurring Event's, gives each its own location, raid size, number of teams and Loot System. They
share the date and the sign-ups, and nothing else: each has its own bench, groups, teams, raid
roles, Pally Power, setup posts and assignments, so the same people can be in all of them (assist
is the one thing they share). The first raid is the event's own fields, as an event's only raid
always was; each later one is a row of `signup_raids`, with its places in `signup_raid_places`,
and `signup_teams.raid` and `signup_assignments.raid` say whose a team or an assignment is.
`eventOfRaid` gives the event as one of its raids sees it, in the same shape, so the setup, the
teams, Autosort and the assignments work on any of them. On the post each raid has its own `📍`
line, its own soft-reserve line and its own **Soft-reserve** button; setup posts and assignments
say which raid they are for. Someone who signs off leaves the groups of every raid, and each gets
its own stand-in. A raid is found by its number (the API's `raid`, 1 when left out), and removing
one from the form deletes its setup and assignments, with their messages. With several raids each
needs a location, and Autosort reads the raid from it alone, never from the event's name.

**Who can sign up** (`signup-criteria.ts`, Characters events; optional, on the website's form and
a Recurring Event plugin's). An event can ask for a **lowest character level**, for a character
to carry one of a chosen set of the guild's **flags** (its attributes: "Main", "Switcher", …),
and for it to carry none of another set ("not PuG"). Each part is optional, and an event with none
of them behaves exactly as events did before; with only flags left out, everyone else may sign
up. On the website the Flags dropdown cycles each flag with a click: off, ticked (one of the
ticked ones is needed) and a red cross (left out), and sums it up as "Main, not PuG". The level
is a **Level 60 only** tick box (60 being the game's cap, which is what a raid wants); the stored
field is a minimum, so an event made through the MCP tools can ask for another level, and the tick
box then names and keeps it.

They are stored on the event (`signup_events.min_level`, `allowed_attribute_ids`,
`excluded_attribute_ids`; a Recurring Event plugin saved before flags could be left out has no
`excludedAttributeIds` in its config, which leaves none out) and always read as they are now, so
changing them re-judges the sign-ups already made — and a flag the guild has since deleted simply
drops out (the ids are plain ids, not a relation, so the feature stays removable on its own).

- **In Discord** the sign-up menu offers only the characters that meet them, so nothing else can
  be picked; when none of someone's does, the answer says what the event asks for. A sign-up sent
  anyway — a stale menu, or a member on the website — is refused with the reason.
- **On the website** Officers can still sign up a character that doesn't meet them ("Sign up a
  player"), where each character says whether it does. Such a sign-up is shown in the lists with a
  warning triangle whose tooltip reads "This character does not fulfil the criteria: …" (a tap
  shows it as a note), and the event's page says who can sign up.

Reasons name both sides: "level 58, and the event needs level 60", "flagged Alt, and the event
needs Main", "not flagged, and the event needs Main or Switcher", "flagged Main, PuG, and the event
doesn’t take PuG".

An event is archived with **Archive event** on its page (the owner and Officers),
or on its own when its sign-up post is deleted in Discord: the worker's live connection notices
the deletion (or, if it is down, the next update of the post does). Archiving removes the event's
messages from Discord (post, raid setup, assignments) and keeps the event, its sign-ups, setup and
assignments, read-only (the API refuses changes), under **Archived** on the Events page, searchable
by date, name or Discord post (id or link). From there it can be **restored** (posted again,
sign-ups as they were) or **deleted for good**, from its page or with **Delete** on its row in the
list (the owner and Officers). Its assignments can still be copied into other events.

**Discord post id.** `discordPostId` is the sign-up post's Discord id: set when it is posted (a
restore posts a new one and replaces it) and kept after the post is deleted or the event archived,
so the event can always be found by it. It is in the list and the event (`GET
/api/guilds/:guildId/signup/events`, `…/events/:id`) and shown on the event page (click to copy).
Find an event by it with `GET …/signup/events/by-discord-post/:postId` (the full event, as
`…/events/:id`) or `GET …/signup/events?discordPostId=<id or message link>` (in any view).

One sign-up per person per event: answering again replaces it. An event **closes** when it starts
(the worker updates the post within a minute, and its buttons are disabled); the owner or an
Officer can lock or unlock it by hand, or put it back on automatic.

**On the website** (`/<guild>/signup`): the event list; each event has tabs for the sign-ups (your
own form, everyone's list), **Raid setup**, **Assignments**, and **Not signed up**.

- **Not signed up** lists everyone in the guild's Discord servers (people, not bots; characters or
  not) who hasn't answered, each with their characters in the guild. On a characters event it opens
  on those with a character that could sign up (the event's flags, such as Main, and its minimum
  level; any character when it asks for neither), showing just those characters; on a members
  event, on the Raider role. Either filter turns off for everyone. **Remind** DMs one
  person a link to the post; **Remind all** goes through the list one by one. Each reminder is
  recorded (`signup_contacts`: when, by whom, whether Discord delivered it), as many as you like.
  The owner and Officers can also sign someone up from here.
- **Raid setup**: drag signed-up characters (not the absent) into the groups, five places each,
  as many groups as the event's raid size takes (`layoutOf`: 4 for a 20-man); everyone else is
  on the **bench**. An event with several raids has a tab for each. **Split this event** (**this
  raid**, where there are several) makes another team (up to 4, `signup_teams`; team 1's
  fields stay on the event): its own groups, raid roles, Pally Power, setup post ("Raid setup ·
  Team 2 · …") and assignments ("### Totems · Team 2"), on its own tab in the Raid setup and the
  Assignments. The sign-ups and the bench are shared, and someone in one team's groups is in no
  other's (`signup_entries.team`, `signup_assignments.team`). Only the last team can be removed:
  its players go to the bench, and its messages and assignments are deleted. On a phone, tap someone and then a place. It is posted as its
  own message replying to the sign-up post, optionally mentioning the players in groups, and on a
  Characters event optionally listing the bench under them ("Bench (3): 🛡️ Name, 💚 Name (late)",
  by role then name, `signup_events.setup_shows_bench`), never mentioned; saving later edits it,
  and it can be removed and posted again. **Pally Power** (there once a paladin is in the
  groups) sets what each paladin buffs: the blessing each class gets, and the players who get
  something else, with **Suggest** working a whole config out from the groups (the backoffice's
  `src/signup/blessings.md`; which blessings a version's paladins have is its own config,
  `paladinBlessings`). It is saved with the setup (`signup_events.blessings`, by sign-up id, read and
  checked in `signup-blessings.ts`), goes out in **Export for addon**, and the Raid Sort addon's
  **Send Blessings** hands it to the PallyPower addon in game (`addons/Raidsort/README.md`).
- **Assignments**: each one is for **Everyone**, a **Raid** or a **Boss** (the raid/boss name is free
  text for now) and has lines giving players a task, optionally aimed at a raid marker (Skull,
  Cross, … shown as text for now) or another player — "Darkshivan heals Tearyn", "Darkshivan tanks
  [Cross]", "Darkshivan moves to the end of the room" — plus up to 4 images and a per-assignment
  "mention the players" toggle. A line can be **Discord's alone**, left out of the raid warning
  in game and of the addon export; Autosort marks the ones a drawn map already says. An image is
  either one an officer uploaded or one Autosort drew (a fight's map); a drawn one stays as it
  is once it is there, and doesn't count towards the officer's four. Each is its own message in the event's channel, posted in order
  (Everyone, then raids, then bosses). While they're posted, editing one edits its message and
  deleting one deletes its message; **Remove from Discord** deletes all the messages but keeps
  the assignments, which can be posted again.

**Loot (soft-reserves)** (`src/signup/loot/`, from the guild's **Loot System** plugins).

- **A Loot System plugin is a group** (`config`: `loot-rules.ts`'s `LootGroupConfig`): its loot
  system (`lootSystem`, from `LOOT_SYSTEMS`: only `SOFTRES`, soft-reserves on softres.it, so far),
  its soft-reserves per character (1-10), how many minutes before the raid its sheet closes
  (0-1440) and the reminder goes out (1-1440), and the link text its events' posts show
  (`linkText`, empty = its name). A main raid on Wednesday and Sunday is one, an alt
  raid on Tuesday in the same instance another: their reserves never mix. Its form (Plugins tab)
  also lists the Recurring Events that use it and its newest sheet per raid, with the manage link.
- **Each raid of an event uses one** (`signup_events.loot_plugin_id`, and `signup_raids`' for the
  later ones; a plain id like `allowed_attribute_ids`, so sign-ups stay removable): the website's
  event form has a **Soft-reserve** picker per raid (None, or one of the guild's Loot Systems),
  and so has a Recurring Event's (`lootPluginId` in its config, and in each of its `raids`), whose
  events are posted with it; the MCP `create_event` takes `lootSystemId`. None by default.
  Changing it unlinks the raid from its sheet. Which raid it is is read from its location, then
  (when the event has one raid) the event's name, as Autosort does (`gameRaidOf`), and it needs to
  be one its loot system has (softres.it: Forever's three, `loot-rules.ts`).
- **Or its own link** ("Add Loot URL" in the event form's picker; `loot_url` and `loot_url_text` on
  both tables, the API's `lootLink: { url, text }`), for a sheet someone made themselves: any
  http(s) URL for now (`parseLootLink`; a softres.it manage link loses its admin token), with the
  link's text, or the site's name when it has none. It takes the Loot System's place on that raid,
  and that one's reminder leaves Discord. The post links it at once, in the same line and as a
  button named after its text; the bot makes, closes and reminds nothing for it. Only on an event:
  a Recurring Event's raids would all link the same sheet.
- **Lockouts** reset weekly at a fixed time per region, in its server time (`loot-rules.ts`
  `LOCKOUT_RESETS`, not a setting): EU on Wednesday at 05:00, US on Tuesday at 08:00 Pacific
  (Blizzard's usual US reset, not checked on Forever). A region added to `regions.ts` needs one.
- **One sheet per Loot System, raid and lockout** (`signup_loot_sheets`, `plugin_id`): its posted
  characters events of the raid in one lockout share it (Wednesday's and Sunday's raids of one
  week), so reserves carry over. It closes `closeMinutes` before the first of them (moved earlier
  if an earlier one joins). A paused Loot System makes, closes and reminds nothing until resumed.
- **The worker** (`LootService.tick`, from the sign-ups' scheduler each minute) links events to
  their sheet, makes the sheets on softres.it (retried every 5 minutes, the reason shown with the
  Loot System's sheets), marks them closed, and keeps each event's post up to date: a line in its
  header, the Master Looter icon and the Loot System's link to the sheet ("💰 [Main
  raid](https://softres.it/raid/…)", "· closed" once it is; the icon links to the sheet too, its
  hover text saying when the sheet locks, in server time), and a **Soft-reserve** link button.
  Each sheet keeps the link text (`signup_loot_sheets.link_text`), and the worker redraws the
  posts when the plugin's name or link text changes. What it does is logged as the plugin's runs.
- **The reminder** (one per raid of the event): its Loot System's `remindMinutes` before each
  event, while its sheet is open,
  the bot replies to the sign-up post mentioning who still has to reserve: everyone signed up, the
  bench too, and the late and tentative once they are in a team's groups, never the absent.
  Someone has reserved when softres.it has their Discord id or the full name of one of their
  characters in the guild (never the first name alone). It has a heading ("## Soft-reserves for
  Hyjal Summit"), then the sheet's link named after the Loot System, as on the post, with the
  soft-reserves per character and when it closes (`renderReminder`). The reply is edited as people
  reserve ("All soft-reserves are in, thank you!") and once more when the sheet closes; it goes
  with the event's other messages when it is archived (`signup_events.loot_reminder_*`).
- **softres.it** has no documented API (its old `/api/raid/create` and `/update` went in July
  2026); `softres-client.ts` uses what its own pages use, checked by hand on 2026-12-18: `POST
/api/raid` makes a sheet with no account (protected by the bot's Discord application id, set to
  lock itself at the closing time) and answers its admin token, kept in `signup_loot_sheets`
  (Officers get the sheet's manage link on its Loot System's form); `GET /api/raid/:id` reads the
  reserves.
  Moving the closing time opens the manage link (a session and its XSRF cookie) and saves the
  form (`PUT /raid/:id`), as the site does.
- **API:** `GET /api/guilds/:guildId/signup/loot` (anyone in the guild: the Loot Systems, the
  loot systems and the raids each has, the region's lockout reset, and each Loot System's newest
  sheet per raid, manage links for Officers). A Loot System's settings are saved as a plugin's
  (`/api/guilds/:guildId/plugins`).

**Plugins** are not implemented, only planned for: `plugins.ts` describes them (automatic
assignments and setups, guild-wide or per instance, run by the worker in the hour before the event,
switched off by a manual edit), and the tables already have their columns (`plugin_key`,
`plugin_auto_run`, `edited_manually`).

**Previewing the posts.** `npm run signup:preview` prints the sign-up post of a sample 25-person
raid as JSON (`-- setup`, `-- assignment`, `-- event members`, `-- setup members` for the others),
built by the same functions the bot uses (`src/signup/signup-messages.ts`), with no database or
Discord. Paste it into [Discohook](https://discohook.org)'s JSON editor to see it as Discord shows
it, try changes there, then make them in `signup-messages.ts`. Class icons and raid markers (our
bot's own emojis) print as coloured squares and marker names.

Links the bot puts in Discord point at `SITE_URL` (optional; else the origin of
`DISCORD_OAUTH_REDIRECT_URI`, else https://guildassistant.app).

### Removing the sign-up feature

Everything is in the `*_signup*` migrations under `prisma/migrations/` (from
`20261015090000_signup` to `20261231100000_signup_raids`; the rollback file below lists them all),
which only create and change `signup_*` tables and types (each in one transaction). To take the
feature out:

1. Undo the database part (this **deletes every event, sign-up and assignment**):
   `npx prisma db execute --file prisma/rollback/20261015090000_signup.down.sql`. It drops the
   tables, removes the guilds' Recurring Event and Loot System plugins, and forgets the migrations
   in `_prisma_migrations`. (The `RECURRING_EVENT` and `LOOT_SYSTEM` plugin kinds stay in
   `plugins.prisma`, unused.)
2. Delete `prisma/signup.prisma`, the `*_signup*` migration folders, the `signup*` lines in
   `schema.prisma` (marked "Event sign-ups"), `src/signup/` (`loot/` with it), and its imports in `app.module.ts`,
   `worker/worker.module.ts` and `worker/worker.service.ts` (with the `onMessageDeleted` hook
   there); remove `create-event` from `src/bot/commands.json` and run `npm run commands:register`.
   The MCP event tools and the Recurring Event and Loot System plugin kinds live in `src/signup/`
   and go with it.
3. In the backoffice: delete `src/signup/` and the `signup/*` route and the Events tab in
   `GuildShell.tsx`, and the Recurring Event and Loot System branches in
   `src/plugins/PluginFormPage.tsx` (their configs in `pluginsApi.ts` and the `describe` cases in
   `PluginsPage.tsx` may stay).

Deploying the feature again later re-creates the tables, empty.

## Professions (`src/professions/`)

What characters can craft, from the **GuildAssistant Professions** addon
(`addons/GuildAssistantProfessions`). It records every character of the account (and others' seen
through a profession link) with its professions, skill and recipes (WoW spell ids; the crafted
item's id when the game gives no spell), and keeps the export as JSON in its saved variables file
(`WTF/Account/<account>/SavedVariables/GuildAssistantProfessions.lua`, written by `/ga-prof save` or
on logout). Blizzard's Classic Era / SoD API has no professions, hence the addon.

- **Import** (`POST /api/guilds/:guildId/professions/import`, `{ data }` = that file, or the export's
  JSON): any member, for their own characters in that guild, matched by name (first name, or first
  and last as Forever writes them; the realm breaks ties). Each matched character's professions are
  replaced by the export's; characters that aren't the user's in the guild are skipped and listed,
  and others' seen through a link are listed apart, not imported. Whatever the file carries, it is
  read and written in a handful of statements: the file holds every character the addon knows
  (dozens, with a guild sharing) and is re-sent whole each time the game saves it, so rows that
  already hold what the import would write are left alone, marked as seen again in one go, and a
  character is never a round trip of its own. In the backoffice: Roster or
  Professions, **Import professions** (drop the file, choose it, or paste its contents); the
  Professions page's panel has its own address, `…/guilds/<guild>/professions/import`, which a
  character's Professions tab links its own player to (one link per guild it is in).
- **By itself, with the Guild Assistant Uploader** (`discord/assistant-uploader`, a desktop app
  for Mac and Windows): it watches the game's folder and uploads the file each time the game saves
  a changed one. It sends an **upload key** instead of a login (`src/upload-keys`,
  `prisma/upload-keys.prisma`): a player makes one on **Upload keys** (`/upload-keys`, in the user
  menu; `GET`/`POST /api/upload-keys`, `DELETE /api/upload-keys/:id`). The key (`gak_…`) is shown
  once, only its SHA-256 is kept, and a player has 10 at most. A key works on the uploader's two
  endpoints only (`UploadKeyGuard`, `Authorization: Bearer gak_…`):
  - `GET /api/upload/me`: who it is and where uploads go, which the uploader shows once a key is
    pasted;
  - `POST /api/upload/professions` (`{ data }` = the file): imports it into each of the player's
    guilds as **Import** does (`ProfessionsUploadService`). Those are the guilds they could see at
    their last login that the bot still finds them in (one of the guild's Discord servers), since a
    key outlives logins. Only Discord saying plainly that they aren't in a server (404, or 403: it
    won't say) keeps an upload out of that guild; when Discord can't be reached at all the upload
    goes in anyway, since importing into no guild is an upload the uploader is told succeeded.
    The file is a few hundred kB and grows with what the guild finds, so the JSON body limit is
    4 MB (`main.ts`).

  Deleting a key stops it at once, and each key's page row shows when it was last used.

- **How recipes are obtained** (GuildAssistant Professions 1.3.0+): an export may carry `sources`,
  what the player's addon (and their guild's) saw in game: where recipe items are sold, dropped,
  fished or given by quests, which trainers teach which recipes for how much, and what else a
  trainer's window says each recipe requires, a specialization such as "Goblin Engineer" since
  1.5.0 (`parseSources`, which leaves out anything that isn't one and never fails an import). Every
  import adds them to `recipe_sources` (`RecipeSourcesService`, `prisma/professions.prisma`): merged,
  never replaced, with how many users reported each, and no player or guild. `GET
/api/recipe-sources` (no login: game facts) publishes them for GuildAssistant Database's data
  build (`addons/scripts/database/found.mjs`), which a person reviews before release.
- **The guild's professions** (`GET /api/guilds/:guildId/professions`): anyone in the guild. Every
  recipe someone can craft and who, and each character's professions (`GuildRecipesService`, which
  needs no login: the bot and the worker use it too). The backoffice's **Professions** page lists
  per profession what the guild can make and who, with search (recipe, profession or crafter) and a
  profession filter; the roster's search also finds characters by profession or recipe, and links
  to the Professions page when recipes match.
- **One character's** (`GET /api/guilds/:guildId/characters/:characterId/professions`): Roster, any
  character's menu, **Professions**. On the character's own page (guild-agnostic,
  `GET /api/characters/:characterId/professions`, anyone, logged in or not): its **Professions** tab
  (`…/characters/<name>/professions`), collapsed professions with a search over the recipes. Each
  profession has its own address, `…/professions/<profession>` (`blacksmithing`, `first-aid`):
  opening one puts it in the address bar, and the address opens it and scrolls to it. The
  Professions page's crafter links go there.
- **Dropping one** (`DELETE /api/characters/:characterId/professions/:name`): its player, or an
  Officer of a guild it is in (even for a character verified on Battle.net); main professions only
  (`SECONDARY_PROFESSIONS`: Cooking, First Aid, Fishing can't be). Deletes it and its recipes, and
  the guilds' Professions Lists post the change. On the character's Professions tab: **Drop this
  profession**, after a confirmation. The addon drops a profession unlearned in game too.
- **`/crafter <item>`** (Discord, private reply): who in the server's guild can craft it, by name
  (the same typo-tolerant matching as the website's search, `fuzzy.ts`), id or Wowhead link; each
  crafter as character and Discord mention. Says so when nobody can.
- **Professions List plugin** (`professions-post.plugin.ts`, kind `PROFESSIONS_POST`, added from
  `ProfessionsCoreModule` like sign-ups add Recurring Event): posts the guild's list in a channel,
  under an intro (what it is, a link to the guild's Professions page, `/crafter`), per profession
  each recipe on a line of its own, like the Guild Chat Profession Listener's answers
  (`crafter-format.ts`): "- [Bronze Mace], crafters: Shivan Darkwhisp, Tearyn Trakand", the item
  shown like a game link (opening Wowhead), each character's name linking to its player's Discord
  profile by way of `/api/public/discord/users/<id>` (a redirect to `discord.com/users/<id>`,
  Discord ids only; a character with no Discord account is plain text).
  Not mentions, which tagged everyone all over the list, and not `discord.com/users` links, which
  put a profile card under the message for each. Over as many messages as it takes (split at line
  ends; a profession carried on into the next message just goes on with its list). A recipe with
  too many crafters for one message
  ends in "and 12 more", linking to it on the website: `…/professions/<spell id>/crafters` opens the
  Professions page at that recipe with its characters shown (`/professions/<spell id>` without
  them). Posted with embeds suppressed. On its schedule (every 5 minutes, every hour or daily) and two minutes after any
  import, it hashes the messages: unchanged, nothing happens, and the run stays out of the plugin's
  history (`quiet`); changed, it edits its messages in place (their ids are in its state; spare
  ones are deleted), so the list keeps its place and nothing shows as new, or, when it needs more
  messages than it has (or one was deleted by hand), deletes them and posts the list again.
  The intro's last line says **when the list last changed** (`-# Last change: <t:…:R>`, which each
  reader's Discord shows as "3 hours ago"): an edited message keeps the day it was first posted, so
  without it the channel looks untouched however current the list is. That line is left out of the
  hash — it differs at every check — and a `LAYOUT` number in the hash brings a list already posted
  up to a new layout at the next check, rather than leaving it as it was until its professions
  change. **Run now** always posts it again, changed or not (the kind's
  `onRunNow` marks its next run `force`). A post that fails half way is taken back, so the retry
  starts clean.
  Mentions never ping.
- **Guild Chat Profession Listener plugin** (`crafter-listener.service.ts`, kind
  `PROFESSION_LISTENER`, a live kind added from `ProfessionsCoreModule`): reads a channel's messages
  as they arrive (the guild chat) and answers a question about a crafter with who in the guild can
  craft it. Its form: the channel, the **phrases** that make a message a question (one per line;
  two words or more each; default `who can craft`, `who can make`, `LF crafter`, `looking for a
crafter` and the like, and the gap phrases `looking for * crafter`, `lf * crafter` and `need *
crafter`, `DEFAULT_PHRASES` in `crafter-question.ts`), **Send a DM** (on by default)
  and **Also post the answer in the channel** (a reply, off by default); at least one of the two.
  - **Phrases** match word for word, a word with an "s" more or less ("LF crafters"), capitals and
    punctuation ignored. A **gap phrase** has one `*` (or `…`, `...`) between words where the recipe
    goes: `looking for * crafter` answers "looking for flask of titans crafter", the recipe being
    the words in the gap (at most 8, in the same sentence), and never "looking for group" or
    "looking for silk": a bare `looking for` would answer LFG lines and mats talk, since recipe
    names match loosely. A gap naming nothing ("looking for a crafter") leaves the message to the
    other phrases; an empty one is fine when the item is linked. Phrases are saved with the
    listener, so new defaults only reach new listeners: an existing one gets them by adding them
    in its form.
  - **What it is about** (`crafter-question.ts`): a Wowhead link (its id, else the name in its
    address) or the game's own item link; else a name in brackets (`[Flask of the Titans]`, as game
    chat shows items: that recipe or nothing, so `[Ez-Thro Dynamite]` the guild can't craft gets
    no answer); else the words after the phrase in the same sentence (or before it, or the next
    sentence). Filler ("me", "pls", "the", "tonight", "mats") is skipped; typos, a missing or extra
    "s" and the start of a word (`titan`) count. The best match wins, by how the recipe's name
    and the words line up: **named exactly** (every word of the name, nothing else: "bronze mace"
    is Bronze Mace, not Heavy Bronze Mace); else **named in full** among other words ("heavy bronze
    mace and bronze axe": both, Bronze Mace dropped as part of Heavy Bronze Mace); else **every word
    asked is in the name** ("bronze boots": Rough and Silvered Bronze Boots); else **nothing**: "who
    can craft Bronze Tube?" gets no answer when nobody has Bronze Tube, not every bronze recipe.
  - **The answer**: one line per recipe, shown like a game item link (`[Bronze Mace]`, the name
    opening Wowhead), with all its crafters, each character followed by its player's Discord
    mention in brackets: `- \[[Bronze Mace](<wowhead>)\], crafters: Shivan Darkwhisp (<@…>), Tearyn Trakand (<@…>)`,
    shown as "[Bronze Mace], crafters: Shivan Darkwhisp (@Shivan), Tearyn Trakand (@Tearyn)"
    (`crafter-format.ts`; the brackets go around the link, as Discord shows a backslash inside a
    link's text as typed). A mention opens the profile in Discord and pings nobody;
    `discord.com/users/…` links are not used, as Discord puts a profile card under the message
    for each, link previews off or not
    (a character with no Discord account is just its name); at most 5 recipes and 10 crafters a
    line, the rest counted ("and 2 more"). Sent without link previews and pinging nobody. The DM
    starts with a link to the question. The same person asking about the same thing again within a
    minute gets no second answer, said in the Log ("asked … again: answered less than a minute
    ago") but not on the card; later, they most likely didn't see it, so it's answered again.
    Discord may put the bot's DMs in a person's **Message Requests** (not a friend): the DM is
    there, they just have to look. Each person's DM channel is opened once and reused, and a DM
    Discord refuses as "opening direct messages too fast" (a busy moment) is tried again after
    5 seconds, twice. DMs and channel answers count apart, and only once
    delivered: a refused DM is tried again next time, and switching from the channel to DMs
    answers the next question by DM. An answer is claimed before it is sent (given back if it
    fails), and the same person posting the same text in the same channel within 10 seconds is
    one question whatever its message id: Discord delivered linked game chat lines twice, which
    sent two DMs. Each answer is logged with its message id ("answering message …").
  - **The game's guild chat posted by an app as each player** (how Relic Hunters' ⚜️-guild-chat
    gets it: the message's author is the player's linked Discord account, with the game's
    `application_id`): answered like anyone's message, but in the channel as a message of its own
    starting "For @Shivan:" (a mention that pings nobody), since Discord refuses replies to those
    messages ("This action requires an application to be authorized by the user"). Any other
    refused reply falls back to that too. Players who haven't linked a Discord account show as a
    provisional account with a placeholder text, so there is no question to read.
  - **Game chat relayed by a bot or webhook** (a guild chat bridge): the asker is the webhook's name,
    else the name the message starts with (`Svajone: …`, `[Svajone]: …`, `**Svajone**: …`; a
    `-Realm` is dropped), looked up among the guild's characters to find their player's Discord
    account for the DM. Someone with no Discord account is answered in the channel only (when
    that's on). The bot's own messages are ignored.
  - **Log**: each answer is one of the plugin's runs ("Freya asked “who can craft” about Flask of
    the Titans: 2 crafters, sent a DM."); a DM Discord refused (the person doesn't accept DMs from
    the server) or a reply the bot couldn't post is a failed run, shown on the card.
  - **Connection**: its own gateway connection in the worker, opened only while some guild has an
    enabled listener (checked every 30 seconds, and at once when one is added, changed or removed
    where the worker runs in the API's process, `WORKER_IN_PROCESS`), with the
    `Guilds`, `GuildMessages` and privileged `MessageContent` intents. Kept apart from the
    honeypots' connection (which reads no text) so a missing intent can't stop honeypots. If
    Discord refuses the intent (it's off in the Developer Portal), it tries again every 10 minutes
    and the plugin's card says what to turn on (the status is left in the cache,
    `professions:listener-status`, for the API to read). **Catching up:** a listener that wasn't
    listened to (just added or resumed, or the connection was down or refused) reads its channel's
    messages since the previous check (or since it was added, with a few seconds' margin; at most 15
    minutes back) once the connection is up, and answers the questions in them, so one asked while
    it was connecting isn't lost. Each message is handled once, whether it came live or read back.
    At start-up nothing is read back: the instance that ran before answered it. Bot permissions:
    View Channel and Read Message History (reading back); to answer in the channel also Send
    Messages (the channel picker checks them). A channel linked to a game lobby that requires
    application authorization (the game's guild chat) takes no messages from bots at all: DMs only.
- **Wowhead cache** (`wowhead_entries`): the English name and icon of each spell or item, looked up
  once from Wowhead's tooltip data (`WowheadService`, not an official API) in the guild's game
  version's data (`wowheadPath` in its game config: Forever's own spells are only in `forever`), a
  few at a time, after an import and again when a list still has unnamed ones. An id Wowhead doesn't
  have is marked missing; any other failure is retried after an hour. Links use the same path:
  `https://www.wowhead.com/forever/spell=20034/enchant-weapon-crusader`.
- **Tables:** `character_professions` and `wowhead_entries`, in `prisma/professions.prisma`.
- The export's format is tested from both sides: the addon's spec writes
  `addons/dev/GuildAssistantProfessions/export.fixture.json` and `profession-export.spec.ts` reads it.
- A specialization's spell (Weaponsmith 9787, Goblin Engineer 20222…) is never a recipe: the addon
  1.5.0 exports them apart (`specializations`, not read yet), and its older versions pass a
  guildmate's on among the recipes, so `parseProfessionExport` leaves them out of `spells`
  (`SPECIALIZATION_SPELLS`).

## Raid kit audit (`src/audit/`)

Who turned up to a raid properly kitted. Two halves, and they answer different questions:

- **The raid audit** (`src/audit/combat-log/`) reads one night's **combat log**: what everybody
  actually wore and drank when each boss was pulled. This is the backoffice's **Audit** tab.
- **The enchant audit** scores the whole roster from the **armory**, which is wherever someone last
  logged out. It needs no log, so it answers "who is unenchanted right now" at any time. It is the
  **Enchants (armory)** tab beside it.

### Who sees what (`src/audit/audit-viewer.ts`)

Both audits are reports about people, so what you are shown depends on who you are. Everyone in the
guild may open the Audit tab (it reads **My audit** for anyone who is not an Officer); the cut is the
API's, not the page's, so changing an id in the address finds nothing it should not.

|                                                                                  | **Officer**  | **Any other member of the guild**                                                |
| -------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------- |
| Upload a log, forget a night, post the enchant report to Discord                 | yes          | no (403)                                                                         |
| Which raid nights are listed                                                     | all of them  | the ones a character of theirs was logged at                                     |
| Whose rows a night's report carries                                              | every raider | their own characters'                                                            |
| The raid's totals, the count left out, the log's notes, the uploaded file's name | yes          | no: `totals` is `null`, `notes` empty, `percent`/`raiderCount`/`fileName` `null` |
| The roster's enchant figures and the Discord message                             | yes          | no: `totals` is `null`, `message` empty                                          |
| A night none of their characters was at                                          | the report   | **404**, the same as a night that does not exist                                 |

- **"Their own characters"** is the rule the rest of the site uses for "mine": the character is
  claimed by their player (`Character.playerId` → `Player.discordUserId` matches their Discord
  login) **and** is on this guild's roster. Verifying on Battle.net is not required — an Officer may
  have claimed it for them, and they are still the player.
- **A raider's own row is never filtered away.** The audit pages drop a row carrying a hidden
  attribute ("PuG", "Alt") until that attribute is picked, as the roster does; your own view does no
  filtering at all, so an alt of yours still shows you its night.
- **A member's list and trends read the stored reports**, because which nights someone was at is only
  in the reports. That is the same read `GET /audit/raids/trends` already does for an Officer.

### Reading a raid's combat log

An officer types `/combatlog` in game before the first pull and again at the end, then uploads
`World of Warcraft/<version>/Logs/WoWCombatLog-*.txt` on the Audit tab. Uploading is an Officer's;
reading a report back is everyone's, cut to their own characters ("Who sees what", above).

- **The file never leaves their computer whole.** A night of Hyjal is **160 MB** and half a million
  lines, nearly all of it damage. The backoffice reads it in slices and keeps only the lines the
  audit needs (`filterCombatLog.ts`, and `LOG_EVENTS` in `parse-combat-log.ts` — the two lists must
  match): the header, the pulls, the `COMBATANT_INFO` that carries everyone's gear and buffs, and
  the spells a raider cast on themselves, which is what drinking a potion looks like. That is about
  17,000 lines: 4 MB, **300 KB gzipped**, which is what `POST /audit/raids` receives as
  `{ fileName, gzip }`. The request body is capped at 4 MB, so the gzip is not optional.
- **`parse-combat-log.ts` reads it.** Verified against the real thing — Relic Hunters' Hyjal clear
  of 2026-12-23, `COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,1.60.1,PROJECT_ID,18`,
  492,309 lines, nothing unparsed. Three things in the format bite, and each has a test:
  **a boss's name can hold a comma** (`"Bandalar, Summit Guardian"`), so everything splits with a
  quote-aware splitter or reads the kill flag off the wrong field; the game writes **CRLF**, and
  JavaScript's `.` never matches a `\r`, so splitting on `"\n"` alone reads nothing at all; and a
  `COMBATANT_INFO` carries **no name**, only a GUID, so names come off the events around it.
- **Advanced combat logging is what carries the gear.** Forever has it on (the log's own first line
  says so). Without it the consumables still read, and the report says the gear is missing.
- **`score-raid.ts` scores it**, and takes no database: a parsed log, the version's game data and a
  list of roster characters in, the report out. What a pull is worth is `CONSUMABLE_POINTS`, and
  that constant is the only place to change it: a flask earns both elixir points on its own (so
  bringing one never scores worse than two elixirs), food is one, a weapon oil or stone is one.
  **A potion drunk during a fight is counted and listed, never scored** — a potion is situational,
  and scoring it would mark down whoever did not need one. Enchants are scored on the gear of the
  **first pull a raider was logged at**: what they turned up with.
- **Names tie back to the roster** on first and last name. A log writes
  `Shivan-Darkwhisp-Roleplay-EU`, and the first two parts are the roster's own key. All 20 raiders
  of the verified night matched. Anyone the roster does not know is still in the report, marked and
  sorted last, because the guild cannot ask a PuG for anything; a hidden attribute ("PuG", "Alt")
  keeps a row out of the raid's totals but not out of the report, exactly as on the roster.
- **The log is not stored.** `raid_audits` keeps the report (`RaidAuditReport`) and the handful of
  columns the list needs. `(guild_id, raided_at)` is unique on the first pull's time, so uploading
  the same night again replaces its report rather than adding a second one.
- **Every night is kept, and that is what Trends reads.** `GET /audit/raids/trends` loads the last
  `MAX_TREND_NIGHTS` (20) reports and turns them inside out: a series per raider rather than per
  night, worst average first, with the latest night's change against the one before it. A raider's
  nights are tied together by their **roster character** where the name matched one, so a rename
  does not split them in two, and by the log's own name where it did not. Nothing is ever deleted to
  make room: the cap is on what one request reads. A raider who is not an Officer gets their own
  characters' series, over the nights they were at.
- **A raid's report has its own address.** `RaidAuditPage` is the list of nights and the upload;
  one night's report is `RaidReportPage` at `…/audit/raids/<auditId>`, which an upload lands on and
  Trends links to, so nothing on it can read as the guild's standing state. A `?night=<id>` on the
  list, which is where a report used to live, still redirects to it.
- **Three ways through one report.** The backoffice cuts the stored report three ways: by raider
  (`RaidReportPage`), by consumable with the fights each was missing at
  (`consumableBreakdown.ts` — and a slot that was _present but short_, one elixir where two score,
  is told apart from one that was absent), and by night (`RaidTrendsPage`). None of that needs the
  API: it is all derivation over `RaiderAudit.perPull`, which is why the report carries every pull
  rather than a summary.

### The game's own data, generated (`scripts/forever-game-data.mjs`)

A log names nothing: it gives item ids, enchantment ids and spell ids. Three generated files turn
them back into things people recognise, all from the tables `addons/scripts/database` already
downloads from wago.tools for product `wowf`:

- `enchant-names.ts` — every enchantment id and the text the armory shows for it, so `enchants.ts`
  can stay written in names. 2,197 of them.
- `consumables.ts` — the spell each consumable item puts on you, and what kind it is, so a buff at
  the pull can be told from a class buff. A class buff resolves to no item and falls out by itself;
  a class ability that _shares_ an id with an item's effect (Forever's "Magic Candle" carries the
  mage's Fireball) is dropped by checking `SkillLineAbility`. Food is the exception — eating applies
  a **"Well Fed"** aura that nothing joins back to the dish, so the audit asks whether a raider was
  fed, not what on.
- `held-in-off-hand.ts` — the items that take no off-hand enchant, so a caster's held book or orb is
  not counted as a bare slot. Named or not: plenty of real items are in `Item` without being in
  `ItemSparse`, and requiring a name here marked their owners down.

Run `node scripts/forever-game-data.mjs` after a patch; a build's tables never change, so a second
run downloads nothing.

### The enchant audit, from the armory

`GET /api/guilds/:id/audit/enchants` scores every character on the roster on the slots its game
version expects enchanted, worst first, for the backoffice's **Enchants (armory)** tab. An Officer
gets the roster; anyone else in the guild gets their own characters out of the same cached report,
and none of the roster's figures ("Who sees what", above).

- **What is expected is one file per version**, `src/game/<version>/enchants.ts`
  (`defineEnchants`), listed as the version's `enchants`. Forever's is the guild's own policy and
  **Sérgio's to edit**: a slot listed there is audited, a slot left out is not looked at.
- **The `good` lists come from Forever's own game data**, not from what Classic allows. Every
  Enchanting recipe is `SkillLineAbility` with `SkillLine` 333, joined through `SpellEffect`
  (`Effect` 53) to `SpellItemEnchantment`; the text the armory shows is that row's `Name_lang` with
  the game's `$k1`/`$k2` filled in from `EffectPointsMin_*`, which reproduces the armory's own
  answers exactly. The tier is `TrivialSkillLineRankLow`, because Forever flattened
  `MinSkillLineRank` to 1 for every recipe. `good` is everything within 15 skill of the slot's best,
  plus the armor kits the guild's post asks for, and within one stat family anything at least as big
  as a good one (Forever puts "Strength +25" below "Strength +15", so the better enchant would
  otherwise score worse). The tables are the ones `addons/scripts/database` already downloads from
  wago.tools for product `wowf`.
- **Shoulder and the ranged slot are deliberately left out.** There is no `Enchant Shoulder` recipe
  in Forever's data at all — of the 41 level-60 characters on the roster in December 2026 only 4 had
  anything there, and all four were resistance, which comes off an item. A scope is Engineering's,
  not an enchant, and the guild's post never asks for one.
- **Head, neck and legs are audited but ungraded**, since their enchants are Librams, Arcanums and
  armor kits rather than Enchanting recipes: the join cannot rank those, and grading them on a
  partial list would mark down people who did what the post asks.
- **The scale** is one point for an enchanted slot and two for one carrying an enchant the file's
  `good` list names. A slot with no `good` list is worth **one** point, not two, so enchanting
  everything is 100% and nobody is marked down for a bar that has not been set; adding a `good`
  list raises that slot to two.
- **A slot with nothing to enchant is not counted** at all — an empty slot, or a caster's
  held-in-off-hand (`inventoryTypes` says which kinds of item take one). So an empty slot never
  costs anyone a point.
- **Only permanent enchantments count.** The armory reports a temporary one a consumable put there
  (a sharpening stone, a warlock's spellstone) in the same list, and `EquippedItemDto.enchant`
  shows either — `enchantPermanent` tells them apart, and the audit reads that. Forever's armory
  really does answer `Spellstone 3` for a warlock's weapon.
- **The gear is the armory's latest**, which is where a character last logged out, not the raid.
  Judging the gear as it was on a given night needs dated gear snapshots, which are not here yet.
- **A hidden attribute keeps a character out**, as it does on the roster: "PuG", "Alt", "Social"
  and the like are left out of the figures and out of the Discord report, so people the guild does
  not kit do not drag the numbers down. They stay in `characters` with their `attributes` and a
  `hidden` flag, so picking that attribute in the page's filter brings them back, and `hiddenCount`
  says how many are out.
- **The page filters like the roster**: a search box, the four main specs and the guild's
  attributes as pills, all kept in the address (`?q=&role=&attr=`) so a filtered audit can be
  linked to. The filter is the page's own — the Discord report always covers the whole roster bar
  the hidden ones, whatever is on screen, and the drawer says so.
- A character the armory does not know (new, renamed, not played since) is still listed, without a
  score, so nobody quietly disappears from the report. The report is cached ten minutes per guild
  and asks the armory for at most six characters at once.
- **The report also comes back as Discord messages** (`message`, `audit/enchant-message.ts`):
  grouped into bands worst first (nothing enchanted, under half, over half, well kitted), each
  message within Discord's 2000 characters and split at line ends so nobody's line is cut in half,
  the way the professions post splits its list, ending with a link to the Audit tab. The Audit tab
  shows them under **Preview for Discord**, drawn with `DiscordMarkdown` and with a Copy button.
- Unlike the professions post, the report uses **no `-#` small text and no `<t:…>` timestamp**, and
  writes the date out instead. `DiscordMarkdown` knows neither, so they would show as a literal
  `-#` and `<t:…:R>` in the very preview that is meant to be what Discord will show. Teaching the
  preview those two would let the report use them.
- **Posting is a deliberate act, never automatic.** `POST /api/guilds/:id/audit/enchants/post`
  (Officers, `{ serverId, channelId }`) puts the report in a channel of one of the guild's servers
  and answers with a link per message. It is only ever called by someone pressing **Post to
  Discord** in the drawer and confirming a dialog that names the channel and how many messages it
  will send; reading the report sends nothing, and nothing posts it on a schedule. The channel is
  checked the way a plugin's is (a text channel of a server of this guild), link previews are
  suppressed so the report's own link to the Audit tab is not buried, and a refusal part way says
  how many messages already landed, since Discord cannot be made to take them back.

## MCP server for AI agents (`src/mcp/`)

`/api/mcp` is an [MCP](https://modelcontextprotocol.io) server (Streamable HTTP, stateless), so
an AI app (Claude, an IDE, …) can work with a guild as the user who connected it. Add
`https://guildassistant.app/api/mcp` as a remote MCP server in the app; it opens the browser
to log in with Discord and approve the connection.

- **Tools:** `list_guilds`, `get_roster`, `list_channels`, `list_posts`, `get_post`,
  `create_post`, `update_post`, `delete_post_from_discord` (needs `confirm: true`: the messages
  go for good, but the post stays and can be sent again, which is how a message is added to a post
  that is already up), `list_plugins`, `set_plugin_enabled`, `run_plugin_now` (needs
  `confirm: true`: it does what the plugin does, now). Each checks access like the
  matching backoffice endpoint (members read the roster; Officers manage posts and plugins) and
  calls the same service (`McpToolsService`).
- **Roster:** `find_characters` (every character with race, class, level, its roles in this guild,
  faction,
  attributes, whether it is verified, and who plays it: Discord id, name and rank; filters by
  name, class, race, role, level, player and attribute), `get_character_options` (the races of the
  guild's faction and their classes, every class's specs and roles, the name format),
  `find_people` (Officers: members of the guild's Discord servers by name, for their Discord id),
  `add_character` (yours, or an Officer's for another member by `discordUserId`: "add a character
  for xyz"), `update_character` (any of its fields; `roles` and `mainSpec` are this guild's own,
  `discordUserId` moves it to another member),
  `list_migratable_characters` and `add_existing_character` (a character already on the server, from
  another guild), `remove_character` (off this roster only; needs `confirm: true`),
  `list_attributes` and `set_character_attributes` (Officers). From
  `src/characters/characters-mcp-tools.ts`, through `McpToolRegistry`. Every change goes through
  `CharacterActionsService`, which `CharactersAdminController` uses too, so the rules are the
  backoffice's: members manage their own characters, Officers everyone's, and of a character verified
  on Battle.net only its player changes what it is (its roles there and main spec stay the guild's).
- **Armory:** `look_up_armory`, a character's race, class, level, faction and talents live from
  Blizzard, with specs and roles worked out from the talents (experimental; the roster stores no
  specs). From `src/armory/armory-mcp-tools.ts`, through `ArmoryLookupService` like "Load from
  armory".
- **Event sign-ups:** `list_events`, `get_event` (each sign-up's id, player, character with class
  and level, role, status and place in the setup), `create_event` ("create a raid sign-up for
  Naxxramas on Sunday at 20:00") and `save_raid_setup` (who is in which group, everyone else on
  the bench, without posting anything: "pre-select Friday's roster"; a setup already posted in
  Discord would be edited, so that needs `updatePostedSetup: true`). They come from
  `src/signup/signup-mcp-tools.ts`, which adds them through `McpToolRegistry`
  (`src/mcp/mcp-tool-registry.ts`), so the MCP module doesn't import sign-up code and taking
  sign-ups out takes their tools with them. Same rules as the website (`SignupUserEventsService`,
  shared with `SignupController`): members read events, Officers and EventCreators create them,
  only Officers post outside the event channel, Officers and the event's owner save its setup.
- **Recurring Events:** `create_recurring_event` (needs `confirm: true`: it deletes messages every
  week) and `update_recurring_event` (any of its fields, only the ones given: its channel, event
  title, description, location, type, day, time and timezone, its weekly schedule and timezone,
  its name). These and `create_event` take the first raid's `raidSize`, `teams` and `lootSystemId`
  (a Loot System plugin's id, from `list_plugins`), and `moreRaids` for the ones after it. Also from `src/signup/signup-mcp-tools.ts`, through `PluginsService`, so the
  Plugins tab's rules apply (Officers only, weekly, a valid channel).
- **Login (OAuth 2.1 with PKCE):** the SDK's `mcpAuthRouter` (mounted in `main.ts`) serves the
  metadata under `/.well-known/` and `/authorize`, `/token`, `/register` (dynamic client
  registration) and `/revoke` at the site's root, where clients look for them. `/authorize`
  sends the user to `/api/mcp-oauth/consent`, which goes through the Discord login if needed
  (`/api/auth/login?next=…`) and asks them to allow the app.
- **Tokens:** approving creates a session of the user's own sharing its Discord login
  (`AuthService.createLinkedSession`), and that session's token is the access token, so roles
  are re-read from Discord like in the backoffice (and the Discord token renewed with the
  browser's). The client is told it lasts a day and gets a **refresh token** (the access token and
  the client's id, sealed): renewing gives the same access token and extends the session to 30
  days from then (`extendLinkedSession`, after checking Discord still accepts the login), so a
  client stays connected while it is used and asks to connect again after a month without. A
  login from before refresh tokens were kept can't be renewed: the consent page first sends the
  user through the Discord login once (no screen at Discord), and a connection made from one
  anyway ends with its Discord token. `/revoke` takes either token and ends the session.
- **Nothing new is stored:** client registrations, consent requests, authorization codes and
  refresh tokens are sealed values (AES-256-GCM with keys derived from `SESSION_ENCRYPTION_KEY`, `src/mcp/sealed.ts`);
  a used code is remembered in the cache so it works once.
- **Addresses:** the issuer and resource are built from `siteOrigin` (`SITE_URL`, else the
  OAuth redirect's origin). Locally that is the Vite dev server (`http://localhost:5173`), which
  proxies these root paths to the API.

## Database

Postgres, hosted on [Supabase](https://supabase.com/), accessed through [Prisma](https://www.prisma.io/)
via the `@prisma/adapter-pg` driver adapter (required since Prisma 7 — see `prisma.config.ts`,
which is where `DATABASE_URL` is read from instead of `schema.prisma`).

`DATABASE_URL` must be Supabase's **direct connection** string (port `5432`), not the pooled
"Transaction" one (port `6543`) — the pooler doesn't support the session features Prisma Migrate
needs.

### Migrations

Schema changes are tracked with [Prisma Migrate](https://www.prisma.io/docs/orm/prisma-migrate) —
versioned SQL files under `prisma/migrations/`, checked into git. An initial migration
(`prisma/migrations/<timestamp>_init/`) already creates the `players`/`guilds` tables; running it
against a fresh Supabase database is what "creates the database" schema-wise.

- `npm run prisma:migrate` — for local development. Diffs `schema.prisma` against the migrations
  history, writes a new migration if the schema changed, and applies any pending migrations
  (including the initial one, on a fresh database).
- `npm run prisma:deploy` — applies pending migrations only, no diffing/shadow database. Production
  runs it on every deploy (the Docker image does it as it starts), so it is only needed by hand
  against another database, or if you'd rather not grant the Supabase user shadow-database
  permissions.

The schema is split over the `.prisma` files in `prisma/` (`prisma.config.ts` points at the
folder): `schema.prisma`, and `signup.prisma` for event sign-ups.

To change the schema: edit `prisma/schema.prisma`, then run `npm run prisma:migrate` against a
reachable database — it'll prompt for a migration name and generate the SQL for you.
