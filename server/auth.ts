/** Better Auth configuration: GitHub sign-in with sessions stored in the index database. */
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import type { Db } from './db.js'
import { authLog } from './log.js'
import { account, session, user, verification } from './schema.js'


export type Auth = ReturnType<typeof createAuth>

// Sign-in providers with credentials in the environment; Google and Facebook can join this map later.
export function providers() {
  const github = process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET
    ? { clientId: process.env.GITHUB_CLIENT_ID, clientSecret: process.env.GITHUB_CLIENT_SECRET } : undefined
  return { ...(github && { github }) }
}

export function createAuth(db: Db) {
  return betterAuth({
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, { provider: 'pg', schema: { user, session, account, verification } }),
    socialProviders: providers(),
    logger: authLog(),
    account: { encryptOAuthTokens: true },
    // GitHub tokens can write to repositories, so they stay on the server.
    disabledPaths: ['/get-access-token', '/refresh-token'],
  })
}
