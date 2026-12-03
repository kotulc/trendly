/** Commits Trendly's supported repository changes to GitHub with the signed-in user's token. */
import { Buffer } from 'node:buffer'
import { and, eq } from 'drizzle-orm'
import { setDraft, today, type PostChange, type StatusKeys } from '../src/post-status.js'
import type { Commit } from '../src/repository'
import type { Auth } from './auth.js'
import type { Db } from './db.js'
import { RequestError } from './indexer.js'
import { account } from './schema.js'


const configFiles = ['mndsite.yaml', 'feeds.yaml']
const maxFile = 1024 * 1024
const maxPosts = 50
const retryDelay = 1000
const signInAgain = () => new RequestError('Sign in with GitHub again to save changes.', 401, 'sign_in')
const mutation = `mutation ($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid url } }
}`

type ConfigChange = { path: string; after: string }
type Change = { kind: 'config' } & ConfigChange |
  { kind: 'posts'; changes: PostChange[]; keys: StatusKeys; config?: ConfigChange }

// Where users choose the repositories Trendly may write to; unset until a GitHub App is configured.
export function installUrl() {
  const slug = process.env.GITHUB_APP_SLUG
  return slug ? `https://github.com/apps/${encodeURIComponent(slug)}/installations/new` : undefined
}

export async function githubAccount(db: Db, userId: string) {
  const [row] = await db.select({ id: account.id }).from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, 'github')))
  return row?.id
}

