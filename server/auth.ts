/** Better Auth configuration: GitHub and Google sign-in with sessions stored in the index database. */
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import type { Db } from './db.js'
import { authLog } from './log.js'
import { account, session, user, verification } from './schema.js'


export type Auth = ReturnType<typeof createAuth>

// OAuth credentials from `<NAME>_CLIENT_ID` and `<NAME>_CLIENT_SECRET`, or undefined when unset.
function credentials(name: string) {
  const clientId = process.env[`${name}_CLIENT_ID`]
  const clientSecret = process.env[`${name}_CLIENT_SECRET`]
  return clientId && clientSecret ? { clientId, clientSecret } : undefined
}

// Sign-in providers with credentials in the environment.
export function providers() {
  const github = credentials('GITHUB')
  const google = credentials('GOOGLE')
  return { ...(github && { github }), ...(google && { google }) }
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
