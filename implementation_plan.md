# Trendly implementation plan

Build Trendly as a lightweight host-site workspace and feed reader with a Pages CMS–style interface. The open repository supplies the host site's Markdown posts, drafts, media, and YAML configuration. Editing happens in an external editor or agent. Trendly commits publication changes on a GitHub branch, and the repository's existing Git and mndsite workflow handles deployment.

The initial explorer, standalone mndsite feed and RSS export, and Trendly preview are implemented. The two apps build independently using matching copies of the portable feed view. Section 5 covers additional feed formats. Sections 6 and 8 add a hosted feed index with accounts, subscriptions, and reading signals. Section 7 plans a shared publication workflow for Markdown posts that stay at their original paths. Section 9 opens the index to any published site and adds mndsearch, a global search that mndsite sites can toggle.

## 1. Replace the authoring shell with a repository explorer

- Reuse the Pages CMS sidebar, header, list patterns, and styling where they can be adapted without its server runtime. Keep React, TypeScript, and Vite. Use a small shell with **Posts**, **Feeds**, and **Subscriptions**. Bring forward Trendly's Markdown, YAML, and source-card code where useful.
- Retire the editor, mutation paths, conflict handling, suggestion writes, and Firefox write launcher as the reader takes over. Keep the prototype fixtures useful during the transition. Avoid adding an app database or a dependency on the Pages CMS authentication stack.
- Put local folder selection and remote GitHub access behind a single read interface that lists paths, opens text, and resolves media. Start with public GitHub repositories, resolving a branch or tag to a commit for consistent reads. Handle private content through local checkouts initially.
- Read `mndsite.yaml` for the content directory, asset conventions, and supported field mappings. Parse one root `feeds.yaml` for external subscriptions. Keep publisher and citation metadata in Markdown frontmatter. Add repository, branch, or folder diagnostics where they help explain missing content.
- Normalize host posts and their metadata in memory and provide basic search and filters. Start with a readable post list and detail view to establish the navigation before adding RSS and preview parity.

**Exit check.** Open the same fixture from a Firefox-selected local checkout and a public GitHub revision. Confirm that both show the same posts, citation details, paths, and search results.

## 2. Add a reusable expandable feed to mndsite

- Start from mndsite's existing listing cards, excerpt logic, and Markdown rendering. Add an opt-in feed view that can be used by any mndsite content repository. Collapsed rows show a media-type icon, title, source, and date. Open one row at a time to see its summary and metadata above the full post and source cards, with a permanent post link for published entries.
- Use the configured frontmatter description as the summary when available and fall back to the generated excerpt. Keep sorting, asset resolution, and keyboard interaction consistent. Exercise site base paths and the existing article URLs.
- Separate feed rendering from repository loading and Next.js routing. Define a portable entry shape and a presentation component with styles that work in both mndsite and Trendly. Pass through resolved links and media. Keep Next.js routing and build-time data in mndsite's adapter, and keep repo selection and draft awareness in Trendly's adapter.
- Extend mndsite's existing standalone build and watch workflows as needed. Generate feed data from the site content tree, which already supplies the regular article pages. Keep the feature generic and usable without installing Trendly. Reuse mndsite's existing publishing workflow and pinned builder version in consumer repositories.
- mndsite's initial RSS implementation uses `rss.site_url` to enable a static `rss.xml`, a subscribe link, and feed autodiscovery. It emits titles, summaries, publication dates, and permanent post URLs as item IDs. When the expandable HTML feed lands, use the same published post selection and summary fallback for both outputs.

**Exit check.** Build a plain mndsite site with the optional feed and publish it independently. Expand posts with an image, video, or podcast source and verify their summaries, media, and permanent links. Subscribe to its RSS feed and confirm that editing a post keeps the same item ID.

## 3. Bring the same feed into Trendly's working preview

