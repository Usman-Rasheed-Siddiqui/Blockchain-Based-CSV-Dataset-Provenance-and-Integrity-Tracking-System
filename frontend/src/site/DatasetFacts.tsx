import type { VersionInfo } from '../api/datasets'
import { short, type VerifyResult } from '../chain/registry'
import Copy from './Copy'
import { niceDate } from './format'

// The details of a registered dataset. The Verify page and the "View file info"
// card both show exactly this, so the two can never disagree.

const fmt = (d: Date) => d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

interface FactsProps {
  result: VerifyResult
  info: VersionInfo | null // version information from our server (may be missing)
}

export function DatasetFacts({ result, info }: FactsProps) {
  const d = result.dataset
  const thisVersion = info?.versions.find(v => v.is_this)

  return (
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
  )
}

export function VersionHistory({ info }: { info: VersionInfo }) {
  if (info.total <= 1) return null
  return (
    <div className="versions">
      <h3>Version history</h3>
      <p className="versions-note">This dataset has been updated. Each version below was registered on the blockchain.</p>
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
  )
}
