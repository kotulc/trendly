/** Confirms and saves post publication changes: status edits in place, plus any pending mndsite.yaml change. */
import { useState, type FormEvent } from 'react'
import { ServiceError, type ServerCommit } from './account'
import { CommitAccess, commitAuth } from './CommitAccess'
import { ModalDialog } from './ModalDialog'
import type { PostChange, StatusKeys } from './post-status'
import type { Commit, ConfigChange, Repository } from './repository'

export type PublicationChange = PostChange & { title: string }

function heading(changes: PublicationChange[]) {
  if (changes.length > 1) return 'Save publication changes'
  return changes[0].draft ? 'Unpublish post' : 'Publish post'
}

export function PublicationDialog({ changes, config, keys, repo, server, onClose, onSaved }: {
  changes: PublicationChange[]
  config?: ConfigChange
  keys: StatusKeys
  repo: Repository
  server?: ServerCommit
  onClose: () => void
  onSaved: (commit?: Commit) => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [code, setCode] = useState<string>()
  const [status] = keys.status
  const canWrite = !!(repo.publication || repo.writePosts)
  const title = heading(changes)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !canWrite) return
    const form = new FormData(event.currentTarget)
    setSaving(true)
    setError('')
    setCode(undefined)
    try {
      const posts = changes.map(({ path, draft }) => ({ path, draft }))
      if (repo.publication) {
        onSaved(await repo.publication.commit(posts, keys, config, title, commitAuth(server, form)))
      } else {
        if (config) await repo.writeConfig!(config)
        await repo.writePosts!(posts, keys)
        onSaved()
      }
    } catch (failure) {
      setCode(failure instanceof ServiceError ? failure.code : undefined)
      setError(failure instanceof TypeError || failure instanceof DOMException
        ? 'Could not confirm the change. Refresh before retrying.'
        : failure instanceof Error ? failure.message : 'Unable to save the change.')
    } finally { setSaving(false) }
  }

  return <ModalDialog className="publication-dialog" labelledBy="publication-title" saving={saving} onClose={onClose}>
    <form onSubmit={submit}>
      <h2 id="publication-title">{title}</h2>
      <ul>{changes.map(change => <li key={change.path}>
        {change.draft ? 'Unpublish' : 'Publish'} <strong>{change.title}</strong> <code>{change.path}</code>
      </li>)}</ul>
      <p>Publishing removes <code>{status}: draft</code> and adds today’s <code>{keys.date}</code> when the post has none.
        Unpublishing sets <code>{status}: draft</code>. The file and its URL stay the same.</p>
      {config && <p>Also saves the feed settings in <code>{config.path}</code>.</p>}
      {repo.publication && <p>Commits to <strong>{repo.label}</strong> on <code>{repo.publication.branch}</code>.
        GitHub runs any deployment workflow configured for this push.</p>}
      {!canWrite && <p>Open a local folder with write access or a GitHub branch to save here, or make these edits in each file.</p>}
      {repo.publication && <CommitAccess server={server} code={code} saving={saving} />}
      {error && <p role="alert">{error}</p>}
      <div className="publication-buttons">
        <button className="button" type="button" onClick={onClose} disabled={saving}>{canWrite ? 'Cancel' : 'Close'}</button>
        {canWrite && <button className="button primary" type="submit" disabled={saving}>
          {saving ? 'Saving…' : repo.publication ? 'Commit to GitHub' : 'Save'}</button>}
      </div>
    </form>
  </ModalDialog>
}
