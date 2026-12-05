/** Links feed sources, refreshes their items, links, and recommendations, and prunes unused sources. */
import { and, eq, gt, inArray, isNull, lt, notInArray, or, sql } from 'drizzle-orm'
import { entryMediaType } from '../src/feed/media.mjs'
import type { FeedEntry } from '../src/feed/Feed'
import { website } from '../src/repository.js'
import type { Db } from './db.js'
import { fetchFeed, type Fetcher } from './fetch.js'
import { discoverFeed, normalizeUrl, outboundLinks, parseOpml, parseSource } from './parse.js'
import { itemLinks, items, recommendations, sources } from './schema.js'


export type Source = typeof sources.$inferSelect

export class RequestError extends Error {
  constructor(message: string, readonly status: 400 | 401 | 403 | 404 | 409 | 429 | 502 = 400, readonly code?: string) {
    super(message)
  }
}

const maxBody = 50_000
const linksPerDay = 25
export const refreshAge = { cron: 60 * 60 * 1000, user: 15 * 60 * 1000, ping: 60 * 1000 }

// An item stays after leaving its feed while someone saved it or another source links to it.
const retained = sql`(
  EXISTS (SELECT 1 FROM actions a WHERE a.item_id = ${items.id} AND a.kind IN ('bookmark', 'like'))
  OR EXISTS (SELECT 1 FROM item_links l JOIN items o ON o.id = l.item_id
    WHERE l.url = ${items.url} AND o.source_id <> ${items.sourceId})
)`

function message(error: unknown) {
  return error instanceof Error ? error.message : 'The feed could not be read.'
}

function itemRow(sourceId: number, origin: string, entry: FeedEntry) {
  const { searchExcerpt: _excerpt, ...stored } = entry
  return {
    sourceId, entryId: entry.id, url: normalizeUrl(entry.href) ?? null, title: entry.title,
    summary: entry.summary, body: entry.body.slice(0, maxBody), date: entry.date ?? null, media: entryMediaType(entry),
    tags: entry.facets?.find(facet => facet.name === 'tags')?.values ?? [],
    entry: { ...stored, body: entry.body.slice(0, maxBody), origin }, inFeed: true, updatedAt: new Date(),
  }
}

// Upserts current entries, replaces their outbound links, and drops unretained entries that left the feed.
async function storeItems(db: Db, source: Source, title: string, entries: FeedEntry[]) {
  const links = await Promise.all(entries.map(outboundLinks))
  await db.transaction(async tx => {
    const ids: number[] = []
    for (const [index, entry] of entries.entries()) {
      const row = itemRow(source.id, title, entry)
      const { sourceId: _source, entryId: _entry, ...changes } = row
      const [{ id }] = await tx.insert(items).values(row)
        .onConflictDoUpdate({ target: items.entryId, set: changes }).returning({ id: items.id })
      ids.push(id)
      await tx.delete(itemLinks).where(eq(itemLinks.itemId, id))
      const outbound = [...links[index]].map(([url, kind]) => ({ itemId: id, url, kind }))
      if (outbound.length) await tx.insert(itemLinks).values(outbound)
    }
    const departed = and(eq(items.sourceId, source.id), ids.length ? notInArray(items.id, ids) : undefined)
    await tx.delete(items).where(and(departed, sql`NOT ${retained}`))
    await tx.update(items).set({ inFeed: false }).where(departed)
  })
}

// Replaces a source's recommendations with the feeds listed in its OPML blogroll.
async function storeRecommendations(db: Db, source: Source, blogroll: string | undefined, fetcher: Fetcher) {
  const feeds = []
  if (blogroll) {
    const download = await fetcher(blogroll)
    if (download.changed) feeds.push(...await parseOpml(download.body, blogroll))
  }
  const targets = feeds.flatMap(feed => {
    const url = website(feed.url)
    return url && url !== source.url ? [{ ...feed, url }] : []
  })
  await db.transaction(async tx => {
    if (targets.length) {
      await tx.insert(sources).values(targets.map(feed => ({ url: feed.url, title: feed.name })))
        .onConflictDoNothing({ target: sources.url })
    }
    const rows = targets.length ? await tx.select({ id: sources.id, url: sources.url }).from(sources)
      .where(inArray(sources.url, targets.map(feed => feed.url))) : []
    const ids = new Map(rows.map(row => [row.url, row.id]))
    await tx.delete(recommendations).where(eq(recommendations.sourceId, source.id))
    if (targets.length) {
      await tx.insert(recommendations).values(targets.map(feed => ({
        sourceId: source.id, targetId: ids.get(feed.url)!, name: feed.name,
      }))).onConflictDoNothing()
    }
  })
}

// Fetches one source and records either its new contents or the failure.
export async function refreshSource(db: Db, source: Source, fetcher: Fetcher = fetchFeed) {
  try {
    const download = await fetcher(source.url, { etag: source.etag, lastModified: source.lastModified })
    if (!download.changed) {
      await db.update(sources).set({ fetchedAt: new Date(), error: null }).where(eq(sources.id, source.id))
      return { ...source, fetchedAt: new Date(), error: null }
    }
    const parsed = await parseSource(download.body, source.url)
    await storeItems(db, source, parsed.title, parsed.entries)
    let error: string | null = null
    try { await storeRecommendations(db, source, parsed.blogroll, fetcher) }
    catch (failure) { error = `Recommended feeds unavailable: ${message(failure)}` }
    const [updated] = await db.update(sources).set({
      title: parsed.title, siteUrl: parsed.siteUrl ?? null, format: parsed.format, blogroll: parsed.blogroll ?? null,
      etag: download.etag ?? null, lastModified: download.lastModified ?? null, fetchedAt: new Date(), error,
    }).where(eq(sources.id, source.id)).returning()
    return updated
  } catch (failure) {
    const [updated] = await db.update(sources).set({ fetchedAt: new Date(), error: message(failure) })
      .where(eq(sources.id, source.id)).returning()
    return updated
  }
}

