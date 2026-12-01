/** drizzle-kit settings: `db:generate` writes migrations; `db:studio` browses the running database. */
import { defineConfig } from 'drizzle-kit'


try { process.loadEnvFile() } catch { /* .env is optional. */ }

// The local PGlite server started by `npm run dev:full`, unless DATABASE_URL points elsewhere.
const url = process.env.DATABASE_URL
  || `postgresql://postgres:postgres@127.0.0.1:${process.env.TRENDLY_DB_PORT || 5433}/postgres`

export default defineConfig({
  dialect: 'postgresql',
  schema: './server/schema.ts',
  out: './drizzle',
  dbCredentials: { url },
})
