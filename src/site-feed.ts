export type SiteFeed = { path: string; include: string[]; cards: boolean }

export function resolveSiteFeed(config: Record<string, unknown>): SiteFeed | null {
  const raw = config.feed
  if (raw == null) {
    if (config.expandable_feed !== undefined && typeof config.expandable_feed !== 'boolean') {
      throw new Error("mndsite.yaml: 'expandable_feed' must be true or false")
    }
    const value = typeof config.feed_url === 'string' ? config.feed_url.trim() : ''
    const section = /^(?:none|auto|default)$/i.test(value) ? '' : value
    const expandable = config.expandable_feed === true
    if (!section) {
      if (expandable) throw new Error("mndsite.yaml: 'expandable_feed' requires a 'feed_url' section")
      return null
    }
    const directory = section.replace(/^\/+|\/+$/g, '')
    if ((directory || expandable) && !/^[\w-]+(?:\/[\w-]+)*$/.test(directory)) {
      throw new Error("mndsite.yaml: 'feed_url' must be a site section")
    }
    return { path: '/' + directory, include: [directory ? directory + '/' : './'], cards: expandable }
  }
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
  return { path: route ? '/' + route : '', include: [...new Set(include)], cards: !!route }
}

export function includesFeedPath(relative: string, feed: SiteFeed | null) {
  return (feed?.include || ['./']).some(entry => entry === './' ||
    (entry.endsWith('/') ? relative.startsWith(entry) : relative === entry))
}
