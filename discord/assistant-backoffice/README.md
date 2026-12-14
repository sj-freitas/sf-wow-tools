# assistant-backoffice

Web backoffice for managing the WoW guild assistant bot. React + TypeScript, built with Vite.
Calls the same [`assistant-api`](../assistant-api) the Discord bot uses — the API returns plain
JSON, and each client renders it its own way (the bot joins names into a string, this app renders
a table).

Currently just a read-only players table. Discord login (to gate write access to bot
configuration) is planned but not implemented yet.

## API calls

This app always calls `/api/...` as a relative path — it assumes it's served from the same origin
as `assistant-api`, which is true both in production (see the repo-root `Dockerfile`, where
`assistant-api` serves this app's build as static files) and in local dev, where `vite.config.ts`
proxies `/api` to `http://localhost:3000`.

## Getting started

```bash
npm install
npm run dev   # requires assistant-api running on :3000 (see ../assistant-api)
```

## Scripts

| Script                            | Purpose                                               |
| --------------------------------- | ----------------------------------------------------- |
| `npm run dev`                     | Start the Vite dev server                             |
| `npm run build`                   | Type-check and build for production                   |
| `npm run preview`                 | Preview the production build locally                  |
| `npm run lint` / `lint:fix`       | ESLint (flat config, typescript-eslint + react-hooks) |
| `npm test`                        | Unit tests (`src/**/*.test.ts`, Node's test runner)   |
| `npm run format` / `format:check` | Prettier                                              |

## Autosort

The raid setup's **Autosort** rearranges who is in the groups by rules in
[`src/signup/raidGroupRules.ts`](src/signup/raidGroupRules.ts). What they are, how Autosort weighs
them and how to change them: [`src/signup/autosort.md`](src/signup/autosort.md).

## Pally Power

The raid setup's **Pally Power** button sets what each paladin in the groups buffs
([`src/signup/PallyPowerDrawer.tsx`](src/signup/PallyPowerDrawer.tsx)): the blessing each class
gets, and the players who get something else. **Suggest** fills it in from who is in the groups, by
the rules in [`src/signup/blessingRules.ts`](src/signup/blessingRules.ts) — how it decides and how
to change it: [`src/signup/blessings.md`](src/signup/blessings.md).

It saves with the setup and is carried by **Export for addon**, which the Raid Sort addon sends to
PallyPower in game. The exported text is the contract between the two:
[`src/signup/addonExport.test.ts`](src/signup/addonExport.test.ts) compares it with
`addons/dev/Raidsort/export.fixture.lua`, which the addon's own tests parse, so neither side can
change the format alone.

## Logo

The source artwork is `../static/logo.png`. `public/logo.png` (256px, used in the header and login
card on a white tile) and `public/favicon.png` (64px, transparent) are resized copies, regenerated
with:

```bash
sips -Z 256 ../static/logo.png --out public/logo.png
sips -Z 64 ../static/logo.png --out public/favicon.png
```
