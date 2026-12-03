# Trendly

Trendly is a browser-first workspace for previewing a site's Git-managed posts and reading subscribed feeds. Open a local checkout or a public GitHub repository to load the host site's configuration, Markdown posts, drafts, and media. External editors and agents such as Herder edit the files. Trendly can commit publish and unpublish moves on a GitHub branch, where the repository's existing publishing workflow deploys the public site.

## Explore a repository

- **Browse the host site.** Use **Posts** and **Site feed** to work with the content from the open repository. Local and remote inputs produce the same in-memory view.
- **Preview the published feed.** A compact list shows each post's media type, title, source, and date. Open one post at a time to see its summary, metadata, full Markdown, and rich media across the column. Trendly's local preview can also show clearly marked drafts and reload after an editor or agent changes the files.
- **Read external feeds.** Browse combined or individual RSS, Atom, and JSON Feed subscriptions in **External feeds**. Use **Subscriptions** to manage them. Direct browser fetch is the default, with an optional proxy for feeds that block browser reads.
- **Sign in for a personal reader.** With the Trendly service, sign in with GitHub to keep your own subscriptions, bookmarks, likes, and read state, search indexed feeds, and see feeds recommended by the sites you follow. Opening a repository publishes its site feed to the index.
- **Manage feed configuration.** Save site feed options and subscriptions directly in Trendly, with optional YAML review.

## Repository and publishing

The host repository stores the site's posts and configuration. In `mndsite.yaml`, `content` defines the site tree, `feed.include` selects dated Markdown files or directories relative to that tree, and `feed.path` sets the public Feed URL. Trendly previews that selection in **Site feed**, and MndSite uses it for Feed and RSS. `feeds.yaml` stores external subscriptions. Post frontmatter stores publisher and citation details for the post cards and filters.

