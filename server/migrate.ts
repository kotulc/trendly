/** Applies database migrations to DATABASE_URL, or to the local PGlite directory when it is unset. */
import { openDatabase } from './db.js'


try { process.loadEnvFile() } catch { /* .env is optional. */ }

const url = process.env.DATABASE_URL
if (!url && process.env.VERCEL) {
  console.log('DATABASE_URL is not set; skipping migrations for this deployment.')
} else {
  await openDatabase(url, process.env.TRENDLY_PGLITE_DIR || '.trendly/pglite', true)
  console.log(`Migrated ${url ? 'DATABASE_URL' : 'the local PGlite database'}.`)
  process.exit(0)
}
