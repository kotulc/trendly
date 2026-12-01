/** Category logging for API requests, SQL, outbound fetches, and auth, tagged by request. */
import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Logger as SqlLogger } from 'drizzle-orm'
import type { MiddlewareHandler } from 'hono'


export type Category = 'http' | 'sql' | 'fetch' | 'auth'

const requestTag = new AsyncLocalStorage<string>()
const maxParam = 80
let requests = 0

// TRENDLY_LOG lists categories (`http,sql`) or `all`; read on each call so .env can load late.
export function enabled(category: Category) {
  const setting = process.env.TRENDLY_LOG ?? ''
  return setting === 'all' || setting.split(',').map(name => name.trim()).includes(category)
}

// One line per event to the console and, when TRENDLY_LOG_FILE is set, to that file.
export function log(category: Category, message: string) {
  if (!enabled(category)) return
  const time = new Date().toISOString().slice(11, 23)
  const line = `${time} ${requestTag.getStore() ?? '  -'} ${category.padEnd(5)} ${message}`
  console.log(line)

  const file = process.env.TRENDLY_LOG_FILE
  if (!file) return
  mkdirSync(dirname(file), { recursive: true })
  appendFileSync(file, line + '\n')
}

// Logs each API request on arrival and completion; later lines from the request share its tag.
export const requestLog: MiddlewareHandler = async (c, next) => {
  if (!enabled('http')) return next()
  const tag = `#${++requests}`.padStart(3)
  const started = performance.now()
  await requestTag.run(tag, async () => {
    const search = new URL(c.req.url).search.replace(/([?&](?:code|state)=)[^&]*/g, '$1[hidden]')
    log('http', `-> ${c.req.method} ${c.req.path}${search}`)
    await next()
    const user = c.get('userId') ? ` user=${c.get('userId')}` : ''
    log('http', `<- ${c.res.status} ${Math.round(performance.now() - started)}ms${user}`)
  })
}

// Drizzle query logger; auth table parameters are hidden and long ones are shortened.
export const sqlLog: SqlLogger = {
  logQuery(query, params) {
    const secret = /"(account|session|verification)"/.test(query)
    const values = secret ? params.map(() => '[hidden]') : params.map(value => {
      const text = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value)
      return text.length > maxParam ? `${text.slice(0, maxParam)}...` : text
    })
    const statement = query.replace(/\s+/g, ' ').trim()
    log('sql', values.length ? `${statement} -- [${values.join(', ')}]` : statement)
  },
}

// Better Auth logger: debug-level auth events when the `auth` category is on.
export function authLog() {
  return enabled('auth')
    ? { level: 'debug' as const, log: (level: string, message: string) => log('auth', `${level}: ${message}`) }
    : undefined
}

// Wraps global fetch so every server-side outbound call (feeds, GitHub OAuth) is logged with timing.
export function traceFetch() {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    if (!enabled('fetch')) return original(input, init)
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    const label = `${method} ${input instanceof Request ? input.url : String(input)}`
    const started = performance.now()
    try {
      const response = await original(input, init)
      log('fetch', `${label} ${response.status} ${Math.round(performance.now() - started)}ms`)
      return response
    } catch (error) {
      log('fetch', `${label} failed: ${error instanceof Error ? error.message : error}`)
      throw error
    }
  }
}
