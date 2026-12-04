/** Local development: local Postgres, the API on a private port, and Vite with /api proxied to it. */
import { serve } from '@hono/node-server'
import { createServer } from 'vite'
import { app } from './app.js'
import { database } from './db.js'
import { prepareFixtures } from './devtools.js'
import { serveLocalDb } from './localdb.js'
import { traceFetch } from './log.js'


try { process.loadEnvFile() } catch { /* .env is optional. */ }

// Local defaults; .env or the shell can override each one.
const vitePort = Number(process.env.TRENDLY_DEV_PORT || 5173)
const dbPort = Number(process.env.TRENDLY_DB_PORT || 5433)
const origin = `http://localhost:${vitePort}`
process.env.TRENDLY_DEV = '1'
process.env.BETTER_AUTH_URL ??= origin
process.env.BETTER_AUTH_SECRET ??= 'trendly-local-development-secret-not-for-production'
process.env.CRON_SECRET ??= 'dev'
process.env.TRENDLY_ALLOW_PRIVATE_FEEDS ??= '1'
process.env.TRENDLY_LOG ??= 'all'
process.env.TRENDLY_LOG_FILE ??= '.trendly/logs/server.log'
traceFetch()
await prepareFixtures()

// Without DATABASE_URL, serve PGlite as Postgres so the app uses the deployed driver and
// external tools (Drizzle Studio, psql) can connect while the app runs.
const localDb = process.env.DATABASE_URL
  ? undefined : await serveLocalDb(process.env.TRENDLY_PGLITE_DIR || '.trendly/pglite', dbPort)
process.env.DATABASE_URL ??= localDb?.url
await database()

const port = await new Promise<number>(done => {
  serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, info => done(info.port))
})
process.env.TRENDLY_API_TARGET = `http://127.0.0.1:${port}`

// GitHub's OAuth callback is registered for this origin, so the port is fixed.
const vite = await createServer({ server: { port: vitePort, strictPort: true } })
await vite.listen()
vite.printUrls()
console.log([
  `  Database:      ${localDb ? `${localDb.url} (PGlite)` : 'DATABASE_URL from the environment'}`,
  `  Inspect DB:    npm run db:studio (while this server runs)`,
  `  Logs:          ${process.env.TRENDLY_LOG} -> ${process.env.TRENDLY_LOG_FILE}`,
  `  Index status:  ${origin}/api/dev/status`,
  `  Dev sign-in:   ${origin}/api/dev/sign-in?user=alice`,
  `  Refresh all:   ${origin}/api/dev/refresh`,
  `  Fixture feed:  ${origin}/api/dev/fixtures/site/feed.json`,
  `  GitHub login:  ${process.env.GITHUB_CLIENT_ID
    ? `enabled (callback ${origin}/api/auth/callback/github)`
    : 'off (set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env)'}`,
  `  Google login:  ${process.env.GOOGLE_CLIENT_ID
    ? `enabled (callback ${origin}/api/auth/callback/google)`
    : 'off (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env)'}`,
  `  mndsearch:     ${origin}/api/mndsearch?q=<query>`,
].join('\n'))

process.once('SIGINT', () => void vite.close().then(() => localDb?.stop()).then(() => process.exit(0)))
