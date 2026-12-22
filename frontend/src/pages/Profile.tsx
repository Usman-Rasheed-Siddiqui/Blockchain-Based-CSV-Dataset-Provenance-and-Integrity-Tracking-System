import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAlerts } from '../alerts/context'
import { describeAlert } from '../alerts/describe'
import { errorMessage } from '../api/client'
import { myDatasets, reinstateDataset, revokeDataset, type MyDataset } from '../api/datasets'
import { useAuth } from '../auth/context'
import { short } from '../chain/registry'
import FileInfo from '../site/FileInfo'
import { niceDate, timeAgo } from '../site/format'
import { useToast } from '../site/Toast'

// "Your profile": what is yours (your datasets) and all your alerts.
// Deleting an alert HERE removes it for good. (Removing it from the side
// panel only hides it there.)

const MAX_REASON = 300

// Revoking or reinstating: which dataset, and which of the two
interface StatusChange {
  hash: string
  action: 'revoke' | 'reinstate'
}

export default function Profile() {
  const { user, signOut } = useAuth()
  const { alerts, remove, refresh } = useAlerts()
  const toast = useToast()
  const navigate = useNavigate()

  const [datasets, setDatasets] = useState<MyDataset[] | null>(null)
  const [datasetError, setDatasetError] = useState('')
  const [confirmId, setConfirmId] = useState<number | null>(null) // alert waiting for "are you sure?"
  const [busyId, setBusyId] = useState<number | null>(null)
  const [viewing, setViewing] = useState<string | null>(null) // hash of the dataset whose info card is open
  const [change, setChange] = useState<StatusChange | null>(null) // the revoke / reinstate being confirmed
  const [reason, setReason] = useState('')
  const [changeBusy, setChangeBusy] = useState(false)
  const [changeError, setChangeError] = useState('')

  useEffect(() => {
    let cancelled = false
    myDatasets()
      .then(list => !cancelled && setDatasets(list))
      .catch(e => !cancelled && setDatasetError(errorMessage(e, 'Could not load your datasets.')))
    refresh().catch(() => {})
    return () => {
      cancelled = true
    }
  }, [refresh])

  if (!user) return null // RequireLogin sends signed-out visitors to /signin
  const name = user.full_name || user.email

  async function deleteForGood(id: number) {
    setBusyId(id)
    try {
      await remove(id)
      setConfirmId(null)
      toast('Alert deleted permanently')
    } catch (e) {
      toast(errorMessage(e, 'Could not delete the alert.'))
    } finally {
      setBusyId(null)
    }
  }

  function startChange(hash: string, action: StatusChange['action']) {
    setChange({ hash, action })
    setReason('')
    setChangeError('')
  }

  async function confirmChange() {
    if (!change || changeBusy) return
    setChangeBusy(true)
    setChangeError('')
    try {
      const updated =
        change.action === 'revoke'
          ? await revokeDataset(change.hash, reason.trim())
          : await reinstateDataset(change.hash)
      setDatasets(list => list && list.map(d => (d.file_hash === updated.file_hash ? { ...d, ...updated } : d)))
      toast(change.action === 'revoke' ? 'Dataset revoked' : 'Dataset reinstated')
      setChange(null)
    } catch (e) {
      setChangeError(errorMessage(e, 'Could not do that. Please try again.'))
    } finally {
      setChangeBusy(false)
    }
  }

  async function onSignOut() {
    navigate('/') // go Home first, so the login-required redirect doesn't send us to /signin
    try {
      await signOut()
      toast('Signed out')
    } catch {
      toast('Could not sign out. Is the backend running?')
    }
  }

  return (
    <section className="profile">
      <h1 className="page-h1">
        Your
        <span className="step">profile</span>
      </h1>

      <div className="profile-id">
        {user.avatar_url ? (
          <img src={user.avatar_url} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span className="account-initial">{name[0]}</span>
        )}
        <div className="profile-id-text">
          <strong>{name}</strong>
          <span>{user.email}</span>
        </div>
        <button type="button" className="btn btn-dark" onClick={onSignOut}>
          Sign out
        </button>
      </div>

      <div className="profile-block">
        <h2 className="p-h2">
          Your datasets <span className="p-count">{datasets?.length ?? 0}</span>
        </h2>
        {datasetError && <p className="auth-error" role="alert">{datasetError}</p>}
        {datasets === null && !datasetError && <p className="p-empty">Loading…</p>}
        {datasets?.length === 0 && (
          <div className="p-empty">
            <p>You have not registered a dataset yet.</p>
            <Link className="btn btn-dark" to="/register">
              Register a dataset
            </Link>
          </div>
        )}
        {datasets && datasets.length > 0 && (
          <ul className="p-list">
            {datasets.map(d => (
              <li key={d.id} className="p-item">
                <div className="p-item-main">
                  <strong>{d.name}</strong>
                  {d.description && <p>{d.description}</p>}
                  <span className="p-meta">
                    {short(d.file_hash)} · {d.row_count} rows · registered {niceDate(d.registered_at)}
                  </span>
                  {d.status === 'revoked' && (
                    <span className="p-revoked">
                      Revoked{d.revoked_at ? ` ${niceDate(d.revoked_at)}` : ''}: {d.revoke_reason || 'no reason given'}
                    </span>
                  )}
                </div>
                <div className="p-side">
                  <span className={`pill ${d.status === 'active' ? 'pill-ok' : 'pill-warn'}`}>{d.status}</span>
                  <button type="button" className="btn btn-dark" onClick={() => setViewing(d.file_hash)}>
                    View file info
                  </button>
                  {d.status === 'active' ? (
                    <button type="button" className="btn btn-dark" onClick={() => startChange(d.file_hash, 'revoke')}>
                      Revoke
                    </button>
                  ) : (
                    <button type="button" className="btn btn-dark" onClick={() => startChange(d.file_hash, 'reinstate')}>
                      Reinstate
                    </button>
                  )}
                </div>
                {change?.hash === d.file_hash && (
                  <form
                    className="p-confirm"
                    onSubmit={e => {
                      e.preventDefault()
                      void confirmChange()
                    }}
                  >
                    {change.action === 'revoke' ? (
                      <>
                        <label className="field">
                          <span>Why are you revoking “{d.name}”?</span>
                          <textarea
                            value={reason}
                            maxLength={MAX_REASON}
                            rows={2}
                            autoFocus
                            placeholder="e.g. Found errors in the temperature column"
                            onChange={e => setReason(e.target.value)}
                          />
                          <small>
                            Everyone who verifies this file will see it marked as revoked, with your reason. The record
                            stays on the blockchain, and you can reinstate it whenever you like. Versions that others
                            built on it are not revoked, but their owners are told.
                          </small>
                        </label>
                      </>
                    ) : (
                      <p>
                        Bring “{d.name}” back? It will count as active again, and Verify will stop showing it as
                        revoked. The earlier revoke stays in its history on the blockchain.
                      </p>
                    )}
                    {changeError && (
                      <p className="auth-error" role="alert">
                        {changeError}
                      </p>
                    )}
                    <div className="p-actions">
                      <button
                        type="submit"
                        className={change.action === 'revoke' ? 'btn btn-danger' : 'btn btn-dark'}
                        disabled={changeBusy || (change.action === 'revoke' && !reason.trim())}
                      >
                        {changeBusy
                          ? 'Writing to the blockchain…'
                          : change.action === 'revoke'
                            ? 'Revoke dataset'
                            : 'Reinstate dataset'}
                      </button>
                      <button type="button" className="btn btn-dark" disabled={changeBusy} onClick={() => setChange(null)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="profile-block">
        <h2 className="p-h2">
          Alerts <span className="p-count">{alerts.length}</span>
        </h2>
        <p className="p-note">
          These tell you when someone registers a new version of one of your datasets, or when the original of one of
          your versions is revoked or brought back. Deleting an alert here removes it for good.
        </p>
        {alerts.length === 0 ? (
          <p className="p-empty">No alerts. Nothing has happened to your datasets or their originals.</p>
        ) : (
          <ul className="p-list">
            {alerts.map(a => (
              <li key={a.id} className="p-item">
                <div className="p-item-main">
                  <strong>{describeAlert(a).title}</strong>
                  <p>{describeAlert(a).text}</p>
                  <span className="p-meta">
                    {timeAgo(a.created_at)}
                    {!a.in_sidebar && ' · removed from the side panel'}
                  </span>
                </div>
                <div className="p-actions">
                  {confirmId === a.id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={busyId === a.id}
                        onClick={() => deleteForGood(a.id)}
                      >
                        Delete for good
                      </button>
                      <button type="button" className="btn btn-dark" onClick={() => setConfirmId(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-dark" onClick={() => setConfirmId(a.id)}>
                      Delete
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {viewing && <FileInfo hash={viewing} onClose={() => setViewing(null)} />}
    </section>
  )
}
