/** Downloads public feeds with address, redirect, timeout, and size limits. */
import { lookup } from 'node:dns/promises'
import ipaddr from 'ipaddr.js'


export type Validators = { etag?: string | null; lastModified?: string | null }
export type Download =
  | { changed: true; body: string; etag?: string; lastModified?: string }
  | { changed: false }
export type Fetcher = (url: string, validators?: Validators) => Promise<Download>

const maxBytes = 4 * 1024 * 1024
const maxRedirects = 3
const accept = 'application/feed+json, application/rss+xml, application/atom+xml, text/x-opml, application/xml, text/xml, application/json, text/html;q=0.5'

// Rejects hosts that resolve to loopback, private, link-local, or other non-public ranges.
async function assertPublic(url: URL) {
  if (process.env.TRENDLY_ALLOW_PRIVATE_FEEDS === '1') return
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = ipaddr.isValid(host) ? [host] : (await lookup(host, { all: true })).map(entry => entry.address)
  if (!addresses.length || addresses.some(address => ipaddr.process(address).range() !== 'unicast')) {
    throw new Error('The feed host is not a public address.')
  }
}

async function readLimited(response: Response) {
  if (Number(response.headers.get('content-length')) > maxBytes || !response.body) {
    await response.body?.cancel()
    throw new Error('The feed response is empty or exceeds the size limit.')
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let body = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) return body + decoder.decode()
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      throw new Error('The feed response exceeds the size limit.')
    }
    body += decoder.decode(value, { stream: true })
  }
}

export const fetchFeed: Fetcher = async (url, validators = {}) => {
  const signal = AbortSignal.timeout(10_000)
  let next = new URL(url)
  for (let redirects = 0; redirects <= maxRedirects; redirects++) {
    if (!['http:', 'https:'].includes(next.protocol) || next.username || next.password) {
      throw new Error('Feeds must use a public HTTP or HTTPS URL.')
    }
    await assertPublic(next)
    const response = await fetch(next, {
      signal, redirect: 'manual',
      headers: {
        Accept: accept, 'User-Agent': 'Trendly feed indexer',
        ...(validators.etag && { 'If-None-Match': validators.etag }),
        ...(validators.lastModified && { 'If-Modified-Since': validators.lastModified }),
      },
    })

    // Follow redirects manually so each target passes the address check.
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel()
      const location = response.headers.get('location')
      if (!location) throw new Error('The feed redirect has no location.')
      next = new URL(location, next)
      continue
    }
    if (response.status === 304) {
      await response.body?.cancel()
      return { changed: false }
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`The feed request failed (HTTP ${response.status}).`)
    }
    return {
      changed: true, body: await readLimited(response),
      etag: response.headers.get('etag') ?? undefined, lastModified: response.headers.get('last-modified') ?? undefined,
    }
  }
  throw new Error('The feed exceeded the redirect limit.')
}