mndsite can build a public site from the host repository and publish `rss.xml` and `feed.json` when `rss.site_url` is set in `mndsite.yaml`. It also publishes the repository's `feeds.yaml` subscriptions as a `feeds.opml` blogroll of recommended feeds. To read that site's published posts in **External feeds**, subscribe to the deployed `feed.json` URL. Trendly and mndsite share the post card layout and can run independently. [mndsite](https://github.com/kotulc/mndsite)

Posts stay where they will be published. A post with `status: draft` in its frontmatter is a draft, and mndsite leaves it out of the public site and feeds. Use the **Site feed** switches to preview publication states in Trendly, then select **Save changes** to write them to the posts: publishing removes `status: draft` and adds today's `date` if the post has none, and unpublishing sets `status: draft`. The file and its URL never change. The [user guide](user_guide.md) covers writing changes and deployment.

## Run locally

Use Node.js 22.12 or later, install dependencies with `npm ci`, and start with `npm run dev`. On Windows PowerShell, use `npm.cmd` in place of `npm` if needed. The app opens the bundled [example repository](example-workspace). Select its title, **Field Notes**, in the sidebar to open **Repository settings** and choose a local checkout or GitHub repository.

Keep **Open folder** pointed at the same checkout your editor or agent uses. When the browser grants a directory handle, Trendly checks for changes about every two seconds while the tab is visible and refreshes when you return to it. Saved working-tree edits appear without a Git commit. Firefox's folder import is a read-only snapshot. Select **Reopen folder** after editing files.

The static build is available with `npm run build`. See the [user guide](user_guide.md) for remote browsing and GitHub writes, and the [implementation plan](implementation_plan.md) for the architecture and remaining work.

## Run the Trendly service

The optional service adds accounts, the feed index, indexed search, and the feed proxy. One [Hono](https://hono.dev) app in `server/` runs as a Vercel function in production and beside Vite locally. Drizzle stores data in Neon Postgres when deployed and in embedded PGlite locally, so no Docker is needed.

**Local development.** Run `npm run dev:full` and open `http://localhost:5173`. It runs the API beside Vite with a local database, local-only sign-in (`/api/dev/sign-in?user=alice`), an index status view (`/api/dev/status`), and fixture feeds, so no accounts or deployment are needed. See [local testing](testing.md) for the step-by-step checks and [GitHub sign-in setup](testing.md#github-sign-in). Run `npm test` for the automated tests.

**Deploy to Vercel (Hobby plan)**

1. Import the repository into Vercel. `vercel.json` sets the Vite build, the `/api` function, and a daily cron.
2. Add Neon from the Vercel Marketplace, which sets `DATABASE_URL`. Use the pooled connection string.
3. Set `BETTER_AUTH_URL` to the production URL, `BETTER_AUTH_SECRET` to a random value (`openssl rand -base64 32`), `CRON_SECRET` to another random value, and the three GitHub App values. Register a separate GitHub App for production ([setup steps](testing.md#github-sign-in)) with the production homepage URL and the callback `<production URL>/api/auth/callback/github`. Choose **Any account** if other people will save with it. Keep `BETTER_AUTH_SECRET` stable: it encrypts stored GitHub tokens, so changing it requires everyone to sign in again.
4. Deploy. The build runs `npm run db:migrate` against `DATABASE_URL`. Sign-in works on the production URL; preview URLs need their own `BETTER_AUTH_URL` and callback.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection; unset uses local PGlite |
| `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` | Public app origin and session signing secret |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub App credentials for sign-in |
| `GITHUB_APP_SLUG` | GitHub App URL name; enables saving to GitHub without a pasted token |
| `CRON_SECRET` | Bearer token Vercel Cron sends to `/api/cron/refresh` |
| `TRENDLY_DEV_PORT`, `TRENDLY_PGLITE_DIR` | Local port and database directory (development only) |

Schema changes go in `server/schema.ts`; run `npm run db:generate` to write a migration to `drizzle/`. Local data resets with `npm run dev:reset`.

**API.** `GET /api/search` takes `q`, `scope` (`subscriptions` or `all`), and optional `tag`, `media`, `from`, and `to`. Signed-in routes manage `/api/subscriptions`, `/api/recommendations`, `/api/actions`, and `/api/saved`. `POST /api/commits` saves a config file, or post status edits with an optional `mndsite.yaml` change, on GitHub. `POST /api/sources` publishes a feed, and `GET /api/feed?url=` proxies indexed feeds.

## External subscriptions

Signed out, Trendly reads subscriptions from the repository's `feeds.yaml`, listing names and URLs under `feeds`. Signed in, **My subscriptions** is your account's list, and the repository's `feeds.yaml` remains available from the list menu in **Subscriptions**. With no account subscriptions, **External feeds** offers to import them from `feeds.yaml`. If some sources block browser reads, set a **Feed proxy URL** in **Subscription settings**. The saved `proxy_url` should point to a trusted service that accepts the feed URL as a `url` query parameter. Trendly tries the original feed first, and signed-in readers use the Trendly service's `/api/feed` proxy for their subscriptions.

When running `npm run dev`, Trendly can read NPR podcast feeds such as Planet Money through a same-origin development route. Keep the original NPR URL in `feeds.yaml`.

**Subscriptions** lists configured subscriptions, recognized feeds from post citations, and the host site's JSON Feed when `rss.site_url` is configured. Signed in, it also lists the repository's `feeds.yaml` entries and feeds recommended by your subscriptions. Trendly detects RSS, Atom, and JSON Feed from the fetched content. [Implementation plan](implementation_plan.md#6-build-the-feed-index-and-accounts)

## Post cards

Use `description` for the card excerpt and `site` for a publication label. The first source determines the media icon from its type or URL. Status, categories, and tags appear as chips. Add other fields under `frontmatter.facets` in `mndsite.yaml`. Trendly also uses the configured tags and status for the Posts filters.

In Markdown, use standard image syntax and give a YouTube, Vimeo, or direct audio or video link the title `"embed"` to show a player when the card expands. Source metadata also accepts `audio_url` and `video_url` for direct media files. Set `placement: inline` on the corresponding source entry when the body already contains the player.

In **External feeds**, open an entry to mark it read. Signed-in readers can bookmark and like entries and use **Show entries** for **Unread**, **Bookmarks**, and **Likes**. Expanded feed cards show images and native audio and video from feed content, including RSS and Atom enclosures and JSON Feed attachments. They also recognize YouTube and Vimeo embeds. The feed must supply a media file, an image URL, or a supported embed. For feeds that publish excerpts, use **Open full post** to see media that appears only on the publisher's page.

The portable feed component, metadata helper, and stylesheet come from mndsite and are vendored in `src/feed/` so either project can build independently. `src/feed/media.mjs` holds the media classification shared with the server indexer. Keep those files in sync when changing the shared cards.
