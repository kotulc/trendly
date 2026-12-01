/** Backend tests: indexing, retention, recommendations, search, and API routes on in-memory PGlite. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { eq } from 'drizzle-orm'
import { createApp } from './app.js'
import { openDatabase, type Db } from './db.js'
import type { Fetcher } from './fetch.js'
import { linkSource, pruneSources, refreshSource, refreshStale } from './indexer.js'
import { normalizeUrl, outboundLinks } from './parse.js'
import { listActions, recommendedFeeds, savedEntries, setAction, subscribe } from './reader.js'
import { searchItems, tsQuery } from './search.js'
import { actions, items, sources, user } from './schema.js'


const site = 'https://site.example/'
const friend = 'https://friend.example/feed.xml'
let db: Db
let feeds: Map<string, string>

const fetcher: Fetcher = async url => {
  const body = feeds.get(url)
  if (body === undefined) throw new Error('HTTP 404')
  return { changed: true, body }
}

function jsonFeed(items: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
  return JSON.stringify({ version: 'https://jsonfeed.org/version/1.1', title: 'Field Notes', items, ...extra })
}

function rss(items: string[]) {
  return `<rss version="2.0"><channel><title>Friend</title><link>https://friend.example/</link>${items.join('')}</channel></rss>`
}

function rssItem(id: string, title: string, body: string) {
  return `<item><guid>${id}</guid><title>${title}</title><link>https://friend.example/${id}</link>` +
    `<description><![CDATA[${body}]]></description><category>Space</category></item>`
}

const comet = { id: 'comet', url: `${site}comet/`, title: 'Comet sighting', content_text: 'A bright comet over the ridge.',
  date_published: '2026-10-10T00:00:00Z', tags: ['Astronomy'] }
const galaxy = { id: 'galaxy', url: `${site}galaxy/`, title: 'Galaxy notes', content_text: 'Spiral galaxy photos.',
  date_published: '2026-10-12T00:00:00Z' }

beforeEach(async () => {
  db = await openDatabase(undefined, 'memory://')
  await db.insert(user).values([
    { id: 'ada', name: 'Ada', email: 'ada@example.org' }, { id: 'ben', name: 'Ben', email: 'ben@example.org' },
  ])
  feeds = new Map([
    [`${site}feed.json`, jsonFeed([comet, galaxy], { _source: { blogroll: `${site}feeds.opml` } })],
    [`${site}feeds.opml`, `<opml version="2.0"><body><outline text="Friend" xmlUrl="${friend}"/></body></opml>`],
    [friend, rss([rssItem('reply', 'Re: comet', `<p>Loved <a href="${site}comet">this comet</a>.</p>`)])],
  ])
})

test('normalizeUrl matches links that differ only in form', () => {
  assert.equal(normalizeUrl('http://www.site.example/comet/?utm_source=x#top'), 'https://site.example/comet')
  assert.equal(normalizeUrl('https://site.example/'), 'https://site.example/')
  assert.equal(normalizeUrl('mailto:someone@example.org'), undefined)
})

test('outboundLinks separates cited sources from body links', async () => {
  const links = await outboundLinks({
    id: 'x', title: 'x', summary: '', path: '', href: 'https://a.example/post',
    body: 'See https://b.example/notes. And https://a.example/post too.',
    sources: [{ url: 'https://c.example/talk' }],
    externalContent: { html: '<a href="/related">r</a>', base: 'https://a.example/post' },
  })
  assert.deepEqual(Object.fromEntries(links), {
    'https://c.example/talk': 'repost', 'https://a.example/related': 'reply', 'https://b.example/notes': 'reply',
  })
})

test('tsQuery prefix-matches up to twelve words', () => {
  assert.equal(tsQuery('comet ridge!'), 'comet:* & ridge:*')
  assert.equal(tsQuery('  ...  '), '')
})

test('linkSource indexes a published feed and its recommended feeds', async () => {
  const source = await linkSource(db,
    { url: `${site}feed.json`, userId: 'ada', publish: true, repoUrl: 'https://github.com/a/b' }, fetcher)
  assert.equal(source.title, 'Field Notes')
  assert.equal(source.format, 'json')
  assert.equal(source.repoUrl, 'https://github.com/a/b')
  assert.equal(source.blogroll, `${site}feeds.opml`)
  assert.equal((await db.select().from(items).where(eq(items.sourceId, source.id))).length, 2)
  const urls = (await db.select({ url: sources.url }).from(sources)).map(row => row.url).sort()
  assert.deepEqual(urls, [`${site}feed.json`, friend].sort())
})

test('linkSource rejects URLs that are not feeds and leaves no source behind', async () => {
  feeds.set('https://bad.example/', '<html><body>Not a feed</body></html>')
  await assert.rejects(linkSource(db, { url: 'https://bad.example/', userId: 'ada' }, fetcher), /could not be read/)
  await assert.rejects(linkSource(db, { url: 'ftp://bad.example/', userId: 'ada' }, fetcher), /absolute HTTP/)
  assert.equal((await db.select().from(sources)).length, 0)
})

test('searchItems ranks matches and applies scope, tag, media, and date filters', async () => {
  await subscribe(db, 'ada', { url: `${site}feed.json` }, fetcher)
  await linkSource(db, { url: friend, userId: 'ben' }, fetcher)
  const all = await searchItems(db, { q: 'comet', scope: 'all' })
  assert.deepEqual(all.map(result => result.entry.title), ['Comet sighting', 'Re: comet'])
  assert.equal(all[0].entry.origin, 'Field Notes')
  assert.match(all[0].excerpt, /comet/i)
  const mine = await searchItems(db, { q: 'comet', scope: 'subscriptions' }, 'ada')
  assert.deepEqual(mine.map(result => result.entry.title), ['Comet sighting'])
  assert.equal((await searchItems(db, { q: 'comet', scope: 'all', tag: 'astronomy' })).length, 1)
  assert.equal((await searchItems(db, { q: 'comet', scope: 'all', tag: 'space' }))[0].entry.title, 'Re: comet')
  assert.equal((await searchItems(db, { q: 'comet', scope: 'all', media: 'audio' })).length, 0)
  assert.equal((await searchItems(db, { q: 'comet', scope: 'all', from: '2026-10-11' })).length, 0)
  assert.equal((await searchItems(db, { q: 'galax', scope: 'all' }))[0].entry.title, 'Galaxy notes')
})

test('refreshSource keeps departed items only while saved or linked from another source', async () => {
  const source = await linkSource(db, { url: `${site}feed.json`, userId: 'ada' }, fetcher)
  await refreshSource(db, (await db.select().from(sources).where(eq(sources.url, friend)))[0], fetcher)
  await setAction(db, 'ada', { entryId: `${site}feed.json#galaxy`, feedUrl: `${site}feed.json`, kind: 'bookmark', active: true })
  feeds.set(`${site}feed.json`, jsonFeed([{ ...comet, id: 'other', url: `${site}other/`, title: 'Other' }]))
  await refreshSource(db, source, fetcher)

  // The comet stays because Friend's post links to it; the bookmarked galaxy stays too.
  const kept = await db.select({ title: items.title, inFeed: items.inFeed }).from(items)
    .where(eq(items.sourceId, source.id)).orderBy(items.title)
  assert.deepEqual(kept, [
    { title: 'Comet sighting', inFeed: false }, { title: 'Galaxy notes', inFeed: false }, { title: 'Other', inFeed: true },
  ])
  assert.equal((await savedEntries(db, 'ada', 'bookmark'))[0].title, 'Galaxy notes')

  await setAction(db, 'ada', { entryId: `${site}feed.json#galaxy`, kind: 'bookmark', active: false })
  feeds.set(friend, rss([]))
  const [friendSource] = await db.select().from(sources).where(eq(sources.url, friend))
  assert.equal(await refreshStale(db, { ids: [friendSource.id], limit: 10, olderThan: 0 }, fetcher), 1)
  await refreshSource(db, source, fetcher)
  const titles = (await db.select({ title: items.title }).from(items)).map(row => row.title)
  assert.deepEqual(titles, ['Other'])
})

test('setAction records private read, bookmark, and like actions', async () => {
  await subscribe(db, 'ada', { url: `${site}feed.json` }, fetcher)
  const entryId = `${site}feed.json#comet`
  await setAction(db, 'ada', { entryId, kind: 'read', active: true })
  await setAction(db, 'ada', { entryId, kind: 'like', active: true })
  await setAction(db, 'ada', { entryId, kind: 'like', active: true })
  assert.deepEqual(await listActions(db, 'ada'), { read: [entryId], bookmark: [], like: [entryId] })
  assert.deepEqual(await listActions(db, 'ben'), { read: [], bookmark: [], like: [] })
  await assert.rejects(setAction(db, 'ada', { entryId: 'missing', kind: 'like', active: true }), /not in the index/)
  await assert.rejects(setAction(db, 'ada', { entryId, kind: 'share', active: true }), /Choose read/)
  assert.equal((await db.select().from(actions)).length, 2)
})

test('recommendedFeeds lists unsubscribed feeds from subscribed blogrolls', async () => {
  await subscribe(db, 'ada', { url: `${site}feed.json`, name: 'Notes' }, fetcher)
  const [feed] = await recommendedFeeds(db, 'ada')
  assert.deepEqual({ ...feed, subscribers: Number(feed.subscribers) }, {
    url: friend, title: 'Friend', name: 'Friend', format: null, recommendedBy: ['Field Notes'], subscribers: 0,
  })
  await subscribe(db, 'ada', { url: friend }, fetcher)
  assert.deepEqual(await recommendedFeeds(db, 'ada'), [])
})

test('pruneSources removes sources nothing refers to and keeps published ones', async () => {
  await linkSource(db, { url: `${site}feed.json`, userId: 'ada', publish: true }, fetcher)
  await linkSource(db, { url: 'https://friend.example/other.xml', userId: 'ada' }, async () => ({ changed: true, body: rss([]) }))
  assert.equal(await pruneSources(db), 1)
  const urls = (await db.select({ url: sources.url }).from(sources)).map(row => row.url).sort()
  assert.deepEqual(urls, [`${site}feed.json`, friend].sort())
})

test('API routes require sign-in for reader data and serve public search', async () => {
  const app = createApp(async () => ({ db, fetcher, userId: async request => request.headers.get('x-user') ?? undefined }))
  const call = (path: string, init: RequestInit & { user?: string } = {}) => app.request(`/api${path}`, {
    ...init, headers: { ...(init.user && { 'x-user': init.user }), ...(init.body && { 'content-type': 'application/json' }) },
  })

  assert.equal((await call('/health')).status, 200)
  assert.equal((await call('/subscriptions')).status, 401)
  const added = await call('/subscriptions', { method: 'PUT', user: 'ada', body: JSON.stringify({ url: `${site}feed.json` }) })
  assert.equal(added.status, 200)
  assert.equal((await added.json()).subscriptions[0].title, 'Field Notes')
  const formPost = await app.request('/api/sources', { method: 'POST', headers: { 'x-user': 'ada' }, body: 'url=x' })
  assert.equal(formPost.status, 400)

  const search = await (await call('/search?q=comet&scope=subscriptions', { user: 'ada' })).json()
  assert.equal(search.scope, 'subscriptions')
  assert.equal(search.results.length, 1)
  assert.equal((await (await call('/search?q=comet&scope=subscriptions')).json()).scope, 'all')

  const proxied = await call(`/feed?url=${encodeURIComponent(`${site}feed.json`)}`)
  assert.equal(proxied.status, 200)
  assert.match(await proxied.text(), /Comet sighting/)
  assert.equal((await call(`/feed?url=${encodeURIComponent('https://elsewhere.example/feed')}`)).status, 403)

  const saved = await call('/actions', { method: 'PUT', user: 'ada', body: JSON.stringify({
    entryId: `${site}feed.json#comet`, feedUrl: `${site}feed.json`, kind: 'bookmark', active: true }) })
  assert.equal(saved.status, 200)
  assert.equal((await (await call('/saved?kind=bookmark', { user: 'ada' })).json()).entries[0].title, 'Comet sighting')
  assert.equal((await call('/recommendations', { user: 'ada' })).status, 200)

  const removed = await call(`/subscriptions?url=${encodeURIComponent(`${site}feed.json`)}`, { method: 'DELETE', user: 'ada' })
  assert.deepEqual((await removed.json()).subscriptions, [])
  assert.equal((await call('/cron/refresh')).status, 403)
  assert.equal((await call('/missing')).status, 404)
})

test('dev routes are hidden unless local development enables them', async () => {
  const app = createApp(async () => ({ db, fetcher, userId: async () => undefined }))
  assert.equal((await app.request('/api/dev/status')).status, 404)
  process.env.TRENDLY_DEV = '1'
  try {
    await linkSource(db, { url: `${site}feed.json`, userId: 'ada', publish: true }, fetcher)
    const signIn = await app.request('/api/dev/sign-in?user=cy')
    assert.equal(signIn.status, 302)
    assert.match(signIn.headers.get('set-cookie') ?? '', /^better-auth\.session_token=/)
    const status = await (await app.request('/api/dev/status')).json()
    assert.equal(status.totals.users, 3)
    assert.deepEqual(status.sources.map((source: { url: string; items: number }) => [source.url, source.items]),
      [[`${site}feed.json`, 2], [friend, 0]])
    const refreshed = await (await app.request('/api/dev/refresh')).json()
    assert.deepEqual(refreshed, { refreshed: 2, pruned: 0 })
  } finally {
    delete process.env.TRENDLY_DEV
  }
})
