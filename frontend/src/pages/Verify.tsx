import { useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { datasetVersions, type VersionInfo } from '../api/datasets'
import { CHAIN } from '../chain/config'
import { hashFile, verifyOnChain, type VerifyResult } from '../chain/registry'
import { DatasetFacts, VersionHistory } from '../site/DatasetFacts'
import WhatChanged from '../site/WhatChanged'

type Status = 'idle' | 'working' | 'done' | 'error'

export default function Verify() {
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [dragging, setDragging] = useState(false)
  const [fileName, setFileName] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<VerifyResult | null>(null)
  // remember WHICH file the version list belongs to, so a slow answer can never
  // be shown under a different file
  const [versions, setVersions] = useState<{ hash: string; info: VersionInfo } | null>(null)
  const [error, setError] = useState('')

  async function check(file: File) {
    setFileName(file.name)
    setFile(file)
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
  const info = versions && result && versions.hash === result.hash ? versions.info : null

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
              {kind === 'revoked' &&
                'This file was registered, but its owner has withdrawn it (the reason is below). Do not rely on it. The owner can bring it back, so check again later.'}
              {kind === 'missing' &&
                'No dataset with this fingerprint exists. Either it was never registered, or the file has been changed (even one value).'}
            </p>

            <DatasetFacts result={result} info={info} />

            {info && <VersionHistory info={info} />}

            {kind === 'missing' && file && <WhatChanged key={result.hash} file={file} />}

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
