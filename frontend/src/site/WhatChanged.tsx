import axios from 'axios'
import { useState } from 'react'
import { publicRows } from '../api/datasets'
import { fetchManifest } from '../chain/manifest'
import { short, verifyOnChain } from '../chain/registry'
import { compareRows, merkleRoot, readRows, type RowComparison } from '../chain/rows'

// "Which rows are different?" for a file that is not registered. Everything runs in this
// browser: it downloads the dataset's public row list, proves the list is the one the
// blockchain remembers, and compares. The file is never uploaded.

const HASH = /^0x[0-9a-fA-F]{64}$/
const SHOWN = 25

type Outcome =
  | { kind: 'problem'; message: string }
  | { kind: 'done'; name: string; hash: string; cmp: RowComparison; source: 'ipfs' | 'server' }

const clip = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n)}…` : s)

export default function WhatChanged({ file }: { file: File }) {
  const [hash, setHash] = useState('')
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [all, setAll] = useState(false)

  const wrong = hash !== '' && !HASH.test(hash)

  async function compare() {
    setBusy(true)
    setOutcome(null)
    setAll(false)
    const problem = (message: string) => setOutcome({ kind: 'problem', message })
    try {
      const wanted = hash.toLowerCase()
      const onChain = await verifyOnChain(wanted)
      if (!onChain.exists || !onChain.dataset) return problem('That dataset is not on the blockchain.')
      const chainRoot = onChain.dataset.merkleRoot

      // Where does the row list come from? IPFS first: the blockchain points to the dataset's
      // public information sheet there, so this works even if our server is down. If IPFS
      // cannot be reached (or the dataset has no sheet), our server gives the same list.
      let list: { salt: string; hashes: string[] } | null = null
      let source: 'ipfs' | 'server' = 'ipfs'
      const manifest = onChain.dataset.manifestURI ? await fetchManifest(onChain.dataset.manifestURI, wanted) : null
      if (manifest) {
        if (!manifest.rowDetails)
          return problem('The owner of that dataset has not allowed others to see which rows changed.')
        list = { salt: manifest.rowDetails.salt, hashes: manifest.rowDetails.rowHashes }
      } else {
        source = 'server'
        const fromServer = await publicRows(wanted)
        if (fromServer === null) return problem('We have no record of a dataset with that hash.')
        if (fromServer === 'not_public')
          return problem('The owner of that dataset has not allowed others to see which rows changed.')
        list = { salt: fromServer.salt, hashes: fromServer.hashes }
      }

      // Is this list really the one the blockchain remembers? The root on the chain is the proof,
      // wherever the list came from.
      if (!chainRoot || merkleRoot(list.hashes).toLowerCase() !== chainRoot.toLowerCase())
        return problem(
          'The row list we received does not match the fingerprint saved on the blockchain, so it cannot be trusted. Nothing was compared.',
        )

      const { rows } = readRows(new Uint8Array(await file.arrayBuffer()))
      if (rows.length === 0) return problem('Your file has no data rows to compare.')
      setOutcome({
        kind: 'done',
        name: onChain.dataset.name,
        hash: wanted,
        cmp: compareRows(rows, list.salt, list.hashes),
        source,
      })
    } catch (e) {
      problem(
        axios.isAxiosError(e)
          ? 'Could not reach the server to get the row list. Please try again.'
          : 'Could not read the blockchain or your file. Is the node running?',
      )
    } finally {
      setBusy(false)
    }
  }

  const cmp = outcome?.kind === 'done' ? outcome.cmp : null
  const shownRows = cmp ? (all ? cmp.different : cmp.different.slice(0, SHOWN)) : []

  return (
    <div className="whatchanged">
      <h3>Is this a changed copy of a registered dataset?</h3>
      <p className="versions-note">
        Paste the hash of the dataset you think it came from. Your browser compares the rows here. Your file is not
        uploaded. This only works for datasets whose owner allowed it.
      </p>
      <label className="field">
        <span>Hash of the registered dataset</span>
        <input
          type="text"
          value={hash}
          placeholder="0x…"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={wrong}
          onChange={e => {
            setHash(e.target.value.trim())
            setOutcome(null)
          }}
        />
        {wrong && (
          <small className="field-error">
            A file hash starts with 0x followed by 64 letters and numbers. Check that you copied all of it.
          </small>
        )}
      </label>
      <button type="button" className="btn btn-dark" disabled={!HASH.test(hash) || busy} onClick={() => void compare()}>
        {busy ? 'Comparing…' : 'Show what changed'}
      </button>

      {outcome?.kind === 'problem' && (
        <p className="auth-error" role="alert">
          {outcome.message}
        </p>
      )}

      {outcome?.kind === 'done' && cmp && (
        <div className="diff" role="status">
          <h4>
            Compared with “{outcome.name}” <small>({short(outcome.hash, 10, 8)})</small>
          </h4>
          <p>
            {cmp.different.length === 0 && cmp.missing === 0
              ? 'Every row is the same. Only the file itself differs (for example the row order, spacing, line endings or the file format), not the data.'
              : `${cmp.same} of your ${cmp.yourRows} rows are exactly in the registered dataset. ${cmp.different.length} of yours ${cmp.different.length === 1 ? 'is' : 'are'} different or new, and ${cmp.missing} registered ${cmp.missing === 1 ? 'row is' : 'rows are'} not in your file.`}
          </p>
          {cmp.different.length > 0 && (
            <>
              <p className="versions-note">
                Rows in your file that are not in the registered dataset (row 1 is the header line):
              </p>
              <ul className="diff-rows" tabIndex={0} aria-label="Rows that differ (scrollable list)">
                {shownRows.map(r => (
                  <li key={r.number}>
                    <span className="v-num">row {r.number}</span>
                    <code>{clip(r.text)}</code>
                  </li>
                ))}
              </ul>
              {cmp.different.length > SHOWN && !all && (
                <button type="button" className="btn btn-dark" onClick={() => setAll(true)}>
                  Show all {cmp.different.length}
                </button>
              )}
            </>
          )}
          <p className="versions-note">
            {outcome.source === 'ipfs'
              ? 'The row list was read from IPFS and checked against the blockchain. '
              : 'The row list was read from our server and checked against the blockchain. '}
            We only keep fingerprints, so we cannot show what a changed row used to say. A row that was edited counts as
            one different row and one missing row.
          </p>
        </div>
      )}
    </div>
  )
}
