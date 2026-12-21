import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { datasetVersions, type VersionInfo } from '../api/datasets'
import { CHAIN } from '../chain/config'
import { verifyOnChain, type VerifyResult } from '../chain/registry'
import { DatasetFacts, VersionHistory } from './DatasetFacts'

// The card that opens over the page when you press "View file info".
// It shows what the Verify page shows for the same file: it asks the blockchain
// (the real record) and our server (version history).

interface FileInfoProps {
  hash: string
  onClose: () => void
}

export default function FileInfo({ hash, onClose }: FileInfoProps) {
  const closeButton = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  const [result, setResult] = useState<VerifyResult | null>(null)
  const [info, setInfo] = useState<VersionInfo | null>(null)
  const [error, setError] = useState('')

  // focus, Esc to close, no page scrolling behind the card
  useEffect(() => {
    closeButton.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current()
    document.addEventListener('keydown', onKey)
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = before
    }
  }, [])

  // the details themselves
  useEffect(() => {
    let cancelled = false
    verifyOnChain(hash)
      .then(found => !cancelled && setResult(found))
      .catch(
        () =>
          !cancelled && setError(`Could not reach the blockchain (${CHAIN.name} at ${CHAIN.rpcUrl}). Is the node running?`),
      )
    // if our server cannot give the history, the blockchain answer still stands
    datasetVersions(hash)
      .then(found => !cancelled && setInfo(found))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [hash])

  const kind = !result ? null : !result.exists ? 'missing' : result.revoked ? 'revoked' : 'ok'

  return createPortal(
    <div className="fileinfo-backdrop" onClick={onClose}>
      <div
        className={`fileinfo result ${kind === 'revoked' ? 'warn' : kind === 'missing' || error ? 'bad' : 'good'}`}
        role="dialog"
        aria-modal="true"
        aria-label="File information"
        onClick={e => e.stopPropagation()}
      >
        <button ref={closeButton} type="button" className="drawer-x fileinfo-x" aria-label="Close" onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        {error ? (
          <>
            <h2>Could not load</h2>
            <p>{error}</p>
          </>
        ) : !result ? (
          <>
            <h2>Loading…</h2>
            <p>Asking the blockchain.</p>
          </>
        ) : (
          <>
            <h2>
              {kind === 'ok' && 'Registered dataset'}
              {kind === 'revoked' && 'Registered, but revoked'}
              {kind === 'missing' && 'Not found on the blockchain'}
            </h2>
            <p>
              {kind === 'ok' && 'This dataset is registered on the blockchain.'}
              {kind === 'revoked' && 'This file was registered, but its owner has withdrawn it.'}
              {kind === 'missing' &&
                'We have this dataset in our list, but the blockchain does not know it. This can happen on a local test chain that was restarted.'}
            </p>
            <DatasetFacts result={result} info={info} />
            {info && <VersionHistory info={info} />}
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
