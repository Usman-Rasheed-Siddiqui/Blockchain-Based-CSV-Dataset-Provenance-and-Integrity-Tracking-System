import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAlerts } from '../alerts/context'
import { api, errorMessage } from '../api/client'
import { useAuth } from '../auth/context'
import { short } from '../chain/registry'
import FileInfo from '../site/FileInfo'
import { niceDate, timeAgo } from '../site/format'
import { useToast } from '../site/Toast'

// "Your profile": what is yours (your datasets) and all your alerts.
// Deleting an alert HERE removes it for good. (Removing it from the side
// panel only hides it there.)

interface DatasetItem {
  id: number
  name: string
  description: string
  file_hash: string
  row_count: number
  status: 'active' | 'revoked'
  registered_at: string
  parent_id: number | null
}

export default function Profile() {
  const { user, signOut } = useAuth()
  const { alerts, remove, refresh } = useAlerts()
  const toast = useToast()
  const navigate = useNavigate()

  const [datasets, setDatasets] = useState<DatasetItem[] | null>(null)
  const [datasetError, setDatasetError] = useState('')
  const [confirmId, setConfirmId] = useState<number | null>(null) // alert waiting for "are you sure?"
  const [busyId, setBusyId] = useState<number | null>(null)
  const [viewing, setViewing] = useState<string | null>(null) // hash of the dataset whose info card is open

  useEffect(() => {
    let cancelled = false
    api
      .get<{ datasets: DatasetItem[] }>('/datasets/mine/')
      .then(res => !cancelled && setDatasets(res.data.datasets))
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
                </div>
                <div className="p-side">
                  <span className={`pill ${d.status === 'active' ? 'pill-ok' : 'pill-warn'}`}>{d.status}</span>
                  <button type="button" className="btn btn-dark" onClick={() => setViewing(d.file_hash)}>
                    View file info
                  </button>
                </div>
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
          These tell you when someone registers a new version of one of your datasets. Deleting an alert here removes it
          for good.
        </p>
        {alerts.length === 0 ? (
          <p className="p-empty">No alerts. Nobody has registered a new version of your data.</p>
        ) : (
          <ul className="p-list">
            {alerts.map(a => (
              <li key={a.id} className="p-item">
                <div className="p-item-main">
                  <strong>New version of “{a.original_dataset.name}”</strong>
                  <p>
                    “{a.new_dataset.name}” by {a.new_dataset.owner_name} was registered as a new version of your dataset.{' '}
                    {a.overlap_percent}% of the rows are the same ({a.shared_rows} rows).
                  </p>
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
