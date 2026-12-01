/** Local Postgres for development: serves the PGlite directory over the Postgres wire protocol. */
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'


// Room for the app's pool (3), Drizzle Studio, and a SQL client or two.
const maxConnections = 10

// Starts the server and returns a connection URL; queries run one at a time in PGlite.
export async function serveLocalDb(directory: string, port: number) {
  const db = await PGlite.create(directory)
  const server = new PGLiteSocketServer({ db, port, maxConnections })
  await server.start()
  return {
    url: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`,
    stop: async () => { await server.stop(); await db.close() },
  }
}
