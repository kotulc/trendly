/**
 * Media classification for feed entries, shared by the feed view and the server indexer.
 */
export function web_url(value, base) {
  if (!value?.trim()) return null
  try {
    const url = new URL(value, base)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}

function youtube_id(url) {
  const host = url.hostname.replace(/^(www\.|m\.)/, '')
  const id = host === 'youtu.be' ? url.pathname.split('/')[1]
    : ['youtube.com', 'youtube-nocookie.com'].includes(host)
      ? url.searchParams.get('v') || /^\/(?:shorts|embed|live)\/([^/]+)/.exec(url.pathname)?.[1]
      : undefined
  return /^[\w-]{11}$/.test(id || '') ? id : undefined
}

export function hosted_video(url) {
  const youtube = youtube_id(url)
  if (youtube) return { provider: 'youtube', src: `https://www.youtube-nocookie.com/embed/${youtube}`,
    href: `https://www.youtube.com/watch?v=${youtube}` }
  const host = url.hostname.replace(/^www\./, '')
  const match = host === 'vimeo.com' ? /^\/(\d+)(?:\/([\w-]+))?\/?$/.exec(url.pathname)
    : host === 'player.vimeo.com' ? /^\/video\/(\d+)\/?$/.exec(url.pathname) : null
  if (!match) return null
  const [, id, path_hash] = match
  const hash = path_hash || url.searchParams.get('h')
  const params = new URLSearchParams({ dnt: '1' })
  if (hash && /^[\w-]+$/.test(hash)) params.set('h', hash)
  return { provider: 'vimeo', src: `https://player.vimeo.com/video/${id}?${params}`, href: `https://vimeo.com/${id}${params.has('h') ? `/${hash}` : ''}` }
}

export function media_file_type(path) {
  const filename = path?.split(/[?#]/, 1)[0] || ''
  if (/\.(?:mp4|m4v|webm|ogv|mov)$/i.test(filename)) return 'video'
  if (/\.(?:mp3|m4a|aac|oga|ogg|opus|wav|flac)$/i.test(filename)) return 'audio'
}

export function post_type(entry, source, url) {
  const kind = typeof source?.kind === 'string' ? source.kind.toLowerCase() : ''
  const path = url?.pathname || ''
  if (source?.video_url || (url && hosted_video(url)) || kind === 'video') return 'video'
  if (source?.audio_url || ['podcast', 'audio'].includes(kind)) return 'audio'
  const direct = media_file_type(path)
  if (direct) return direct
  if (kind === 'image' || /\.(?:jpe?g|png|gif|webp|svg|avif)$/i.test(path)) return 'image'
  if (kind === 'article') return 'article'
  if (!url && entry.cover) return 'image'
  return url ? 'link' : 'article'
}

export function entryMediaType(entry) {
  const source = entry.sources?.[0]
  return post_type(entry, source, web_url(source?.url))
}
