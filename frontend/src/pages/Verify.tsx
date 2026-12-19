import { useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { CHAIN } from '../chain/config'
import { hashFile, short, verifyOnChain, type VerifyResult } from '../chain/registry'
import Shell from '../site/Shell'
import { useToast } from '../site/Toast'

type Status = 'idle' | 'working' | 'done' | 'error'

const fmt = (d: Date) => d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// A small button that copies the full value to the clipboard.
function Copy({ value, label }: { value: string; label: string }) {
  const toast = useToast()
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className="copy"
      aria-label={done ? 'Copied' : `Copy ${label}`}
      title={done ? 'Copied' : 'Copy full value'}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
        } catch {
          // fallback for browsers that block the clipboard API
          const box = document.createElement('textarea')
          box.value = value
          document.body.appendChild(box)
          box.select()
          document.execCommand('copy')
          box.remove()
        }
        setDone(true)
        toast(`${label} copied to clipboard`)
        setTimeout(() => setDone(false), 1500)
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {done ? (
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        ) : (
          <>
            <rect x="8.5" y="8.5" width="11" height="11" rx="1.5" />
            <path d="M15.5 8.5v-2a1.5 1.5 0 0 0-1.5-1.5H6.5A1.5 1.5 0 0 0 5 6.5V14a1.5 1.5 0 0 0 1.5 1.5h2" />
          </>
        )}
      </svg>
    </button>
  )
}

export default function Verify() {
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [dragging, setDragging] = useState(false)
  const [fileName, setFileName] = useState('')
  const [result, setResult] = useState<VerifyResult | null>(null)
  const [error, setError] = useState('')

  async function check(file: File) {
    setFileName(file.name)
    setResult(null)
    setError('')
    setStatus('working')
    try {
      const hash = await hashFile(file)
      setResult(await verifyOnChain(hash))
      setStatus('done')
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

  return (
    <Shell>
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
              {kind === 'ok' && 'Verified: original dataset'}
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
                  <dt>Owner</dt>
                  <dd title={d.owner}>
                    {short(d.owner, 8, 6)}
                    <Copy value={d.owner} label="owner address" />
                  </dd>
                  <dt>Registered</dt>
                  <dd>{fmt(d.registeredAt)}</dd>
                  <dt>Rows</dt>
                  <dd>{d.rowCount}</dd>
                  {d.parentHash && (
                    <>
                      <dt>Based on</dt>
                      <dd title={d.parentHash}>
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

            {kind === 'missing' && (
              <Link className="btn btn-accent" to="/register">
                Register this file
                <span className="btn-line" />
              </Link>
            )}
          </div>
        )}
      </section>
    </Shell>
  )
}