- Mount the shared feed view inside Trendly. Use working-tree files for local preview and the selected commit for remote browsing. Show which folder or repository revision is open so the user can tell what they are reviewing.
- Show posts with `status: draft` in Posts and Site feed. Keep draft bodies out of the generated site and its feed data.
- A live local checkout uses the browser's directory handle to check for Markdown, YAML, and asset changes while the tab is visible. It checks again when the tab becomes visible and keeps the last loaded snapshot if a scan fails during an edit. Browsers that import a folder snapshot can reload it with **Reopen folder**. mndsite's development watcher can remain independent.
- Give Herder and other agents the repository layout and frontmatter conventions. An author or agent can create, edit, and promote posts through normal file operations and Git. Consider MCP only if a concrete workflow needs a notification beyond refresh or watch.
- Publish and unpublish by editing the post's frontmatter status in place (section 7). Check the expected branch head before writing and let the existing push workflow deploy the commit.
- Use the Site feed switches to change preview publication states immediately in the open workspace session. Offer an optional save that writes the pending status edits to the posts. mndsite skips drafts during ingestion, so they stay available in Trendly and are omitted from the public build.
- Use the same post filters and counts in Posts and Site feed. Show drafts by default in the working feed. Save feed settings through their controls. Offer YAML review as an optional preview for configuration changes.

**Exit check.** Use one repository fixture containing published content and a draft. Compare the published post in both views. Edit the draft with an external tool, refresh or watch it update, then check the public build for the absence of the draft and its assets.

## 4. Add RSS and Atom subscriptions

- Load RSS and Atom at runtime from `feeds.yaml`. Fetch directly in the browser where allowed. Support an optional operator-configured proxy for feeds that block browser reads. Keep working feeds and repository posts visible if one source fails.
- Classify host posts and external entries with the same media chips. Support date sorting and filtering by media and tags. The initial Subscriptions page groups subscriptions and recurring post publishers by name and shows separate published post and feed entry counts.
- Add, edit, or remove subscriptions in Subscriptions. Save changes through the settings controls and reload the subscription data after writing.
- Start with in-memory results, refresh controls, and error states per feed. Add IndexedDB only if repeat loading or offline reading warrants it.

**Exit check.** Load one directly accessible feed and one feed blocked by CORS. Verify that repository views remain usable and that a configured proxy can retrieve the blocked feed.

## 5. Refine Subscriptions and expand feed format support

- **Implemented.** Subscriptions lists subscriptions in `feeds.yaml`, recognized feed URLs from post citations, and the host site's configured RSS URL. Feed URLs identify subscriptions, even when publishers or display names match. The toolbar filters by format or subscription status and can sort by feed entry count. Publisher and citation metadata stays on post cards and in post filters.
- **Implemented.** The open repository supplies **Posts** and **Site feed**. Subscribe to a site built with mndsite by adding its deployed `feed.json` (or `rss.xml`) URL to `feeds.yaml`. Subscriptions offers the host site's JSON Feed as a subscription when `rss.site_url` is set.
- **Implemented.** Detect JSON Feed 1 and 1.1 from the response and normalize entries, tags, dates, and attachments into the existing reader. RSS and Atom use the same fetch and proxy flow, with errors reported per subscription.

**Exit check.** Open a host repository with posts that cite both ordinary links and supported feed URLs. Verify that **Subscriptions** shows the feed URLs and that the citations still appear on post cards. Subscribe to a deployed mndsite `rss.xml` and read its published entries in **External feeds**. Verify that RSS, Atom, and the first additional format can be read together and that a failed subscription leaves the other feeds available.

## 6. Build the feed index and accounts

Implemented and verified locally; the deployed check on Vercel and Neon is in progress. The hosted index replaces the SQLite prototype.

| Status | Scope |
|---|---|
| Verified locally | Every bullet below, through `npm test`, the [local testing](testing.md) walkthrough with fixture feeds, and browser runs signed in and out |
| Not verifiable locally | Vercel function packaging and routing, Neon connections, scheduled cron, production cookies, and real GitHub sign-in without a local OAuth app |
| Local-only tooling | `/api/dev/*` sign-in, status, refresh, and fixture routes, enabled only by `npm run dev:full` |

