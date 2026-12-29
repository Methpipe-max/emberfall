# Emberfall — standalone website

Jason's Syrnia-style text RPG as a real website he owns: accounts, saved
characters, server-side timers, towns, membership, owner panel, chat, and a
player market. Plain text links, no dropdowns, no tabs, no card lists.

## What's in the game

- **Accounts** — sign up / log in / log out, hashed passwords (scrypt),
  30-day sessions. Every player gets their own character.
- **Owner** — the account whose email matches `OWNER_EMAIL`
  (default `jasonknisley0@gmail.com`) is the owner and gets the Owner panel:
  list players, turn membership on (+30 days) / extend / turn off per player,
  set the donation/payment link and price text.
- **Skills** — Woodcutting, Mining, Fishing (rod + net), Cooking, Combat,
  Thieving, Farming, Smithing, Alchemy (members only). No energy. Each skill
  has its own timer starting around 100 seconds, dropping with level and gear
  to a 5-second floor. **Levels are unlimited**; past each skill's top spot,
  endless Mastery tiers (level 40, 54, 73, 98, 133...) require higher levels
  and a Mithril-or-better tool and pay more.
- **One held item at a time** — weapon OR axe OR rod OR net OR gloves OR
  skillet (or pickaxe/hoe/hammer). Equipping swaps the previous tool back to
  your bag. Starter kit must be equipped; upgraded spots need better gear.
- **Towns** — Emberfall (market/thieving), Oakmere (woodcutting/farming),
  Irondeep (mining/smithing), Willowfen (fishing), Hearthmere
  (cooking/alchemy), Ashen Heights (combat), Ember Sanctum (members only,
  all skills in one place). Timed travel; mounts and membership speed it up.
- **Combat** — real damage, food heals, passive healing only after 5 minutes
  out of combat, death loses 10% of your gold (5% for members).
  **Thieving** — get caught and you sit in jail 3 minutes (bail 100 gold).
- **Bag & home storage** — 100 items each to start, upgradeable by 50.
  Old Tam in Emberfall buys at 1/4 value (members 1/2), sells at 3x.
  Players can list goods for each other in the Market.
- **Membership (30 days)** — timers 25% faster, travel 2x faster, +25% XP,
  better combat, +200 bag/storage, queue of 25 (free players get 5), Old Tam
  pays double, death takes half, faster healing, Alchemy, Emberforged tools,
  Ember Sanctum, and a welcome package (2,500 gold, 10 Cooked Salmon,
  5 Minor Tonics, 10 Herbs). Expired members keep everything but can't use
  member items/skills/area at all, and the Sanctum sends them home.
- **Chat** — World / Trade / Help channels at the bottom of the screen.
- **Server-authoritative** — timers resolve on server time, including queued
  actions finished while offline. The browser can't cheat the clock.

## Run it on your own computer

Needs Node.js 22 or newer (https://nodejs.org). No database setup locally —
it uses a local SQLite file automatically.

```
cd emberfall-website
npm install
npm start
```

Open http://localhost:3000 and sign up with **jasonknisley0@gmail.com**
(or set `OWNER_EMAIL` first) so you get the Owner panel.

Run the smoke test (boots a throwaway server and plays the core loop):

```
npm test
```

## Put it online free (Render)

Free web address like `emberfall.onrender.com`, free Postgres database.
You need two free accounts, both yours: GitHub (holds the code) and Render
(runs it). Nothing here costs money and no card is required for the free tier.

1. **GitHub** — sign up at https://github.com, create a new repository named
   `emberfall` (private is fine), and upload this whole folder to it
   (GitHub's "uploading an existing file" link works; skip `node_modules`
   and any `emberfall.db` file — the included `.gitignore` already excludes
   them if you use git).
2. **Render** — sign up at https://render.com with "Sign in with GitHub"
   and approve access to the `emberfall` repo.
3. In Render, click **New + → Blueprint**, pick the `emberfall` repo.
   Render reads `render.yaml` in this folder and sets up the free web
   service + free Postgres for you. Click **Apply**.
4. Wait a few minutes for the first deploy, then open the URL Render shows
   (something like `https://emberfall.onrender.com` — if the name is taken
   Render adds a suffix; you can rename the service in its settings).
5. **Sign up first with jasonknisley0@gmail.com** so you're flagged owner.
   Then open the **Owner** link in the game and paste your payment link
   (Ko-fi / PayPal / Patreon) and price. Friends sign up at the same URL,
   pay you through that link, and you turn their membership on from the
   Owner panel.

To change the owner email later: Render dashboard → the web service →
Environment → edit `OWNER_EMAIL`.

### Free-tier limits, honestly

- The free web service **sleeps after ~15 minutes** with no visitors; the
  next visit takes about a minute to wake up. Fine for friends testing;
  annoying for a public launch. Render's cheapest paid tier removes sleep.
- Render's **free Postgres expires 30 days after creation** (check current
  terms on their pricing page — this has changed before). Before it expires,
  either upgrade the database (their cheapest is a few dollars a month) or
  move hosts. **Don't let it lapse with real players' characters in it.**
  Export a backup from the Render dashboard before day 30 either way.
- 750 free instance hours/month, which is plenty for one small game.

When you're ready to charge properly, the path is: own domain (~$10–15/yr,
point it at Render), paid database so nothing expires, and Stripe for
automatic membership activation instead of turning it on by hand.

## Configuration (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port to listen on (Render sets this). |
| `DATABASE_URL` | unset | Postgres connection string. Unset = local SQLite file. |
| `OWNER_EMAIL` | `jasonknisley0@gmail.com` | This account gets the Owner panel. |
| `SQLITE_PATH` | `./emberfall.db` | Local database file location. |
| `TIMER_SCALE` | `1` | Dev/testing only (e.g. `0.01` = 100x faster timers). **Never set in production.** |

## Files

- `server.js` — game server + API (no framework).
- `game-data.js` — towns, skills, tools, items, spots, level curve, Mastery tiers.
- `store.js` — data layer: Postgres when `DATABASE_URL` is set, else SQLite.
- `public/index.html` — the whole front end (text links, center scene + timer,
  click-an-item popup, chat at the bottom).
- `render.yaml` — one-click free deploy config for Render.
- `test.js` — end-to-end smoke test (`npm test`), 35 checks.

## Deferred / next steps

- Real payment checkout (Stripe) with automatic membership on/off — for now
  it's an external payment link + owner flips the switch, as designed.
- Quests, clans, PvP, player shops that sell while offline (simple player
  listings are in; full shops are not), houses/farmland building.
- Password reset by email (needs an email service) — for now, the owner can
  see player emails in the Owner panel but can't reset passwords yet.
- The Postgres path (`store.js`) follows the same interface as the tested
  SQLite path but wasn't run against a live Postgres on the build machine;
  first Render deploy is its first live run. If anything errors there, the
  Render log will show it and it's a small fix.
