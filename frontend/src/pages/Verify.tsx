import { useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { datasetVersions, type VersionInfo } from '../api/datasets'
import { CHAIN } from '../chain/config'
import { hashFile, verifyOnChain, type VerifyResult } from '../chain/registry'
import { DatasetFacts, VersionHistory } from '../site/DatasetFacts'
import WhatChanged from '../site/WhatChanged'

type Status = 'idle' | 'working' | 'done' | 'error'
type Mode = 'file' | 'hash'

// a hash may be pasted with or without the leading 0x, in any letter case
const HASH = /^(0x)?[0-9a-fA-F]{64}$/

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
  const [mode, setMode] = useState<Mode>('file')
  const [typed, setTyped] = useState('')

  function switchMode(next: Mode) {
    if (next === mode) return
    setMode(next)
    setResult(null)
    setVersions(null)
    setError('')
    setStatus('idle')
  }

  async function checkHash() {
    const text = typed.trim()
    if (!HASH.test(text)) return
    setFile(null)
    await lookup(() => Promise.resolve(text.toLowerCase().replace(/^(0x)?/, '0x')))
  }

  async function check(file: File) {
    setFileName(file.name)
    setFile(file)
    await lookup(() => hashFile(file))
  }

  async function lookup(getHash: () => Promise<string>) {
    setResult(null)
    setVersions(null)
    setError('')
    setStatus('working')
    try {
      const hash = await getHash()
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
          {mode === 'file'
            ? 'Drop your CSV here. Your file stays in this browser: only its fingerprint (hash) is checked against the blockchain.'
            : 'Already have the fingerprint (hash) of a dataset? Paste it here to see if it is registered. No file is needed.'}
        </p>

        <div className="modes" role="tablist" aria-label="How to verify">
          <button type="button" role="tab" aria-selected={mode === 'file'} onClick={() => switchMode('file')}>
            Upload a file
          </button>
          <button type="button" role="tab" aria-selected={mode === 'hash'} onClick={() => switchMode('hash')}>
            Enter a hash
          </button>
        </div>

        {mode === 'file' ? (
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
        ) : (
          <form
            className="hash-form"
            onSubmit={e => {
              e.preventDefault()
              checkHash()
            }}
          >
            <label className="field">
              <span>Dataset hash</span>
              <input
                type="text"
                value={typed}
                placeholder="0x…"
                spellCheck={false}
                autoComplete="off"
                aria-invalid={typed.trim() !== '' && !HASH.test(typed.trim())}
                onChange={e => setTyped(e.target.value)}
              />
              {typed.trim() !== '' && !HASH.test(typed.trim()) && (
                <small className="field-error">A hash is 64 letters and numbers (0 to 9, a to f), usually starting with 0x.</small>
              )}
            </label>
            <button
              type="submit"
              className="btn btn-accent"
              disabled={status === 'working' || !HASH.test(typed.trim())}
            >
              {status === 'working' ? 'Checking…' : 'Check hash'}
              <span className="btn-line" />
            </button>
          </form>
        )}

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
                (mode === 'hash'
                  ? 'No dataset with this hash exists. Check that you copied all of it, or the dataset was never registered.'
                  : 'No dataset with this fingerprint exists. Either it was never registered, or the file has been changed (even one value).')}
            </p>

            <DatasetFacts result={result} info={info} />

            {info && <VersionHistory info={info} />}

            {kind === 'missing' && file && <WhatChanged key={result.hash} file={file} />}

            {kind === 'missing' && mode === 'file' && (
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
