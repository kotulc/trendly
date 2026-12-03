/** Publish or unpublish a Markdown post in place by editing its frontmatter status and date. */

export type PostChange = { path: string; draft: boolean }
export type StatusKeys = { status: string[]; date: string }

const block = /^((?:\uFEFF)?---[ \t]*\r?\n)([\s\S]*?)(^---[ \t]*(?:\r?\n|$))/m

function firstKey(value: unknown, fallback: string) {
  const key = [value].flat().find(item => typeof item === 'string' && /^[\w-]+$/.test(item))
  return typeof key === 'string' ? key : fallback
}

// The status facet's keys and the date key, following mndsite's frontmatter mapping.
export function statusKeys(config: Record<string, unknown>): StatusKeys {
  const mapping = (config.frontmatter ?? {}) as Record<string, unknown>
  const status = ((mapping.facets ?? {}) as Record<string, { key?: unknown }>).status?.key
  const keys = [status ?? 'status'].flat().filter((key): key is string => typeof key === 'string' && /^[\w-]+$/.test(key))
  return { status: keys.length ? keys : ['status'], date: firstKey(mapping.date, 'date') }
}

export function isDraft(meta: Record<string, unknown>, keys: StatusKeys) {
  return keys.status.some(key => [meta[key]].flat().some(value => String(value ?? '').trim().toLowerCase() === 'draft'))
}

// The local calendar date as YYYY-MM-DD.
export function today() { return new Date().toLocaleDateString('en-CA') }

// Draft: set the status to `draft`. Publish: remove a `draft` status and add today's date if none is set.
export function setDraft(markdown: string, draft: boolean, keys: StatusKeys, date: string) {
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n'
  const [key] = keys.status
  const match = block.exec(markdown)
  if (!match || match.index !== 0) {
    const fields = draft ? [`${key}: draft`] : [`${keys.date}: ${date}`]
    return `---${eol}${fields.join(eol)}${eol}---${eol}${markdown}`
  }
  const [whole, open, body, close] = match
  const lines = body ? body.replace(/\r?\n$/, '').split(/\r?\n/) : []
  const index = lines.findIndex(line => line.startsWith(`${key}:`))
  const value = index < 0 ? '' : lines[index].slice(key.length + 1).trim()
  if (index >= 0 && (!value || value.startsWith('['))) throw new Error(`Set ${key} as a single value to change it here.`)

  const current = value.replace(/^['"]|['"]$/g, '').toLowerCase() === 'draft'
  if (draft && !current) {
    if (index >= 0) lines[index] = `${key}: draft`
    else lines.push(`${key}: draft`)
  }
  if (!draft) {
    if (current) lines.splice(index, 1)
    if (!lines.some(line => line.startsWith(`${keys.date}:`))) lines.push(`${keys.date}: ${date}`)
  }
  const fields = lines.length ? lines.join(eol) + eol : ''
  return open + fields + close + markdown.slice(whole.length)
}
