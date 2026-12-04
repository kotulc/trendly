/** Trendly API routes, shared by the Vercel function and the local development server. */
import { eq } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { createMiddleware } from 'hono/factory'
import { website } from '../src/repository.js'
import { createAuth, providers } from './auth.js'
import { database, type Db } from './db.js'
import { mountDevTools } from './devtools.js'
import { fetchFeed, type Fetcher } from './fetch.js'
import { commitChange, githubAccount, githubToken, installUrl } from './github.js'
import { linkSource, pingSource, pruneSources, refreshAge, refreshStale, RequestError } from './indexer.js'
import { requestLog } from './log.js'
import {
  actionKind, listActions, listSubscriptions, recommendedFeeds, savedEntries, setAction, subscribe,
  subscribedSourceIds, unsubscribe,
} from './reader.js'
import { globalSearch, searchItems } from './search.js'
import { sources } from './schema.js'


export type Services = {
  db: Db
  auth?: { handler: (request: Request) => Promise<Response> }
  userId: (request: Request) => Promise<string | undefined>
  githubToken?: (request: Request, userId: string) => Promise<string>
  fetcher?: Fetcher
}
type Env = { Variables: { services: Services; userId: string } }

let defaults: Promise<Services> | undefined

// Database and auth open on the first request and are reused by later requests.
function defaultServices() {
  defaults ??= database().then(db => {
    const auth = createAuth(db)
    return {
      db, auth, githubToken: (request, userId) => githubToken(db, auth, request, userId),
      userId: request => auth.api.getSession({ headers: request.headers }).then(found => found?.user.id),
    }
  })
  return defaults
}

// Mutations require JSON so cross-site form posts cannot reach them.
async function json(c: Context<Env>) {
  if (!c.req.header('content-type')?.startsWith('application/json')) throw new RequestError('Send a JSON body.')
  return await c.req.json().catch(() => { throw new RequestError('The JSON body is not valid.') }) as Record<string, unknown>
}

