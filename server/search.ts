/** Full-text search over indexed items, ranked by text match and aggregate reader signals. */
import { sql } from 'drizzle-orm'
import type { FeedEntry } from '../src/feed/Feed'
import { query as rows, type Db } from './db.js'


export type SearchScope = 'subscriptions' | 'all'
export type SearchQuery = { q: string; scope: SearchScope; tag?: string; media?: string; from?: string; to?: string }
export type SearchResult = { entry: FeedEntry; excerpt: string }

const limit = 50

// Prefix-matches each word so partial queries find results while typing.
export function tsQuery(query: string) {
  const terms = query.slice(0, 256).match(/[\p{L}\p{M}\p{N}]+/gu)?.slice(0, 12)
  return terms?.map(term => `${term}:*`).join(' & ') ?? ''
}

function day(value: string | undefined) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ''
}

export async function searchItems(db: Db, query: SearchQuery, userId?: string): Promise<SearchResult[]> {
  const terms = tsQuery(query.q)
  if (!terms) return []
  const scoped = query.scope === 'subscriptions' && userId
  const found = await rows<{ entry: FeedEntry; origin: string; excerpt: string }>(db, sql`
    SELECT i.entry, s.title AS origin,
      ts_headline('english', i.summary || ' ' || left(i.body, 5000), q,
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
    LIMIT ${limit}
  `)
  return found.map(row => ({ entry: { ...row.entry, origin: row.origin || row.entry.origin }, excerpt: row.excerpt }))
}
