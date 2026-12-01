# Local development and testing

`npm run dev:full` runs the whole service on one machine: the app, the API, a local Postgres (PGlite), and fixture feeds. Paths below are relative to `http://localhost:5173`.

## Quick reference

| I want to | Do this |
|---|---|
| Start everything | `npm run dev:full`, then open `http://localhost:5173` |
| Sign in quickly | Open `/api/dev/sign-in?user=alice` (any name is a separate user) |
| Sign in and save with GitHub | One-time setup in [GitHub sign-in](#github-sign-in) |
| Browse the database | `npm run db:studio` in a second terminal → open https://local.drizzle.studio |
| Read the logs | The `dev:full` terminal, or `.trendly/logs/server.log` |
| See index health | `/api/dev/status` |
| Re-fetch every feed now | `/api/dev/refresh` |
| Start over | Stop the server, then `npm run dev:reset` (deletes `.trendly/`) |
| Run the tests | `npm test`; `npm run build` typechecks |

## Run

1. `npm ci` (Node 22.12+; use `npm.cmd` in PowerShell if needed).
2. `npm run dev:full`. The startup log lists the database URL, log file, dev links, and GitHub sign-in status.
3. Open `http://localhost:5173`.

Set `TRENDLY_DEV_PORT` if 5173 is taken (GitHub sign-in then needs a matching callback URL).

## Sign in

**Dev sign-in.** Open `/api/dev/sign-in?user=<name>`. No setup; local only.

### GitHub sign-in

One-time setup. A GitHub App provides sign-in and lets Trendly save to the repositories you choose.

**1. Register the app** at [github.com/settings/apps/new](https://github.com/settings/apps/new) (profile menu → **Settings** → **Developer settings** → **GitHub Apps** → **New GitHub App**).

| Field | Value |
|---|---|
| GitHub App name | Any unique name, such as `trendly-local-<you>` |
| Homepage URL | `http://localhost:5173` |
| Callback URL | `http://localhost:5173/api/auth/callback/github` |
| Expire user authorization tokens | On |
| Request user authorization (OAuth) during installation | **Off** |
| Webhook → Active | Off |
| Repository permissions → Contents | Read and write |
| Account permissions → Email addresses | Read-only |
| Where can this GitHub App be installed? | Only on this account |

**2. Configure Trendly.** On the app's page, generate a client secret (shown once). Copy `.env.example` to `.env` if needed, then set:

```
GITHUB_CLIENT_ID=<client ID, not the App ID>
GITHUB_CLIENT_SECRET=<client secret>
GITHUB_APP_SLUG=<last part of github.com/apps/...>
```

**3. Sign in.** Restart `npm run dev:full`; the log shows `GitHub login: enabled`. Select the log-in arrow at the right of the navbar. If you were already signed in, sign out first.

**4. Grant a repository.** Open a public repository branch and save a change. The first save offers **Grant access on GitHub**; choose the repository there, then save again. Try this on a throwaway repository first.

| Problem | Cause |
|---|---|
| No sign-in button | Client ID or secret is missing, the server was not restarted, or you are signed in |
| `state_not_found` | The callback was opened directly, or **Request user authorization during installation** is on |
| `email_not_found` | The **Email addresses** permission is missing |
| `redirect_uri` error on GitHub | The callback URL does not match `TRENDLY_DEV_PORT` |
| The save dialog asks for a token | `GITHUB_APP_SLUG` is unset, or you are signed out or using dev sign-in |
| **Grant access** keeps appearing | The app lacks **Contents** write, the repository is not selected, or you cannot push to it |
| **Sign in with GitHub** when saving | The GitHub session expired, or `BETTER_AUTH_SECRET` changed |

Production uses its own app; see the [README](README.md#run-the-trendly-service).

## Inspect

### Database

The database is served as Postgres while `npm run dev:full` runs. Start the server first.

| Tool | How |
|---|---|
| Drizzle Studio | `npm run db:studio` → https://local.drizzle.studio |
| Any SQL client (psql, DBeaver, VS Code) | `postgresql://postgres:postgres@127.0.0.1:5433/postgres` |

| Table | Holds |
|---|---|
| `user`, `account`, `session` | Accounts, GitHub links and encrypted tokens, sign-in sessions |
| `verification` | Short-lived OAuth state |
| `sources` | One row per feed URL with fetch time and error |
| `items`, `item_links` | Feed entries and their outbound links (replies, reposts) |
| `subscriptions`, `recommendations` | Per-user subscriptions; blogroll recommendations |
| `actions` | Per-user read, bookmark, and like |

Data lives in `.trendly/pglite`. `ECONNREFUSED 127.0.0.1:5433` means `dev:full` is not running. Set `TRENDLY_DB_PORT` to change the port.

### Logs

Each line has a time, a request tag (`#12`), a category, and a message. Lines with the same tag belong to one API request.

```
15:40:52.505  #2 http  -> GET /api/auth/callback/github?code=[hidden]&state=[hidden]
15:40:52.990  #2 fetch POST https://github.com/login/oauth/access_token 200 480ms
15:40:53.120  #2 sql   insert into "session" ...
15:40:53.140  #2 http  <- 302 635ms user=...
```

| Category | Shows |
|---|---|
| `http` | API requests in and out, with status, time, and user |
| `sql` | Every query; long parameters are shortened and account, session, and verification values are hidden |
| `fetch` | Server-side outbound calls: feeds, GitHub OAuth |
| `auth` | Better Auth events and errors |

- Choose categories with `TRENDLY_LOG=http,fetch` (default `all`). The file is `TRENDLY_LOG_FILE` (default `.trendly/logs/server.log`).
- Browser calls (GitHub repository reads and writes) are in the browser's devtools **Network** tab.

### API views

| To see | Open |
|---|---|
| Every source with counts, plus user and action totals | `/api/dev/status` |
| Signed-in user | `/api/auth/get-session` |
| Your subscriptions; recommended feeds | `/api/subscriptions`, `/api/recommendations` |
| Your actions; saved entries | `/api/actions`, `/api/saved?kind=bookmark` |
| Indexed search | `/api/search?q=comet&scope=all` |

## Fixture feeds

`server/fixtures/` is copied to `.trendly/fixtures/` on first start. Edit the copy, then open `/api/dev/refresh`.

| File | Role |
|---|---|
| `site/feed.json` | mndsite-style JSON Feed: two posts, tags, one `external_url`, a blogroll link |
| `site/feeds.opml` | The site's recommended feeds, listing the friend feed |
| `friend/rss.xml` | A second site whose post links to the site's comet post (a reply) |

Real feeds work too, such as `https://feeds.npr.org/510289/podcast.xml` or `https://github.blog/feed/`.

## Walkthrough

Run in order after `npm run dev:reset`.

| # | Check | Action | Expected |
|---|---|---|---|
| 1 | Service | Open `/api/health` and `/api/dev/status` | `ok: true`; empty totals |
| 2 | Accounts | Sign in (dev or GitHub) | Sign-out icon; `user` and `session` rows in Studio |
| 3 | Publishing | Copy `example-workspace` elsewhere, add `rss:` / `site_url: http://localhost:5173/api/dev/fixtures/site/` to its `mndsite.yaml`, open it with **Open folder** | Sidebar shows **Feed indexed**; status lists Fixture Site with two items |
| 4 | Recommendations | Subscribe to Fixture Site in **Subscriptions** | Fixture Friend shows "Recommended by Fixture Site" |
| 5 | Fetching | Open `/api/dev/refresh` | Fixture Friend has one item; `links` above zero |
| 6 | Search | Signed in, search `comet` in **External feeds**; then open `/api/search?q=comet&scope=all` | The subscribed site's comet post; then both comet posts with excerpts |
| 7 | Reader actions | Open an entry, bookmark and like it | `/api/actions` lists the entry |
| 8 | Saved views | **Show entries** → **Bookmarks** | The bookmarked entry |
| 9 | Retention | Empty `items` in `.trendly/fixtures/site/feed.json`, open `/api/dev/refresh` | Bookmarked and linked posts stay as `retained`; others are removed |
| 10 | Proxy | `/api/feed?url=<encoded friend feed URL>` | The RSS body; unindexed URLs return 403 |
| 11 | Cron | `curl.exe -H "Authorization: Bearer dev" http://localhost:5173/api/cron/refresh` | `refreshed` and `pruned` counts; 403 without the header |
| 12 | Pruning | Unsubscribe from everything, open `/api/dev/refresh` | Published and recommended sources stay; others are removed |
| 13 | Multiple users | Sign in as `bob` in another browser profile, bookmark an item | Signals count both users; actions stay private |
| 14 | Signed out | Sign out | `feeds.yaml` loads in the browser; read state stays in local storage |

## Automated tests

`npm test` runs `src/reader.test.ts` and `server/index.test.ts` against in-memory PGlite with fixture fetchers and no network. They cover parsing, indexing, search, reader actions, and API gating.

## Local vs. production

| Production | Local stand-in |
|---|---|
| Vercel static app | Vite on `:5173`, proxying `/api` |
| Vercel function (`api/index.ts`) | The same Hono app (`server/app.ts`) on a private port |
| Neon Postgres | PGlite served as Postgres on `:5433`, same `pg` driver, migrated on start |
| Vercel Cron (daily) | `/api/dev/refresh`, or `/api/cron/refresh` with `Authorization: Bearer dev` |
| Deployed mndsite feeds | Fixture feeds at `/api/dev/fixtures/` |

- `/api/dev/*` routes exist only under `dev:full`, never on Vercel. The fetcher allows `localhost` feeds locally for the fixtures.
- A `DATABASE_URL` in `.env` (such as a Neon branch) replaces the local database and is migrated on start.
- Not covered locally: Vercel packaging and routing, the scheduled cron run, HTTPS cookies, and the fetcher's private-address block.
