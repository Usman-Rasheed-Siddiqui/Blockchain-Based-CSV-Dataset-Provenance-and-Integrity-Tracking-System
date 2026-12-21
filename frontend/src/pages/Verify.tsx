import { useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { datasetVersions, type VersionInfo } from '../api/datasets'
import { CHAIN } from '../chain/config'
import { hashFile, short, verifyOnChain, type VerifyResult } from '../chain/registry'
import Copy from '../site/Copy'
import { niceDate } from '../site/format'

type Status = 'idle' | 'working' | 'done' | 'error'

const fmt = (d: Date) => d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export default function Verify() {
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [dragging, setDragging] = useState(false)
  const [fileName, setFileName] = useState('')
  const [result, setResult] = useState<VerifyResult | null>(null)
  // remember WHICH file the version list belongs to, so a slow answer can never
  // be shown under a different file
  const [versions, setVersions] = useState<{ hash: string; info: VersionInfo } | null>(null)
  const [error, setError] = useState('')

  async function check(file: File) {
    setFileName(file.name)
    setResult(null)
    setVersions(null)
    setError('')
    setStatus('working')
    try {
      const hash = await hashFile(file)
      const found = await verifyOnChain(hash)
      setResult(found)
      setStatus('done')
      if (found.exists) {
        // The version history comes from our server. If it is down, the
        // blockchain answer above still stands, so a failure here is ignored.
        datasetVersions(hash)
          .then(info => info && setVersions({ hash, info }))
          .catch(() => {})
      }
    } catch {
      setError(`Could not reach the blockchain (${CHAIN.name} at ${CHAIN.rpcUrl}). Is the node running?`)
      setStatus('error')
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) check(file)
  }

  // which of the three answers to show
  const kind = !result ? null : !result.exists ? 'missing' : result.revoked ? 'revoked' : 'ok'
  const d = result?.dataset
  const info = versions && result && versions.hash === result.hash ? versions.info : null
  const thisVersion = info?.versions.find(v => v.is_this)

  return (
    <>
      <section className="page-hero">
        <h1 className="page-h1">
          Verify
          <span className="step">a dataset</span>
        </h1>
        <p className="page-p">
          Drop your CSV here. Your file stays in this browser: only its fingerprint (hash) is checked against the
          blockchain.
        </p>

        <div
          className={`dropzone${dragging ? ' drag' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => input.current?.click()}
          onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
          onDragOver={e => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <input
            ref={input}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={e => {
              const file = e.target.files?.[0]
              if (file) check(file)
              e.target.value = ''
            }}
          />
          <strong>{status === 'working' ? 'Checking…' : fileName || 'Drop a CSV file here'}</strong>
          <span>{status === 'working' ? 'Hashing and asking the blockchain' : 'or click to choose a file'}</span>
        </div>

        {status === 'error' && (
          <div className="result bad" role="alert">
            <h2>Could not check</h2>
            <p>{error}</p>
          </div>
        )}

        {kind && result && (
          <div className={`result ${kind === 'ok' ? 'good' : kind === 'revoked' ? 'warn' : 'bad'}`} role="status">
            <h2>
              {kind === 'ok' && 'Verified: registered dataset'}
              {kind === 'revoked' && 'Registered, but revoked'}
              {kind === 'missing' && 'Not registered'}
            </h2>
            <p>
              {kind === 'ok' && 'This exact file was registered on the blockchain. Not a single byte has changed.'}
              {kind === 'revoked' && 'This file was registered, but its owner has withdrawn it. Do not rely on it.'}
              {kind === 'missing' &&
                'No dataset with this fingerprint exists. Either it was never registered, or the file has been changed (even one value).'}
            </p>

            <dl className="facts">
              <dt>File hash</dt>
              <dd title={result.hash}>
                {short(result.hash, 14, 10)}
                <Copy value={result.hash} label="file hash" />
              </dd>
              {d && (
                <>
                  <dt>Name</dt>
                  <dd>{d.name}</dd>
                  {d.description && (
                    <>
                      <dt>About</dt>
                      <dd>{d.description}</dd>
                    </>
                  )}
                  {thisVersion ? (
                    <>
                      <dt>Registered by</dt>
                      <dd>{thisVersion.owner_name}</dd>
                    </>
                  ) : (
                    <>
                      <dt>Owner</dt>
                      <dd title={d.owner}>
                        {short(d.owner, 8, 6)}
                        <Copy value={d.owner} label="owner address" />
                      </dd>
                    </>
                  )}
                  <dt>Registered</dt>
                  <dd>{fmt(d.registeredAt)}</dd>
                  <dt>Rows</dt>
                  <dd>{d.rowCount}</dd>
                  {info && (
                    <>
                      <dt>Version</dt>
                      <dd>
                        Version {info.version} of {info.total}
                        {info.total === 1 && ' (no newer versions yet)'}
                      </dd>
                    </>
                  )}
                  {d.parentHash && (
                    <>
                      <dt>Based on</dt>
                      <dd title={d.parentHash}>
                        {thisVersion?.based_on ? `Version ${thisVersion.based_on} · ` : ''}
                        {short(d.parentHash, 14, 10)}
                        <Copy value={d.parentHash} label="parent hash" />
                      </dd>
                    </>
                  )}
                  {d.revokedAt && (
                    <>
                      <dt>Revoked</dt>
                      <dd>
                        {fmt(d.revokedAt)}
                        {d.revokeReason ? `: ${d.revokeReason}` : ''}
                      </dd>
                    </>
                  )}
                </>
              )}
            </dl>

            {info && info.total > 1 && (
              <div className="versions">
                <h3>Version history</h3>
                <p className="versions-note">
                  This dataset has been updated. Each version below was registered on the blockchain.
                </p>
                <ol>
                  {info.versions.map(v => (
                    <li key={v.file_hash} className={v.is_this ? 'this' : undefined}>
                      <span className="v-num">v{v.version}</span>
                      <span className="v-main">
                        <strong>{v.name}</strong>
                        <small>
                          by {v.owner_name}
                          {v.mine ? ' (you)' : ''} · {niceDate(v.registered_at)}
                          {v.based_on ? ` · based on v${v.based_on}` : ' · the original'}
                        </small>
                      </span>
                      {v.is_this && <span className="pill pill-ok">This file</span>}
                      {v.status === 'revoked' && <span className="pill pill-warn">Revoked</span>}
                      <Copy value={v.file_hash} label="file hash" />
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {kind === 'missing' && (
              <Link className="btn btn-accent" to="/register">
                Register this file
                <span className="btn-line" />
              </Link>
            )}
          </div>
        )}
      </section>
    </>
  )
}
