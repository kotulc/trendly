/** Trendly backend client: sign-in, account subscriptions, publishing, indexed search, and reader actions. */
import { useEffect, useRef, useState } from 'react'
import { createAuthClient } from 'better-auth/react'
import type { FeedEntry } from './feed/Feed'
import type { Commit, CommitRequest } from './repository'


export type AccountSubscription = {
  url: string; name: string; title: string; format: string | null; siteUrl: string | null; repoUrl: string | null
  fetchedAt: string | null; error: string | null
}
export type RecommendedFeed = { url: string; title: string; name: string; format: string | null; recommendedBy: string[] }
export type ActionKind = 'read' | 'bookmark' | 'like'
export type ActionLists = Record<ActionKind, string[]>
export type SearchScope = 'local' | 'subscriptions' | 'all'
export type IndexedResult = { entry: FeedEntry; excerpt: string }

export type ServerCommit = { installUrl: string; commit: (request: CommitRequest) => Promise<Commit> }

// Server error with an optional code the interface can act on.
export class ServiceError extends Error {
  constructor(message: string, readonly code?: string) { super(message) }
}

const emptyActions: ActionLists = { read: [], bookmark: [], like: [] }
const readKey = 'trendly.read'
const maxLocalRead = 2000

export const authClient = createAuthClient({ baseURL: new URL('./api/auth', document.baseURI).href })

// JSON request to the same-origin API; errors carry the server's message.
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(new URL(`./api/${path}`, document.baseURI), {
    ...init, credentials: 'same-origin', headers: init.body ? { 'Content-Type': 'application/json' } : undefined,
  })
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : undefined
  if (!response.ok || !data) {
    throw new ServiceError(data?.error || `The Trendly service is unavailable (HTTP ${response.status}).`, data?.code)
  }
  return data as T
}

export function proxyUrl() {
  return new URL('./api/feed', document.baseURI).href
}

export function signIn(provider: string) {
  return authClient.signIn.social({ provider, callbackURL: window.location.href })
}

export function signOut() {
  return authClient.signOut()
}

// Backend availability and the signed-in user; the static app runs without either.
export function useAccount() {
  const [providers, setProviders] = useState<string[]>()
  const session = authClient.useSession()
  useEffect(() => {
    request<{ providers: string[] }>('health').then(data => setProviders(data.providers), () => setProviders(undefined))
  }, [])
  return { backend: !!providers, providers: providers ?? [], user: providers ? session.data?.user : undefined }
}

// Saves to GitHub through the service when the signed-in account supports it.
export function useServerCommit(userId: string | undefined): ServerCommit | undefined {
  const [access, setAccess] = useState<{ userId: string; installUrl?: string }>()
  useEffect(() => {
    if (!userId) return
    let current = true
    request<{ installUrl?: string }>('commits')
      .then(data => current && setAccess({ userId, installUrl: data.installUrl }), () => undefined)
    return () => { current = false }
  }, [userId])
  if (!access?.installUrl || access.userId !== userId) return undefined
  return {
    installUrl: access.installUrl,
    commit: change => request<{ commit: Commit }>('commits', { method: 'POST', body: JSON.stringify(change) }).then(data => data.commit),
  }
}

// Publishes the open repository's feed to the index once per signed-in user and feed URL.
export function usePublication(userId: string | undefined, feedUrl: string | undefined, repoUrl: string | undefined) {
  const [status, setStatus] = useState<{ key: string; error?: string }>()
  const key = userId && feedUrl ? `${userId} ${feedUrl}` : ''
  useEffect(() => {
    if (!key) return
    let current = true
    request('sources', { method: 'POST', body: JSON.stringify({ url: feedUrl, repoUrl }) })
      .then(() => current && setStatus({ key }), error => current && setStatus({ key, error: String(error.message) }))
    return () => { current = false }
  }, [key, repoUrl])
  return status?.key === key ? status : undefined
}

