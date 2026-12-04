/** Local-only routes for testing: dev sign-in, index status, forced refresh, and editable fixture feeds. */
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, readFile } from 'node:fs/promises'
import { join, normalize } from 'node:path'
import { sql } from 'drizzle-orm'
import type { Hono } from 'hono'
import type { Services } from './app.js'
import { query } from './db.js'
import { pruneSources, refreshStale } from './indexer.js'
import { session, user } from './schema.js'


export const fixtureDir = '.trendly/fixtures'
const types: Record<string, string> = {
  html: 'text/html', json: 'application/feed+json', opml: 'text/x-opml', xml: 'application/rss+xml',
}

// Enabled only by `npm run dev:full`; never on Vercel.
export function devEnabled() {
  return process.env.TRENDLY_DEV === '1' && !process.env.VERCEL
}

// Copies the committed fixtures to an editable, git-ignored folder on first use.
export async function prepareFixtures() {
  if (!existsSync(fixtureDir)) await cp('server/fixtures', fixtureDir, { recursive: true })
}

// Better Auth's session cookie: `<token>.<HMAC-SHA256 signature>`, URL-encoded.
function sessionCookie(token: string) {
  const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET ?? '').update(token).digest('base64')
  return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}; Path=/; HttpOnly; SameSite=Lax`
}

export function mountDevTools(app: Hono<{ Variables: { services: Services; userId: string } }>) {
  app.use('/dev/*', async (c, next) => devEnabled() ? next() : c.json({ error: 'Not found.' }, 404))

  // Signs in as `dev-<name>` without GitHub, then returns to the app.
  app.get('/dev/sign-in', async c => {
    const { db } = c.get('services')
    const name = (c.req.query('user') || 'tester').replace(/[^\w-]/g, '').slice(0, 32) || 'tester'
    const id = `dev-${name}`
    await db.insert(user).values({ id, name, email: `${name}@dev.local` }).onConflictDoNothing()
    const token = randomBytes(24).toString('base64url')
    await db.insert(session).values({ id: randomUUID(), token, userId: id, expiresAt: new Date(Date.now() + 7 * 864e5) })
    c.header('Set-Cookie', sessionCookie(token))
    return c.redirect(c.req.query('next') ?? '/')
  })

  // Snapshot of every source with item, retention, subscriber, and recommendation counts.
  app.get('/dev/status', async c => {
    const { db } = c.get('services')
    const sources = await query(db, sql`
      SELECT s.id, s.url, s.title, s.format, s.published_at AS "publishedAt", s.fetched_at AS "fetchedAt", s.error,
        (SELECT count(*)::int FROM items i WHERE i.source_id = s.id) AS items,
        (SELECT count(*)::int FROM items i WHERE i.source_id = s.id AND NOT i.in_feed) AS retained,
        (SELECT count(*)::int FROM subscriptions u WHERE u.source_id = s.id) AS subscribers,
        (SELECT count(*)::int FROM recommendations r WHERE r.source_id = s.id) AS recommends
      FROM sources s ORDER BY s.id`)
    const [totals] = await query(db, sql`SELECT
      (SELECT count(*)::int FROM "user") AS users, (SELECT count(*)::int FROM item_links) AS links,
      (SELECT count(*)::int FROM actions WHERE kind = 'read') AS reads,
      (SELECT count(*)::int FROM actions WHERE kind = 'bookmark') AS bookmarks,
      (SELECT count(*)::int FROM actions WHERE kind = 'like') AS likes`)
    return c.json({ totals, sources })
  })

  // Refreshes every source now, then prunes, like the daily cron without the staleness window.
  app.get('/dev/refresh', async c => {
    const { db, fetcher } = c.get('services')
    const refreshed = await refreshStale(db, { limit: 100, olderThan: 0 }, fetcher)
    return c.json({ refreshed, pruned: await pruneSources(db) })
  })

  // Serves `.trendly/fixtures` (folder paths as `index.html`), replacing `{{base}}` with this route's absolute URL.
  app.get('/dev/fixtures/*', async c => {
    const path = normalize(c.req.path.replace(/^\/api\/dev\/fixtures\//, '').replace(/\/$/, '/index.html'))
    if (path.startsWith('..') || !/\.(html|json|opml|xml)$/.test(path)) return c.json({ error: 'Not found.' }, 404)
    await prepareFixtures()
    const body = await readFile(join(fixtureDir, path), 'utf8').catch(() => undefined)
    if (body === undefined) return c.json({ error: 'Not found.' }, 404)
    // The dev origin, not the request host: the indexer's own requests reach the API on its private port.
    const base = new URL('/api/dev/fixtures', process.env.BETTER_AUTH_URL ?? c.req.url).href
    return c.body(body.replaceAll('{{base}}', base), 200, { 'Content-Type': types[path.split('.').pop()!] })
  })
}