export function createApp(services: () => Promise<Services> = defaultServices) {
  const app = new Hono<Env>().basePath('/api')

  app.use(requestLog)
  app.use(async (c, next) => {
    c.set('services', await services())
    await next()
    if (!c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', 'no-store')
  })
  app.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message, code: error.code }, error.status)
    console.error('API request failed:', error)
    return c.json({ error: 'The request failed.' }, 500)
  })
  app.notFound(c => c.json({ error: 'Not found.' }, 404))

  const signedIn = createMiddleware<Env>(async (c, next) => {
    const userId = await c.get('services').userId(c.req.raw)
    if (!userId) return c.json({ error: 'Sign in to continue.' }, 401)
    c.set('userId', userId)
    await next()
  })

  app.on(['GET', 'POST'], '/auth/*', c => {
    const { auth } = c.get('services')
    return auth ? auth.handler(c.req.raw) : c.json({ error: 'Sign-in is not configured.' }, 404)
  })

  app.get('/health', c => c.json({ ok: true, providers: Object.keys(providers()) }))

  // Same-origin proxy for indexed feeds that block browser requests.
  app.get('/feed', async c => {
    const { db, fetcher = fetchFeed } = c.get('services')
    const url = website(c.req.query('url'))
    const [source] = url ? await db.select({ id: sources.id }).from(sources).where(eq(sources.url, url)) : []
    if (!url || !source) throw new RequestError('Only indexed feeds can use the proxy.', 403)
    const download = await fetcher(url).catch(() => undefined)
    if (!download?.changed) return c.json({ error: 'The feed is temporarily unavailable.' }, 502)
    return c.body(download.body, 200, {
      'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=300',
    })
  })

  // Signed-in readers search their subscriptions by default; External mode searches every source.
  app.get('/search', async c => {
    const { db, userId } = c.get('services')
    const query = c.req.query()
    const user = query.scope === 'subscriptions' ? await userId(c.req.raw) : undefined
    const scope = user ? 'subscriptions' : 'all'
    const results = await searchItems(db, { ...query, q: query.q ?? '', scope }, user)
    return c.json({ scope, results })
  })

  // mndsearch: public global search that any site can call; versioned so its shape can evolve.
  app.get('/mndsearch', cors({ origin: '*', allowMethods: ['GET'] }), async c => {
    const limit = Number(c.req.query('limit')) || 20
    const results = await globalSearch(c.get('services').db, c.req.query('q') ?? '', limit)
    return c.json({ version: 1, results }, 200, { 'Cache-Control': 'public, max-age=60' })
  })

  // A site's deploy pings its feed or site URL so the index refreshes without waiting for the schedule.
  app.post('/ping', async c => {
    const { db, fetcher } = c.get('services')
    const source = await pingSource(db, (await json(c)).url, fetcher)
    return c.json({ source: { url: source.url, fetchedAt: source.fetchedAt, error: source.error } })
  })

  app.get('/subscriptions', signedIn, async c =>
    c.json({ subscriptions: await listSubscriptions(c.get('services').db, c.get('userId')) }))

  app.put('/subscriptions', signedIn, async c => {
    const { db, fetcher } = c.get('services')
    await subscribe(db, c.get('userId'), await json(c), fetcher)
    return c.json({ subscriptions: await listSubscriptions(db, c.get('userId')) })
  })

  app.delete('/subscriptions', signedIn, async c => {
    const { db } = c.get('services')
    await unsubscribe(db, c.get('userId'), c.req.query('url'))
    return c.json({ subscriptions: await listSubscriptions(db, c.get('userId')) })
  })

  // Publishes a repository's feed to the index; Trendly calls this when a signed-in user opens the repository.
  app.post('/sources', signedIn, async c => {
    const { db, fetcher } = c.get('services')
    const input = await json(c)
    const source = await linkSource(db,
      { url: input.url, repoUrl: input.repoUrl, publish: true, userId: c.get('userId') }, fetcher)
    return c.json({ source: { url: source.url, title: source.title, error: source.error } })
  })

  app.post('/refresh', signedIn, async c => {
    const { db, fetcher } = c.get('services')
    const ids = await subscribedSourceIds(db, c.get('userId'))
    return c.json({ refreshed: await refreshStale(db, { ids, limit: 20, olderThan: refreshAge.user }, fetcher) })
  })

  app.get('/recommendations', signedIn, async c =>
    c.json({ feeds: await recommendedFeeds(c.get('services').db, c.get('userId')) }))

  app.get('/actions', signedIn, async c => c.json(await listActions(c.get('services').db, c.get('userId'))))

  app.put('/actions', signedIn, async c => {
    const { db, fetcher } = c.get('services')
    const input = await json(c)
    await setAction(db, c.get('userId'), input, fetcher)
    return c.json({ ok: true })
  })

  app.get('/saved', signedIn, async c => {
    const kind = actionKind(c.req.query('kind'))
    return c.json({ entries: await savedEntries(c.get('services').db, c.get('userId'), kind) })
  })

  // Where to choose the GitHub App's repositories; unset when the user cannot save through the service.
  app.get('/commits', signedIn, async c => {
    const url = installUrl()
    const linked = url && await githubAccount(c.get('services').db, c.get('userId'))
    return c.json({ installUrl: linked ? url : undefined })
  })

  app.post('/commits', signedIn, async c => {
    const { githubToken } = c.get('services')
    const input = await json(c)
    if (!githubToken || !installUrl()) throw new RequestError('Saving to GitHub is not configured.', 404)
    return c.json({ commit: await commitChange(await githubToken(c.req.raw, c.get('userId')), input) })
  })

  // Scheduled by Vercel Cron, which sends CRON_SECRET as a bearer token.
  app.get('/cron/refresh', async c => {
    const secret = process.env.CRON_SECRET
    if (!secret || c.req.header('authorization') !== `Bearer ${secret}`) throw new RequestError('Not allowed.', 403)
    const { db, fetcher } = c.get('services')
    const refreshed = await refreshStale(db, { limit: 25, olderThan: refreshAge.cron }, fetcher)
    return c.json({ refreshed, pruned: await pruneSources(db) })
  })

  mountDevTools(app)
  return app
}

export const app = createApp()
