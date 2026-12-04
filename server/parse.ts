/** Parses feeds, feed metadata, OPML blogrolls, and outbound links on the server with jsdom. */
import type { FeedEntry } from '../src/feed/Feed'
import { parseFeed, type FeedFormat } from '../src/rss.js'


export type ParsedSource = {
  format: FeedFormat
  title: string
  siteUrl?: string
  blogroll?: string
  entries: FeedEntry[]
}
export type Outbound = Map<string, 'reply' | 'repost'>

const sourceNamespace = 'http://source.scripting.com/'
const feedTypes = ['application/feed+json', 'application/rss+xml', 'application/atom+xml']
const maxLinks = 50
const maxRecommendations = 100
let dom: Promise<{ document: Document; parser: DOMParser }> | undefined

// One jsdom window per process, loaded on first use to keep cold starts light.
function window() {
  dom ??= import('jsdom').then(({ JSDOM }) => {
    const { window } = new JSDOM()
    return { document: window.document, parser: new window.DOMParser() }
  })
  return dom
}

// Canonical form for matching links: https, no www, fragment, tracking params, or trailing slash.
export function normalizeUrl(value: string | null | undefined, base?: string) {
  if (!value) return
  try {
    const url = new URL(value, base)
    if (!/^https?:$/.test(url.protocol)) return
    url.protocol = 'https:'
    url.hash = ''
    url.username = ''
    url.password = ''
    url.hostname = url.hostname.replace(/^www\./, '')
    for (const key of [...url.searchParams.keys()]) if (/^utm_/i.test(key)) url.searchParams.delete(key)
    url.pathname = url.pathname.replace(/\/+$/, '') || '/'
    return url.href
  } catch {
    return undefined
  }
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function absolute(value: string | null | undefined, base: string) {
  try { return value ? new URL(value, base).href : undefined } catch { return undefined }
}

// Feed-level title, home page, and blogroll from JSON Feed, RSS, or Atom.
function feedInfo(raw: string, url: string, parser: DOMParser) {
  const body = raw.trimStart()
  if (body.startsWith('{')) {
    const data = record(JSON.parse(body))
    return {
      title: text(data.title), siteUrl: absolute(text(data.home_page_url), url),
      blogroll: absolute(text(record(data._source).blogroll), url),
    }
  }
  const root = parser.parseFromString(body, 'application/xml').documentElement
  const scope = root.localName === 'rss' ? root.getElementsByTagName('channel')[0] ?? root : root
  const children = Array.from(scope.children)
  const title = children.find(node => node.localName === 'title')?.textContent?.trim() ?? ''
  const link = children.find(node => node.localName === 'link' &&
    (node.getAttribute('href') === null || ['alternate', null].includes(node.getAttribute('rel'))))
  const blogroll = scope.getElementsByTagNameNS(sourceNamespace, 'blogroll')[0]?.textContent
  return {
    title, siteUrl: absolute(link?.getAttribute('href') || link?.textContent?.trim(), url),
    blogroll: absolute(blogroll?.trim(), url),
  }
}

export async function parseSource(raw: string, url: string): Promise<ParsedSource> {
  const { document, parser } = await window()
  const info = feedInfo(raw, url, parser)
  const name = info.title || new URL(url).hostname
  const { format, entries } = parseFeed(raw, { name, url }, document, parser)
  return { ...info, title: name, format, entries }
}

// Feed URL advertised by a page's `<link rel="alternate">`, preferring JSON Feed, then RSS, then Atom.
export async function discoverFeed(html: string, base: string) {
  const { parser } = await window()
  const page = parser.parseFromString(html, 'text/html')
  const links = Array.from(page.querySelectorAll('link[rel~="alternate"][href]'))
  for (const type of feedTypes) {
    const link = links.find(node => node.getAttribute('type')?.toLowerCase() === type)
    const url = absolute(link?.getAttribute('href'), base)
    if (url && /^https?:/.test(url)) return url
  }
}

// Feed URLs from OPML outlines, including nested folders.
export async function parseOpml(raw: string, base: string) {
  const { parser } = await window()
  const xml = parser.parseFromString(raw, 'application/xml')
  if (xml.documentElement.localName !== 'opml') throw new Error('The blogroll is not OPML.')
  const seen = new Set<string>()
  return Array.from(xml.getElementsByTagName('outline')).flatMap(outline => {
    const url = absolute(outline.getAttribute('xmlUrl'), base)
    if (!url || !/^https?:/.test(url) || seen.has(url)) return []
    seen.add(url)
    const name = outline.getAttribute('title') || outline.getAttribute('text') || new URL(url).hostname
    return [{ name: name.trim(), url }]
  }).slice(0, maxRecommendations)
}

// Cited sources count as reposts; links in the body count as replies.
export async function outboundLinks(entry: FeedEntry): Promise<Outbound> {
  const { document } = await window()
  const own = normalizeUrl(entry.href)
  const links: Outbound = new Map()
  const add = (value: string | null | undefined, kind: 'reply' | 'repost', base?: string) => {
    const url = normalizeUrl(value, base)
    if (url && url !== own && links.size < maxLinks && links.get(url) !== 'repost') links.set(url, kind)
  }
  for (const source of entry.sources) add(source.url, 'repost')
  if (entry.externalContent?.html) {
    const template = document.createElement('template')
    template.innerHTML = entry.externalContent.html
    for (const anchor of template.content.querySelectorAll('a[href]')) {
      add(anchor.getAttribute('href'), 'reply', entry.externalContent.base)
    }
  }
  for (const match of entry.body.matchAll(/https?:\/\/[^\s<>()[\]"'`]+/g)) add(match[0].replace(/[.,;:!?]+$/, ''), 'reply')
  return links
}
