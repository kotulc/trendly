/** Full-text search over indexed items, ranked by text match and aggregate reader signals. */
import { sql } from 'drizzle-orm'
import type { FeedEntry } from '../src/feed/Feed'
import { query as rows, type Db } from './db.js'


export type SearchScope = 'subscriptions' | 'all'
export type SearchQuery = { q: string; scope: SearchScope; tag?: string; media?: string; from?: string; to?: string }
export type SearchResult = { entry: FeedEntry; excerpt: string }

// mndsearch v1 result, in the shape mndsite's search specification documents.
export type GlobalResult = {
  url: string; title: string; site: { title: string; url: string }
  summary?: string; date?: string; tags?: string[]
}
type Row = {
  entry: FeedEntry; origin: string; excerpt: string; feed: string; site: string | null
  title: string; date: string | null; tags: string[]
}

const maxResults = 50

// Prefix-matches each word so partial queries find results while typing.
export function tsQuery(query: string) {
  const terms = query.slice(0, 256).match(/[\p{L}\p{M}\p{N}]+/gu)?.slice(0, 12)
  return terms?.map(term => `${term}:*`).join(' & ') ?? ''
}

function day(value: string | undefined) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ''
}

// Matching items ranked by text match and aggregate signals, optionally limited to a user's subscriptions.
async function rankedItems(db: Db, query: SearchQuery, userId?: string, limit = maxResults) {
  const terms = tsQuery(query.q)
  if (!terms) return []
  const scoped = query.scope === 'subscriptions' && userId
  return rows<Row>(db, sql`
    SELECT i.entry, s.title AS origin, s.url AS feed, s.site_url AS site,
      i.title, i.date, i.tags,
      -- Bodies often repeat the summary, so it is removed from the body before excerpting.
      ts_headline('english', i.summary || ' ' || replace(left(i.body, 5000), i.summary, ''), q,
        'MaxWords=30, MinWords=12, MaxFragments=2, FragmentDelimiter=" … ", StartSel="", StopSel=""') AS excerpt
    FROM items i JOIN sources s ON s.id = i.source_id, to_tsquery('english', ${terms}::text) q
    WHERE i.search @@ q
      AND (${!scoped}::boolean OR EXISTS (
        SELECT 1 FROM subscriptions u WHERE u.source_id = i.source_id AND u.user_id = ${userId ?? ''}::text))
      AND (${query.media ?? ''}::text = '' OR i.media = ${query.media ?? ''}::text)
      AND (${query.tag ?? ''}::text = '' OR ${query.tag ?? ''}::text = ANY(i.tags))
      AND (${day(query.from)}::text = '' OR i.date >= ${day(query.from)}::text)
      AND (${day(query.to)}::text = '' OR i.date <= ${day(query.to)}::text)
    ORDER BY ts_rank(i.search, q) * (1 + ln(1
      + (SELECT count(*) FROM actions a WHERE a.item_id = i.id AND a.kind IN ('bookmark', 'like'))
      + 2 * (SELECT count(*) FROM item_links l JOIN items o ON o.id = l.item_id
          WHERE l.url = i.url AND o.source_id <> i.source_id)
      + 0.5 * (SELECT count(*) FROM subscriptions u WHERE u.source_id = i.source_id))) DESC,
      i.date DESC NULLS LAST, i.id
    LIMIT ${Math.max(1, Math.min(Math.trunc(limit), maxResults))}
  `)
}

export async function searchItems(db: Db, query: SearchQuery, userId?: string): Promise<SearchResult[]> {
  const found = await rankedItems(db, query, userId)
  return found.map(row => ({ entry: { ...row.entry, origin: row.origin || row.entry.origin }, excerpt: row.excerpt }))
}

// Searches every indexed source for the public mndsearch endpoint; items without a permalink are skipped.
export async function globalSearch(db: Db, q: string, limit: number): Promise<GlobalResult[]> {
  const found = await rankedItems(db, { q, scope: 'all' }, undefined, limit)
  return found.flatMap(row => row.entry.href ? [{
    url: row.entry.href, title: row.title,
    site: { title: row.origin || row.entry.origin || '', url: row.site ?? new URL(row.feed).origin + '/' },
    summary: row.excerpt.replace(/\s+/g, ' ').trim() || undefined, date: row.date?.slice(0, 10) || undefined,
    tags: row.tags.length ? row.tags : undefined,
  }] : [])
}
