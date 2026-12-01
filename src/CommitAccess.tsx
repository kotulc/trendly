import { signIn, type ServerCommit } from './account'

// How a GitHub save is authorized: the signed-in account, or a pasted token without one.
export function CommitAccess({ server, code, saving }: { server?: ServerCommit; code?: string; saving: boolean }) {
  if (!server) return <label>GitHub personal access token<input type="password" name="token" autoComplete="off" disabled={saving} required /></label>
  return <>
    <p>Commits as your signed-in GitHub account.</p>
    {code === 'grant' && <p><a href={server.installUrl} target="_blank" rel="noreferrer">Grant access on GitHub</a>, then save again.</p>}
    {code === 'sign_in' && <button className="button" type="button" onClick={() => void signIn('github')}>Sign in with GitHub</button>}
  </>
}

// The account's committer, or the token entered in the form.
export function commitAuth(server: ServerCommit | undefined, form: FormData) {
  if (server) return server.commit
  const token = String(form.get('token') || '').trim()
  if (!token) throw new Error('Enter a GitHub token with repository write access.')
  return token
}
