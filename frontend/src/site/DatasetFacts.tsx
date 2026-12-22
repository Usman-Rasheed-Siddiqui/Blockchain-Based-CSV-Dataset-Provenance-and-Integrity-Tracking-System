import { useState } from 'react'
import { errorMessage } from '../api/client'
import { versionChanges, type VersionChanges, type VersionInfo, type VersionItem } from '../api/datasets'
import { cidOf, manifestLink } from '../chain/manifest'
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
          {thisVersion && (
            <>
              <dt>Row details</dt>
              <dd>
                {thisVersion.rows_public
                  ? 'Public: anyone can see which rows of a file differ'
                  : 'Private' + (thisVersion.based_on ? ' (the owner of v1 can still see the changes)' : '')}
              </dd>
            </>
          )}
          {/* the IPFS manifest is only useful to the person who registered the dataset */}
          {thisVersion?.mine && d.manifestURI && manifestLink(d.manifestURI) && (
            <>
              <dt>Manifest</dt>
              <dd title={d.manifestURI}>
                <a href={manifestLink(d.manifestURI)!} target="_blank" rel="noreferrer">
                  Open the information sheet on IPFS
                </a>{' '}
                <small>({short(cidOf(d.manifestURI) ?? '', 8, 6)})</small>
                <Copy value={d.manifestURI} label="IPFS address" />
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

const pluralRows = (n: number) => `${n} ${n === 1 ? 'row' : 'rows'}`

export function VersionHistory({ info }: { info: VersionInfo }) {
  if (info.total <= 1) return null
  const original = info.versions.find(v => v.version === 1)
  return (
    <div className="versions">
      <h3>Version history</h3>
      <p className="versions-note">This dataset has been updated. Each version below was registered on the blockchain.</p>
      {original?.mine ? (
        <p className="versions-note">
          You own the original (v1), so you can see how every version differs from it, whether or not its owner made the
          row details public.
        </p>
      ) : (
        original &&
        !original.rows_public && (
          <p className="versions-note">
            The owner of the original (v1) has not allowed others to see which rows changed, so only they can.
          </p>
        )
      )}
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
              {v.change && (
                <small>
                  {v.change.percent}% of the rows are the same as v1 · {pluralRows(v.change.added)} added ·{' '}
                  {pluralRows(v.change.removed)} removed
                </small>
              )}
            </span>
            {v.is_this && <span className="pill pill-ok">This file</span>}
            {v.status === 'revoked' && <span className="pill pill-warn">Revoked</span>}
            <Copy value={v.file_hash} label="file hash" />
            {v.can_see_changes && original && <ChangesPanel version={v} original={original} />}
          </li>
        ))}
      </ol>
    </div>
  )
}

// Which rows of a version are new, and which rows of v1 are missing from it. The server decides
// who gets this (see can_see_changes).
function ChangesPanel({ version, original }: { version: VersionItem; original: VersionItem }) {
  const theOriginal = original.mine ? 'your original' : 'the original (v1)'
  const whoCanSee = !original.rows_public
    ? 'Only the owner of v1 can see this.'
    : version.rows_public
      ? 'Anyone can see this, because the owners of v1 and of this version allowed it.'
      : 'Only the owner of v1 and the owner of this version can see this.'

  const [open, setOpen] = useState(false)
  const [data, setData] = useState<VersionChanges | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function toggle() {
    if (open) return setOpen(false)
    setOpen(true)
    if (data || busy) return
    setBusy(true)
    setError('')
    try {
      setData(await versionChanges(version.file_hash))
    } catch (e) {
      setError(errorMessage(e, 'Could not load the changes.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="changes">
      <button type="button" className="btn btn-dark" aria-expanded={open} onClick={() => void toggle()}>
        {open ? 'Hide changed rows' : 'See changed rows'}
      </button>
      {open && (
        <div className="changes-body">
          {busy && <p>Loading…</p>}
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          {data && (
            <>
              <p>
                Compared with {theOriginal}: {data.percent}% of the rows are the same ({data.shared} shared),{' '}
                {pluralRows(data.added_count)} added and {pluralRows(data.removed_count)} removed.
              </p>
              <RowNumbers
                title="New in this version (row numbers in this version’s file)"
                rows={data.added_rows}
                total={data.added_count}
              />
              <RowNumbers
                title={`In ${theOriginal} but missing here (row numbers in the v1 file)`}
                rows={data.removed_rows}
                total={data.removed_count}
              />
              <small className="changes-note">
                Row 1 is the header line. We only keep fingerprints, so we can tell you which rows differ, not what they
                said. If you have the files, open them in a spreadsheet and look at these rows. A row that was edited shows
                up once as removed and once as added. {whoCanSee}
              </small>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function RowNumbers({ title, rows, total }: { title: string; rows: number[]; total: number }) {
  return (
    <div>
      <strong>{title}</strong>
      <p className="row-numbers">
        {total === 0 ? 'None' : rows.join(', ')}
        {rows.length < total && ` … and ${total - rows.length} more`}
      </p>
    </div>
  )
}