- **Implemented. Sources.** When a signed-in user opens a repository with `rss.site_url`, Trendly publishes the site's `feed.json` through `POST /api/sources`. Subscriptions register feeds the same way. The index stores one source per feed URL with its linking user and fetch state, and reads published feeds only, not repository internals.
- **Implemented. Published feeds.** mndsite writes `feed.json` (JSON Feed 1.1) beside `rss.xml` with post bodies, tags, the first cited source as `external_url`, and media attachments. A new feed URL must parse before it enters the index.
- **Implemented. Subscriptions.** Each signed-in user keeps their own list of subscribed sources and can add or remove entries. **My subscriptions** drives **External feeds** and **Subscriptions**; the repository's `feeds.yaml` stays editable as its own list. Signed out, Trendly reads `feeds.yaml` as before.
- **Implemented. Recommended feeds.** A repository's recommended feeds are the subscriptions in its `feeds.yaml`. mndsite publishes them as `feeds.opml` and links the blogroll from both feeds. Subscriptions lists unsubscribed feeds recommended by the user's subscriptions, with the recommending sources.
- **Implemented. Items.** Store the current entries of each feed in Trendly's `FeedEntry` shape, keyed by feed URL and entry ID. Remove an item when it leaves its feed unless it is bookmarked, liked, or linked from another source. Items that roll off unsaved are no longer searchable.
- **Implemented. Pruning.** Remove a source once it is unpublished and has no subscribers, no recommendation links, and no retained items. Published repository feeds stay indexed.
- **Implemented. Fetching.** One server-side fetcher serves scheduled refreshes, on-demand refreshes, and the `/api/feed` proxy for indexed feeds. It rejects non-public addresses, validates each redirect, sets timeouts and size limits, and uses conditional requests. Each user can link up to 25 new feeds a day.
- **Implemented. Search.** Postgres full-text search with Trendly's tag, media, and date filters. Signed-in users search their subscriptions by default. **All indexed feeds** searches every source, works signed out, and ranks by text match and aggregate signals. In-browser search remains the default when signed out and the fallback without the service.
- **Implemented. Accounts.** Better Auth with GitHub sign-in, stored in the same database. GitHub repository writes keep their separate token path.
- **Implemented. Stack.** Drizzle with Neon Postgres when deployed and PGlite locally. One Hono app serves the Vercel function under `api/` and the local `npm run dev:full` server, without Docker. Vercel Cron triggers a daily refresh and prune; Trendly also refreshes a user's subscriptions on **Refresh feeds**. Fall back to Supabase if this stack proves insufficient.
- **Next.**
  - Add Google and Facebook sign-in as Better Auth providers.
  - Include tags in the full-text index; tag words currently match only through the tag filter.
  - Resolve and pin feed host addresses per request so the private-address check cannot be bypassed by DNS rebinding.
  - Let a publisher unpublish a repository feed; published feeds are never pruned today.
  - Support sign-in on Vercel preview deployments, which need their own auth URL and callback.
  - Consider a scheduler beyond the Hobby plan's daily cron if feeds need fresher indexing.

**Exit check.** Run locally ([local testing](testing.md)) and on Vercel. Sign in, link a deployed mndsite repository's feed and Planet Money, and find items from both in search. Add a feed from a source's recommended list. Bookmark an item, remove it from its feed, and confirm the bookmark still opens. Confirm External mode works signed out.

## 7. Publish Markdown in place with Trendly and mndsite

**Implemented.** mndsite's rules: folders are the site structure, frontmatter holds facts about one page, and `status: draft` unpublishes a page. Publication needs no config map, route override, or file move.

- **Publish.** Trendly removes `status: draft` and adds today's `date` when the post has none. **Unpublish** sets `status: draft`. The source path, route, and RSS item ID never change.
- **Save.** Site feed batches status edits with any feed settings change. A local folder writes the files in place. A GitHub branch receives one commit against the expected head; through the service, the server reads each post at that head and applies only the status and date edit.
- **Keys.** Status and date keys follow `frontmatter.facets.status.key` and `frontmatter.date` in `mndsite.yaml`.
- **Open: sync the vendored feed.** `src/feed/Feed.jsx` and `feed.css` lag mndsite's `components/feed/`, which split the card into `FeedCard.jsx`. `card-meta.mjs` already matches.

**Exit check.** Start with a dated post marked `status: draft`. Build with mndsite and confirm it is absent. Publish it in Trendly, rebuild, and verify the page, Feed, and RSS. Unpublish and republish, then confirm the same URL and RSS item ID. A stale GitHub branch produces a recoverable save conflict.

## 8. Track reading, bookmarks, and signals