// Feed URL advertised by a site's page, or undefined when the page cannot be read or has none.
async function siteFeed(url: string, fetcher: Fetcher) {
  const download = await fetcher(url).catch(() => undefined)
  return download?.changed ? website(await discoverFeed(download.body, url)) : undefined
}

// Registers a site or feed URL, reading it first so only valid feeds enter the index; `publish` marks a site's own feed.
export async function linkSource(db: Db,
  input: { url?: unknown; userId: string; publish?: boolean; repoUrl?: unknown; discovered?: boolean },
  fetcher: Fetcher = fetchFeed) {
  const url = website(input.url)
  if (!url) throw new RequestError('Enter an absolute HTTP or HTTPS feed URL.')
  const repoUrl = input.repoUrl ? website(input.repoUrl) : undefined
  if (input.repoUrl && !repoUrl) throw new RequestError('The repository URL is not valid.')

  let [source] = await db.select().from(sources).where(eq(sources.url, url))
  if (!source) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
    const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(sources)
      .where(and(eq(sources.linkedBy, input.userId), gt(sources.createdAt, since)))
    if (count >= linksPerDay) throw new RequestError('You have linked the maximum number of new feeds for today.', 429)
    ;[source] = await db.insert(sources).values({ url, linkedBy: input.userId })
      .onConflictDoUpdate({ target: sources.url, set: { url } }).returning()
    source = await refreshSource(db, source, fetcher)

    // A new URL that never parsed as a feed leaves the index; a site URL links the feed it advertises.
    if (!source.format) {
      await db.delete(sources).where(and(eq(sources.id, source.id), isNull(sources.format)))
      const feed = input.discovered ? undefined : await siteFeed(url, fetcher)
      if (feed && feed !== url) return linkSource(db, { ...input, url: feed, discovered: true }, fetcher)
      throw new RequestError(`The feed could not be read. ${source.error ?? ''}`.trim())
    }
  }
  if (input.publish && (!source.publishedAt || (repoUrl && source.repoUrl !== repoUrl))) {
    ;[source] = await db.update(sources).set({ repoUrl: repoUrl ?? source.repoUrl, publishedAt: source.publishedAt ?? new Date() })
      .where(eq(sources.id, source.id)).returning()
  }
  return source.fetchedAt ? source : refreshSource(db, source, fetcher)
}

// Refreshes an indexed source named by its feed or site URL, at most once per `refreshAge.ping`.
export async function pingSource(db: Db, url: unknown, fetcher: Fetcher = fetchFeed) {
  const address = website(url)
  if (!address) throw new RequestError('Send the site or feed URL.')
  let [source] = await db.select().from(sources)
    .where(or(eq(sources.url, address), eq(sources.siteUrl, address))).limit(1)

  // A page URL that is not a known feed or home page matches the feed it advertises.
  const feed = source ? undefined : await siteFeed(address, fetcher)
  if (feed) [source] = await db.select().from(sources).where(eq(sources.url, feed))
  if (!source) throw new RequestError('The site is not indexed. Add its feed in Trendly first.', 404)
  const recent = source.fetchedAt && Date.now() - source.fetchedAt.getTime() < refreshAge.ping
  return recent ? source : refreshSource(db, source, fetcher)
}

// Refreshes stale sources a few at a time; `limit` keeps each run inside the function time limit.
export async function refreshStale(db: Db, options: { ids?: number[]; limit: number; olderThan: number },
  fetcher: Fetcher = fetchFeed) {
  const cutoff = new Date(Date.now() - options.olderThan)
  const due = await db.select().from(sources)
    .where(and(or(isNull(sources.fetchedAt), lt(sources.fetchedAt, cutoff)),
      options.ids ? (options.ids.length ? inArray(sources.id, options.ids) : sql`false`) : undefined))
    .orderBy(sql`${sources.fetchedAt} ASC NULLS FIRST`).limit(options.limit)
  for (let start = 0; start < due.length; start += 4) {
    await Promise.all(due.slice(start, start + 4).map(source => refreshSource(db, source, fetcher)))
  }
  return due.length
}

// Removes unpublished sources that nobody subscribes to, recommends, or saved items from.
export async function pruneSources(db: Db) {
  const removed = await db.delete(sources).where(and(isNull(sources.publishedAt), sql`
    NOT EXISTS (SELECT 1 FROM subscriptions u WHERE u.source_id = ${sources.id})
    AND NOT EXISTS (SELECT 1 FROM recommendations r WHERE r.target_id = ${sources.id})
    AND NOT EXISTS (SELECT 1 FROM items WHERE items.source_id = ${sources.id} AND ${retained})`))
    .returning({ id: sources.id })
  return removed.length
}
