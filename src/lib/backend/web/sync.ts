// The parts of syncing that belong to the page: signing in to Google, which leaves the page and comes back, and
// signing out. The server (ReadaheadServer) holds the sign-in; the worker does the syncing (store/sync).

import { t } from '../../i18n'
import { call } from './store/client'
import { notify } from './store/notice'

const PENDING = 'readahead.signing-in'
const GUARD = { 'X-Requested-With': 'readahead' }
/** What the server adds to the address it sends the person back to. */
const RESULT = 'readahead_auth'

/** Go to Google to sign in. The server sends the person back here when they are done; `finishSignIn` takes it from there. */
export function connectGoogleDrive({ clientId, clientSecret }: { clientId?: string | null; clientSecret?: string | null }): Promise<never> {
  if (clientId || clientSecret) return Promise.reject('A Google client of your own cannot be used in the web version')
  localStorage.setItem(PENDING, '1')
  const here = new URL(location.href)
  here.searchParams.delete(RESULT)
  location.assign(`/auth/start?return=${encodeURIComponent(here.pathname + here.search)}`)
  // The page is going away: there is nothing to answer.
  return new Promise<never>(() => {})
}

let finishing: Promise<void> | undefined

/** Back from Google: keep Drive as the place to sync to, or say why not. Once per visit. */
function finishSignIn(): Promise<void> {
  return (finishing ??= (async () => {
    const url = new URL(location.href)
    const result = url.searchParams.get(RESULT)
    if (result === null) return
    url.searchParams.delete(RESULT)
    history.replaceState(null, '', url)
    localStorage.removeItem(PENDING)
    if (result === 'ok') await call('sync_use_gdrive')
    else notify(t(result === 'denied' ? 'web.signInDenied' : 'web.signInFailed'))
  })())
}

export async function syncStatus(): Promise<unknown> {
  await finishSignIn()
  return call('sync_status')
}

export async function disconnect(): Promise<void> {
  let res: Response
  try {
    res = await fetch('/auth/disconnect', { method: 'POST', headers: GUARD, credentials: 'same-origin' })
  } catch (e) {
    throw `Could not reach the Readahead server to sign out: ${e instanceof Error ? e.message : e}`
  }
  if (!res.ok) throw `The Readahead server could not sign out (${res.status})`
  await call('sync_disconnect')
}
