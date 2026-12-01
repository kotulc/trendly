/** Opens the database: Postgres (Neon) when DATABASE_URL is set, otherwise local PGlite. */
import type { SQL } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { enabled, sqlLog } from './log.js'
import { schema } from './schema.js'


export type Db = PgDatabase<PgQueryResultHKT, typeof schema>

const migrationsFolder = 'drizzle'
let opened: Promise<Db> | undefined

// Shared connection for the process; serverless instances reuse it between requests.
// Local development (TRENDLY_DEV) also migrates a remote URL on open, as a deploy build would.
export function database() {
  const url = process.env.DATABASE_URL
  opened ??= openDatabase(url, process.env.TRENDLY_PGLITE_DIR || '.trendly/pglite', !url || process.env.TRENDLY_DEV === '1')
  return opened
}

// Raw SQL rows; node-postgres and PGlite both return `{ rows }`.
export async function query<T>(db: Db, statement: SQL) {
  return (await db.execute(statement) as unknown as { rows: T[] }).rows
}

// Remote Postgres is migrated by `npm run db:migrate`; local PGlite migrates on open.
export async function openDatabase(url?: string, directory = 'memory://', migrate = !url) {
  const logger = enabled('sql') ? sqlLog : undefined
  if (url) {
    const { default: pg } = await import('pg')
    const { drizzle } = await import('drizzle-orm/node-postgres')
    const db = drizzle(new pg.Pool({ connectionString: url, max: 3 }), { schema, logger })
    if (migrate) await (await import('drizzle-orm/node-postgres/migrator')).migrate(db, { migrationsFolder })
    return db as unknown as Db
  }

  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const db = drizzle(new PGlite(directory), { schema, logger })
  if (migrate) await (await import('drizzle-orm/pglite/migrator')).migrate(db, { migrationsFolder })
  return db as unknown as Db
}
