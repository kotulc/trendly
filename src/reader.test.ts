/** Tests for the shared feed parser, repository loader, and feed settings. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { feedSettings, updateFeedSettings } from './config.js'
import { loadRepository, publicationPath, siteFeedPosts } from './repository.js'
import { parseFeed } from './rss.js'


const jsonFeed = JSON.stringify({
  version: 'https://jsonfeed.org/version/1.1', title: 'Fixture',
  items: [{
    id: 'podcast', title: 'Celestial podcast', url: '/episode', tags: ['Astronomy'],
    content_html: '<p>Neptune and stars</p><script>doNotIndex</script>',
    date_published: '2026-01-04T12:00:00Z',
    attachments: [{ url: '/episode.mp3', mime_type: 'audio/mpeg' }, { url: '/bonus.mp3', mime_type: 'audio/mpeg' }],
  }, { id: 'podcast', content_text: 'Duplicate' }, {
    id: 'link', title: 'Link post', url: '/link', external_url: 'https://other.example/talk', content_text: 'See talk.',
  }],
})

test('parseFeed reads JSON Feed, RSS, and Atom into the shared entry shape', () => {
  const { window } = new JSDOM()
  const feed = { name: 'Fixture', url: 'https://example.org/feed.json' }
  const parse = (raw: string) => parseFeed(raw, feed, window.document, new window.DOMParser())
  try {
    const json = parse(jsonFeed)
    assert.equal(json.format, 'json')
    assert.equal(json.entries.length, 2)
    const [entry, link] = json.entries
    assert.equal(entry.id, `${feed.url}#podcast`)
    assert.equal(entry.body, 'Neptune and stars')
    assert.equal(entry.sources[0].audio_url, 'https://example.org/episode.mp3')
    assert.equal(entry.sources[1].audio_url, 'https://example.org/bonus.mp3')
    assert.deepEqual(entry.facets?.[0].values, ['astronomy'])
    assert.equal(link.href, 'https://example.org/link')
    assert.equal(link.sources[0].url, 'https://other.example/talk')
    assert.equal(parse('<rss><channel><item><title>RSS</title></item></channel></rss>').format, 'rss')
    assert.equal(parse('<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom</title></entry></feed>').format, 'atom')
    assert.throws(() => parse('{"items":[]}'), /not a supported JSON Feed/)
  } finally {
    window.close()
  }
})

test('siteFeedPosts previews dated Markdown independently of the public route', async () => {
  const files = new Map([['mndsite.yaml', [
    'title: Fixture', 'content: content', 'feed:', '  path: /news/feed/', '  include: [posts/, guide.md]',
    'drafts: [content/posts/draft.md]',
  ].join('\n')]])
  const post = (path: string, dateField: string) =>
    files.set(path, `---\ntitle: Fixture post\n${dateField}\n---\nPost content.`)
  post('content/posts/new.md', 'date: 2026-10-10')
  post('content/posts/draft.md', 'date: 2026-10-14')
  post('content/guide.md', 'date: 2026-10-12')
  post('content/posts/notes.md', 'updated_at: 2026-10-15')
  post('content/posts-archive/old.md', 'date: 2026-10-11')
  post('content/news/feed.md', 'date: 2026-10-03')
  post('drafts/future.md', 'date: 2026-10-16')
  const snapshot = await loadRepository({
    label: 'Fixture', source: 'checkout', paths: () => [...files.keys()],
    read: async path => files.get(path)!, asset: () => undefined,
  })
  const selected = siteFeedPosts(snapshot.posts, snapshot.contentRoot, snapshot.feed)
  assert.deepEqual(selected.map(post => post.path), ['content/posts/draft.md', 'content/guide.md', 'content/posts/new.md'])
  assert.equal(selected[0].draft, true)
  assert.equal(publicationPath(snapshot, snapshot.posts.find(post => post.path === 'drafts/future.md')!),
    'content/future.md')
})

test('updateFeedSettings rewrites an older feed configuration with path and include fields', () => {
  const source = 'title: Fixture\nfeed_url: posts\nexpandable_feed: true\n'
  assert.deepEqual(feedSettings(source), { path: '/posts/', include: 'posts/', siteUrl: '' })
  const updated = updateFeedSettings(source, { path: '/news/', include: 'posts/\nguide.md', siteUrl: '' })
  assert.match(updated, /feed:\s+path: \/news\/\s+include:\s+- posts\/\s+- guide.md/)
  assert.doesNotMatch(updated, /feed_url|expandable_feed/)
})