// A current token; one retry covers a concurrent request that already used the refresh token.
export async function githubToken(db: Db, auth: Auth, request: Request, userId: string) {
  const accountId = await githubAccount(db, userId)
  if (!accountId) throw signInAgain()
  const read = () => auth.api.getAccessToken({ body: { accountId }, headers: request.headers })
  const found = await read().catch(async () => {
    await new Promise(done => setTimeout(done, retryDelay))
    return read().catch(() => undefined)
  })
  if (!found?.accessToken) throw signInAgain()
  return found.accessToken
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

// Repository-relative Markdown path without hidden or parent segments.
function markdownPath(value: unknown) {
  const path = text(value)
  const safe = !/[\\\0]/.test(path) && path.split('/').every(part => part && !part.startsWith('.'))
  if (!safe || !/\.mdx?$/i.test(path)) throw new RequestError('Choose a valid Markdown post.')
  return path
}

function readConfig(input: Record<string, unknown>): ConfigChange {
  const path = text(input.path)
  if (!configFiles.includes(path)) throw new RequestError('Only mndsite.yaml and feeds.yaml can be updated.')
  if (typeof input.after !== 'string' || input.after.length > maxFile) throw new RequestError('The config file is not valid.')
  return { path, after: input.after }
}

// A frontmatter key name, such as `status` or `date`.
function keyName(value: unknown) {
  if (typeof value !== 'string' || !/^[\w-]+$/.test(value)) throw new RequestError('The frontmatter keys are not valid.')
  return value
}

// Accepts only the two config files, or post status edits with an optional config file.
function readChange(input: Record<string, unknown>): Change {
  if (input.kind === 'config') return { kind: 'config', ...readConfig(input) }
  if (input.kind !== 'posts') throw new RequestError('Choose a supported repository change.')
  const list = Array.isArray(input.changes) ? input.changes as Record<string, unknown>[] : []
  if (!list.length || list.length > maxPosts) throw new RequestError(`Choose between 1 and ${maxPosts} posts.`)
  const changes = list.map(change => ({ path: markdownPath(change?.path), draft: change?.draft === true }))
  const keys = input.keys as Record<string, unknown> | undefined
  const status = Array.isArray(keys?.status) && keys.status.length ? keys.status.map(keyName) : ['status']
  const config = input.config ? readConfig(input.config as Record<string, unknown>) : undefined
  return { kind: 'posts', changes, keys: { status, date: keyName(keys?.date ?? 'date') }, config }
}

// GitHub request as the user; the token is sent only in the header.
async function github(token: string, path: string, init: RequestInit = {}) {
  const response = await fetch(`https://api.github.com/${path}`, {
    ...init, redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: { 'User-Agent': 'Trendly', Authorization: `Bearer ${token}`, ...init.headers },
  }).catch(() => { throw new RequestError('Could not confirm the change with GitHub. Refresh the branch before retrying.', 502) })
  if (response.status === 401) throw signInAgain()
  return response
}

// Base64 contents at the commit; undefined when the path does not exist.
async function readFile(token: string, repo: string, path: string, head: string) {
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  const response = await github(token, `repos/${repo}/contents/${encoded}?ref=${head}`)
  if (response.status === 404) return undefined
  if (!response.ok) throw new RequestError(`GitHub could not read ${path} (HTTP ${response.status}).`, 502)
  const file = await response.json() as { type?: string; encoding?: string; content?: string }
  return { content: file.type === 'file' && file.encoding === 'base64' ? file.content?.replace(/\s/g, '') : undefined }
}

const encode = (text: string) => Buffer.from(text).toString('base64')

// Post contents come from the repository, so a request can only change their status and date.
async function fileChanges(token: string, repo: string, head: string, change: Change) {
  if (change.kind === 'config') return { additions: [{ path: change.path, contents: encode(change.after) }] }
  const date = today()
  const additions = await Promise.all(change.changes.map(async ({ path, draft }) => {
    const source = await readFile(token, repo, path, head)
    if (!source?.content) throw new RequestError(`${path} is missing, empty, or too large to edit.`)
    const markdown = Buffer.from(source.content, 'base64').toString('utf8')
    return { path, contents: encode(setDraft(markdown, draft, change.keys, date)) }
  }))
  if (change.config) additions.push({ path: change.config.path, contents: encode(change.config.after) })
  return { additions }
}

function headline(change: Change) {
  if (change.kind === 'config') return `Update ${change.path}`
  const [first] = change.changes
  if (change.changes.length > 1) return `Update publication of ${change.changes.length} posts`
  return `${first.draft ? 'Unpublish' : 'Publish'} ${first.path.split('/').at(-1)}`
}

export async function commitChange(token: string, input: Record<string, unknown>): Promise<Commit> {
  const [repo, branch, head] = [text(input.repo), text(input.branch), text(input.head)]
  const validRepo = /^[\w.-]+\/[\w.-]+$/.test(repo) && !repo.split('/').some(part => /^\.+$/.test(part))
  if (!validRepo || !branch || !/^[0-9a-f]{40}$/.test(head)) throw new RequestError('Open a GitHub branch before saving.')
  const change = readChange(input)
  const found = await github(token, `repos/${repo}`)
  const details = found.ok ? await found.json() as { private?: boolean } : undefined
  if (details?.private !== false) throw new RequestError('Only public GitHub repositories are supported.', 403)

  const commitInput = {
    branch: { repositoryNameWithOwner: repo, refName: `refs/heads/${branch}` }, expectedHeadOid: head,
    message: { headline: headline(change) }, fileChanges: await fileChanges(token, repo, head, change),
  }
  const response = await github(token, 'graphql', {
    method: 'POST', body: JSON.stringify({ query: mutation, variables: { input: commitInput } }),
  })
  const result = await response.json().catch(() => ({})) as {
    data?: { createCommitOnBranch?: { commit?: Commit } }; errors?: { type?: string; message: string }[]
  }
  const commit = result.data?.createCommitOnBranch?.commit
  if (commit) return commit

  const error = result.errors?.[0]
  if (error?.type === 'STALE_DATA') throw new RequestError('The branch changed on GitHub. Refresh it and review the change again.', 409)
  if (response.status === 403 || ['FORBIDDEN', 'INSUFFICIENT_SCOPES'].includes(error?.type ?? '')) {
    throw new RequestError(`Trendly could not write to ${repo}. Check that it has access and that you can push there.`, 403, 'grant')
  }
  throw new RequestError(error?.message ?? 'GitHub did not confirm the commit. Refresh the branch before retrying.', 502)
}
