import type { FeedEntry } from './Feed'

export type MediaType = 'article' | 'audio' | 'video' | 'image' | 'link'

export function web_url(value: string | null | undefined, base?: string): URL | null
export function hosted_video(url: URL): { provider: string; src: string; href: string } | null
export function media_file_type(path: string | undefined): 'audio' | 'video' | undefined
export function entryMediaType(entry: Pick<FeedEntry, 'sources' | 'cover'>): MediaType
