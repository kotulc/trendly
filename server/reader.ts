/** Per-user reader data: subscriptions, recommended feeds, and private read, bookmark, and like actions. */
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import type { FeedEntry } from '../src/feed/Feed'
import { website } from '../src/repository.js'
import { query, type Db } from './db.js'
import type { Fetcher } from './fetch.js'
import { linkSource, refreshSource, RequestError } from './indexer.js'
import { actions, items, sources, subscriptions } from './schema.js'


export type ActionKind = 'read' | 'bookmark' | 'like'

const actionKinds: ActionKind[] = ['read', 'bookmark', 'like']
const maxActions = 5000

export function actionKind(value: unknown): ActionKind {
  if (!actionKinds.includes(value as ActionKind)) throw new RequestError('Choose read, bookmark, or like.')
  return value as ActionKind
}

export async function listSubscriptions(db: Db, userId: string) {
  return db.select({
    url: sources.url, name: subscriptions.name, title: sources.title, format: sources.format,
    siteUrl: sources.siteUrl, repoUrl: sources.repoUrl, fetchedAt: sources.fetchedAt, error: sources.error,
  }).from(subscriptions).innerJoin(sources, eq(sources.id, subscriptions.sourceId))
    .where(eq(subscriptions.userId, userId)).orderBy(subscriptions.name)
}

export async function subscribe(db: Db, userId: string, input: { url?: unknown; name?: unknown },
  fetcher?: Fetcher) {
  const source = await linkSource(db, { url: input.url, userId }, fetcher)
  const name = (typeof input.name === 'string' && input.name.trim().slice(0, 200)) || source.title ||
    new URL(source.url).hostname
  await db.insert(subscriptions).values({ userId, sourceId: source.id, name })
    .onConflictDoUpdate({ target: [subscriptions.userId, subscriptions.sourceId], set: { name } })
}

export async function unsubscribe(db: Db, userId: string, url: unknown) {
  const address = website(url)
  if (!address) throw new RequestError('Enter the subscribed feed URL.')
  await db.delete(subscriptions).where(and(eq(subscriptions.userId, userId),
    inArray(subscriptions.sourceId, db.select({ id: sources.id }).from(sources).where(eq(sources.url, address)))))
}

// Feeds recommended by the user's subscriptions, ranked by recommenders and subscribers.
export async function recommendedFeeds(db: Db, userId: string) {
  return query<{ url: string; title: string; name: string; format: string | null; recommendedBy: string[];
    subscribers: number }>(db, sql`
    SELECT t.url, t.title, min(r.name) AS name, t.format,
      array_agg(DISTINCT coalesce(nullif(s.title, ''), s.url)) AS "recommendedBy",
      (SELECT count(*)::int FROM subscriptions c WHERE c.source_id = t.id) AS subscribers
    FROM subscriptions u
      JOIN recommendations r ON r.source_id = u.source_id
      JOIN sources s ON s.id = r.source_id
      JOIN sources t ON t.id = r.target_id
    WHERE u.user_id = ${userId}::text
      AND NOT EXISTS (SELECT 1 FROM subscriptions m WHERE m.user_id = ${userId}::text AND m.source_id = t.id)
    GROUP BY t.id
    ORDER BY count(DISTINCT r.source_id) DESC, subscribers DESC, t.title
    LIMIT 50
  `)
}

// Entry IDs for each action, newest first.
export async function listActions(db: Db, userId: string) {
  const rows = await db.select({ kind: actions.kind, entryId: items.entryId }).from(actions)
    .innerJoin(items, eq(items.id, actions.itemId)).where(eq(actions.userId, userId))
    .orderBy(desc(actions.createdAt)).limit(maxActions * actionKinds.length)
  const lists: Record<ActionKind, string[]> = { read: [], bookmark: [], like: [] }
  for (const row of rows) if (lists[row.kind].length < maxActions) lists[row.kind].push(row.entryId)
  return lists
}

// Saved entries, including those that have left their feed.
export async function savedEntries(db: Db, userId: string, kind: ActionKind) {
  const rows = await db.select({ entry: items.entry, origin: sources.title }).from(actions)
    .innerJoin(items, eq(items.id, actions.itemId)).innerJoin(sources, eq(sources.id, items.sourceId))
    .where(and(eq(actions.userId, userId), eq(actions.kind, kind))).orderBy(desc(actions.createdAt)).limit(200)
  return rows.map(row => ({ ...row.entry, origin: row.origin || row.entry.origin }) as FeedEntry)
}

// Records or clears an action; an entry the index has not seen yet triggers one refresh of its source.
export async function setAction(db: Db, userId: string,
  input: { entryId?: unknown; feedUrl?: unknown; kind?: unknown; active?: unknown }, fetcher?: Fetcher) {
  const kind = actionKind(input.kind)
  if (typeof input.entryId !== 'string' || !input.entryId) throw new RequestError('Choose an entry.')
  const find = () => db.select({ id: items.id }).from(items).where(eq(items.entryId, input.entryId as string))
  let [item] = await find()
  if (!item && input.active) {
    const url = website(input.feedUrl)
    const [source] = url ? await db.select().from(sources).where(eq(sources.url, url)) : []
    // At most one on-demand refresh per source per minute.
    if (source && (!source.fetchedAt || Date.now() - source.fetchedAt.getTime() > 60_000)) {
      await refreshSource(db, source, fetcher)
      ;[item] = await find()
    }
  }
  if (!item) {
    if (!input.active) return
    throw new RequestError('This entry is not in the index yet. Subscribe to its feed and try again.', 404)
  }
  if (input.active) {
    await db.insert(actions).values({ userId, itemId: item.id, kind }).onConflictDoNothing()
  } else {
    await db.delete(actions).where(and(eq(actions.userId, userId), eq(actions.itemId, item.id), eq(actions.kind, kind)))
  }
}

export async function subscribedSourceIds(db: Db, userId: string) {
  const rows = await db.select({ id: subscriptions.sourceId }).from(subscriptions).where(eq(subscriptions.userId, userId))
  return rows.map(row => row.id)
}