- **Implemented.** Record per-user read, bookmark, and like actions keyed by user and item. Keep individual actions private and use only aggregate counts for ranking.
- **Implemented.** Detect replies and reposts from indexed posts that link to another indexed item. Cited sources count as reposts and links in the body count as replies. Signals from the same source are ignored.
- **Implemented.** Rank search by aggregate bookmarks, likes, replies, and reposts per item and subscribers per source. Rank recommended feeds by recommending sources and subscribers.
- **Implemented.** Opening an entry marks it read. **Show entries** offers **Unread**, and signed-in readers get **Bookmarks** and **Likes** views that include entries no longer in their feeds. Signed-out readers keep read state in the browser.

## 9. Open the network and add mndsearch

A loosely coupled publishing network. Each site stays static and self-hosted on any platform. A small Trendly service indexes published feeds and holds private user state. mndsearch is the service's global search, kept in this project while convenient.

| Layer | Holds | Source of truth |
|---|---|---|
| Site | Posts, `feeds.yaml`, config | Site repository |
| Published files | Feed, blogroll, `index.json` | Built from the repository; any static host |
| Index | Sources, items, link graph, search | Cache, rebuilt by crawling published files |
| User state | Accounts, subscriptions, read, bookmarks, likes | Service database (only data needing backup) |

- **Participation contract.** A public site with a feed (JSON Feed 1.1, RSS, or Atom) discovered by `<link rel="alternate">`. mndsite meets it when `rss.site_url` is set. Optional: a blogroll in the feed (RSS `<source:blogroll>`, JSON Feed `_source.blogroll`), `_mndsite.index` pointing to `index.json`, and a ping or WebSub hub on deploy. External RSS, Atom, and social feeds are generic sources that posts can quote, repost, or reply to.
- **Registration.** Register a source by site or feed URL; no repository or GitHub account required. Opening a repository in Trendly remains one way to register. The GitHub repository becomes one authoring adapter alongside local folders.
- **Accounts.** Add Google and other Better Auth providers so sign-in does not depend on GitHub.
- **Refresh on open.** Opening the reader refreshes the user's subscriptions older than a staleness window (about 15 minutes) with conditional requests. Pings and WebSub update a source immediately; the daily cron remains a fallback.
- **Sync.** Signed-in read state, bookmarks, and likes follow the user across devices, and the reader resumes where they left off.
- **Signals.** Actions stay private. Aggregate counts rank search and recommendations and are shown only at three or more. A public endorsement is a post that quotes or reposts the item.
- **mndsearch, phase 1.** Global search covers published posts and feed items already in the index. The endpoint answers `GET ?q=` with a JSON result shape defined in mndsite's spec; Trendly is one implementer.
- **mndsearch, phase 2.** Full-site search from a versioned `index.json` export: `{ version, site: { title, url, feed }, pages: [{ url, title, desc, date, tags, text, sections: [{ id, title, text }] }] }`. mndsite builds it from the same data as its own search and links it from `_mndsite.index`; its internal `site-meta.json` and `search-index.json` stay private to mndsite.
- **mndsite search component.** Configured by an optional `search.global: <url>`.
  - Without the setting, or when the service is unreachable, site search works as it does today.
  - Search defaults to local. A distinctive toggle icon sits at the far right of the search bar whenever global search is available and lights with the accent color when global is on.
  - Local results carry a subtle note that global search exists. Selecting it enables the toggle and outlines it with a short prompt explaining the mode.
  - The chosen mode is remembered. Iterate on the note and prompt until they are unobtrusive.

**Exit check.** Register a deployed mndsite site and an external RSS feed by URL without GitHub. Sign in with a non-GitHub provider, read items on one device, and resume on another. Publish a post, ping the service, and find it through mndsearch from a second mndsite site's global toggle. Stop the service and confirm the site's local search still works and the toggle degrades quietly.

## Later

Consider an **Updated** tag and filter for posts with a substantive revision after first publication. An updated post could show its last revision date and keep its original publication date, permalink, and RSS item ID. A published post could also show a pending revision while readers continue to see the last published version. **Archived** can coexist with revision status. Apply revision labels only when revision metadata is available.

Revisit authenticated remote repositories, richer feed filtering, offline caching, and automatic refresh after the read path and standalone publishing work well. Semantic search and social integrations remain deferred.
