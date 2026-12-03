export type SiteFeed = { path: string; include: string[] }

export function resolveSiteFeed(config: Record<string, unknown>): SiteFeed | null {
  const raw = config.feed
  if (raw == null) return null
  const feed = raw as { path?: unknown; include?: unknown }
  if (typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(feed.include)) {
    throw new Error("mndsite.yaml: 'feed.include' must be a list of content-relative paths")
  }
  const route = typeof feed.path === 'string' ? feed.path.trim().replace(/^\/+|\/+$/g, '') : ''
  if (feed.path != null && (!route || !/^[\w-]+(?:\/[\w-]+)*$/.test(route))) {
    throw new Error("mndsite.yaml: 'feed.path' must be a site path such as /feed/")
  }
  const include = feed.include.map(value => {
    const entry = typeof value === 'string' ? value.trim() : ''
    if (entry === '.' || entry === './') return './'
    const relative = entry.replace(/^\.\//, '').replace(/\/$/, '')
    if (/[\\:\0]/.test(relative) || relative.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error("mndsite.yaml: 'feed.include' must contain paths relative to content")
    }
    return entry.endsWith('/') || !/\.mdx?$/i.test(relative) ? relative + '/' : relative
  })
  return { path: route ? '/' + route : '', include: [...new Set(include)] }
}

export function includesFeedPath(relative: string, feed: SiteFeed | null) {
  return (feed?.include || ['./']).some(entry => entry === './' ||
    (entry.endsWith('/') ? relative.startsWith(entry) : relative === entry))
}