// The signed-in user's subscriptions and the feeds their subscriptions recommend.
export function useSubscriptions(userId: string | undefined) {
  const [subscriptions, setSubscriptions] = useState<AccountSubscription[]>()
  const [recommended, setRecommended] = useState<RecommendedFeed[]>([])
  const [error, setError] = useState('')

  async function reload() {
    if (!userId) return
    try {
      const [list, suggestions] = await Promise.all([
        request<{ subscriptions: AccountSubscription[] }>('subscriptions'),
        request<{ feeds: RecommendedFeed[] }>('recommendations'),
      ])
      setSubscriptions(list.subscriptions)
      setRecommended(suggestions.feeds)
      setError('')
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }

  async function change(method: 'PUT' | 'DELETE', url: string, name?: string) {
    const path = method === 'DELETE' ? `subscriptions?url=${encodeURIComponent(url)}` : 'subscriptions'
    const data = await request<{ subscriptions: AccountSubscription[] }>(path,
      method === 'PUT' ? { method, body: JSON.stringify({ url, name }) } : { method })
    setSubscriptions(data.subscriptions)
    void request<{ feeds: RecommendedFeed[] }>('recommendations').then(data => setRecommended(data.feeds), () => undefined)
  }

  // Opening the reader refreshes stale subscriptions in the index, then reloads their status.
  useEffect(() => {
    setSubscriptions(undefined)
    setRecommended([])
    if (!userId) return
    void reload().then(() => request('refresh', { method: 'POST' })).then(reload, () => undefined)
  }, [userId])

  return {
    subscriptions, recommended, error, reload,
    add: (url: string, name?: string) => change('PUT', url, name),
    remove: (url: string) => change('DELETE', url),
    refresh: () => request<{ refreshed: number }>('refresh', { method: 'POST' }),
  }
}

function localRead(): string[] {
  try { return JSON.parse(localStorage.getItem(readKey) || '[]') } catch { return [] }
}

// Read, bookmark, and like state; signed-out readers keep read state in this browser only.
export function useActions(userId: string | undefined) {
  const [lists, setLists] = useState<ActionLists>(emptyActions)
  const [saved, setSaved] = useState<{ kind: ActionKind; entries: FeedEntry[] }>()
  const version = useRef(0)

  useEffect(() => {
    const current = ++version.current
    setSaved(undefined)
    if (!userId) {
      setLists({ ...emptyActions, read: localRead() })
      return
    }
    setLists(emptyActions)
    request<ActionLists>('actions').then(data => current === version.current && setLists(data), () => undefined)
  }, [userId])

  async function loadSaved(kind: ActionKind) {
    const data = await request<{ entries: FeedEntry[] }>(`saved?kind=${kind}`)
    setSaved({ kind, entries: data.entries })
  }

  async function toggle(entry: FeedEntry, feedUrl: string | undefined, kind: ActionKind, active: boolean) {
    const update = (current: ActionLists) => ({
      ...current, [kind]: active ? [entry.id, ...current[kind].filter(id => id !== entry.id)] : current[kind].filter(id => id !== entry.id),
    })
    const before = lists
    setLists(update)
    if (!userId) {
      if (kind === 'read') {
        try { localStorage.setItem(readKey, JSON.stringify(update(before).read.slice(0, maxLocalRead))) }
        catch { /* Private browsing can block storage; read state stays in memory. */ }
      }
      return
    }
    try {
      await request('actions', { method: 'PUT', body: JSON.stringify({ entryId: entry.id, feedUrl, kind, active }) })
      if (saved && saved.kind === kind) await loadSaved(kind)
    } catch (failure) {
      // Read state for feeds outside the index stays for this session; saved actions roll back.
      if (kind === 'read') return
      setLists(before)
      throw failure
    }
  }

  return { lists, saved, loadSaved, toggle }
}

// Indexed search for External feeds, debounced while typing.
export function useIndexedSearch(scope: SearchScope, query: string, tag: string, media: string) {
  const key = scope !== 'local' && query ? new URLSearchParams({ scope, q: query, tag, media }).toString() : ''
  const [result, setResult] = useState<{ key: string; results: IndexedResult[]; error?: string }>()

  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      request<{ results: IndexedResult[] }>(`search?${key}`, { signal: controller.signal })
        .then(data => setResult({ key, results: data.results }))
        .catch(error => !controller.signal.aborted && setResult({ key, results: [], error: String(error.message) }))
    }, 250)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [key])

  return key && result?.key === key ? result : undefined
}
