import axios from 'axios'
import { useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { errorMessage } from '../api/client'
import {
  checkDataset,
  datasetVersions,
  registerDataset,
  type CheckResult,
  type Registered,
  type VersionInfo,
} from '../api/datasets'
import { short } from '../chain/registry'
import Copy from '../site/Copy'
import { niceDate } from '../site/format'
import SlideToCommit from '../site/SlideToCommit'
import { useToast } from '../site/Toast'

const MAX_NAME = 120
const MAX_DESCRIPTION = 1000
const HASH = /^0x[0-9a-fA-F]{64}$/

// Two different things a researcher can do here:
//   new      -> a dataset nobody has registered before
//   version  -> an updated version of a registered dataset (needs the original's hash)
type Mode = 'new' | 'version'

// What we found out about the hash typed into "Hash of the original dataset":
// we look it up by ourselves the moment it is complete.
type Lookup =
  | { state: 'idle' }
  | { state: 'searching' }
  | { state: 'found'; info: VersionInfo }
  | { state: 'missing' }
  | { state: 'failed' }

const HASH_LENGTH = 66 // "0x" and then 64 letters and numbers

// Tells the researcher, while typing, what is wrong with the hash so far (null = nothing wrong yet).
function hashProblem(hash: string): string | null {
  if (!hash) return null
  if (hash !== '0' && !/^0x[0-9a-fA-F]*$/.test(hash))
    return 'Please enter a correct hash: it starts with 0x and then has only the numbers 0 to 9 and the letters a to f.'
  if (hash.length < HASH_LENGTH)
    return `Too short: ${hash.length} of ${HASH_LENGTH} characters. A hash is 0x followed by 64 letters and numbers. Please enter a correct hash.`
  if (hash.length > HASH_LENGTH)
    return `Too long: ${hash.length} characters, but a hash has ${HASH_LENGTH} (0x followed by 64 letters and numbers). Please enter a correct hash.`
  return null
}

export default function Register() {
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(0) // to ignore answers to out-of-date checks

  const [mode, setMode] = useState<Mode>('new')
  const [originalHash, setOriginalHash] = useState('')
  const [lookup, setLookup] = useState<Lookup>({ state: 'idle' })
  const lookupId = useRef(0) // to ignore answers to out-of-date lookups
  const [dragging, setDragging] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [check, setCheck] = useState<CheckResult | null>(null)
  const [checking, setChecking] = useState(false)
  const [problem, setProblem] = useState('') // why the file or the hash cannot be used
  const [unrelated, setUnrelated] = useState(false) // ...because the file is not close enough to be a version
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [description, setDescription] = useState('')
  const [rowsPublic, setRowsPublic] = useState(false)
  const [busy, setBusy] = useState(false)
  const [commitError, setCommitError] = useState('')
  const [done, setDone] = useState<Registered | null>(null)

  async function runCheck(next: File, parentHash?: string) {
    const id = ++latest.current
    setChecking(true)
    setProblem('')
    setUnrelated(false)
    setCommitError('')
    try {
      const result = await checkDataset(next, parentHash)
      if (id !== latest.current) return
      setCheck(result)
    } catch (e) {
      if (id !== latest.current) return
      setCheck(null)
      setProblem(errorMessage(e, 'Could not check the file.'))
      setUnrelated(axios.isAxiosError(e) && e.response?.data?.code === 'not_related')
    } finally {
      if (id === latest.current) setChecking(false)
    }
  }

  // Look at the file for the chosen mode. In "version" mode that needs a full hash first.
  function analyse(next: File | null, nextMode: Mode, hash: string) {
    if (!next) return
    if (nextMode === 'new') return void runCheck(next)
    if (HASH.test(hash)) return void runCheck(next, hash)
    latest.current++ // forget any check still on its way
    setCheck(null)
    setChecking(false)
    setProblem('')
    setUnrelated(false)
  }

  function chooseFile(next: File) {
    setFile(next)
    setCheck(null)
    setDone(null)
    if (!nameTouched) setName(next.name.replace(/\.csv$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, MAX_NAME))
    analyse(next, mode, originalHash)
  }

  function chooseMode(next: Mode) {
    if (next === mode) return
    setMode(next)
    setCommitError('')
    analyse(file, next, originalHash)
  }

  // Look the original up as soon as its hash is complete, so the researcher sees at once
  // which dataset it is (or that there is none), without pressing anything.
  async function findOriginal(hash: string) {
    const id = ++lookupId.current
    if (!HASH.test(hash)) return void setLookup({ state: 'idle' })
    setLookup({ state: 'searching' })
    try {
      const info = await datasetVersions(hash.toLowerCase())
      if (id === lookupId.current) setLookup(info ? { state: 'found', info } : { state: 'missing' })
    } catch {
      if (id === lookupId.current) setLookup({ state: 'failed' })
    }
  }

  function changeHash(value: string) {
    let hash = value.trim()
    if (/^[0-9a-fA-F]{64}$/.test(hash)) hash = `0x${hash}` // a hash pasted without its 0x
    setOriginalHash(hash)
    void findOriginal(hash)
    analyse(file, 'version', hash)
  }

  // "This file is really a version of that dataset": jump to version mode with its original's hash
  function useOriginal(hash: string) {
    setMode('version')
    setOriginalHash(hash)
    void findOriginal(hash)
    analyse(file, 'version', hash)
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    const dropped = e.dataTransfer.files[0]
    if (dropped) chooseFile(dropped)
  }

  async function commit() {
    if (!file || !canSlide || busy) return
    setBusy(true)
    setCommitError('')
    try {
      const dataset = await registerDataset(file, {
        name: name.trim(),
        description: description.trim(),
        parentHash: mode === 'version' ? originalHash : undefined,
        rowsPublic: rowsPublic && !rowsLocked,
      })
      setDone(dataset)
      toast(dataset.version ? 'Version registered' : 'Dataset registered')
    } catch (e) {
      if (axios.isAxiosError(e) && e.response?.status === 409) {
        // someone registered it first, or the file turned out to need a version: look again
        setCommitError(String(e.response.data?.detail ?? 'This file cannot be registered as it is.'))
        analyse(file, mode, originalHash)
      } else {
        setCommitError(errorMessage(e, 'Could not register the dataset.'))
      }
    } finally {
      setBusy(false)
    }
  }

  function startOver() {
    latest.current++
    lookupId.current++
    setLookup({ state: 'idle' })
    setFile(null)
    setCheck(null)
    setMode('new')
    setOriginalHash('')
    setName('')
    setNameTouched(false)
    setDescription('')
    setRowsPublic(false)
    setDone(null)
    setProblem('')
    setUnrelated(false)
    setCommitError('')
  }

  const wanted = mode === 'version' ? 'version' : 'new'
  // v1's choice rules its versions: if v1 did not allow it, the box stays unticked
  const rowsLocked = mode === 'version' && check?.rows_public_allowed === false
  const canSlide = Boolean(file && check?.can_register && check.status === wanted && name.trim())
  const hashMessage = mode === 'version' ? hashProblem(originalHash) : null

  return (
    <section className="page-hero register">
      <h1 className="page-h1">
        Register
        <span className="step">{mode === 'version' ? 'a version' : 'a dataset'}</span>
      </h1>
      <p className="page-p">
        Choose your CSV. We work out its fingerprint, check it against the datasets already registered, and save the
        fingerprint on the blockchain. Your file is read once and never stored.
      </p>

      {done ? (
        <div className="result good" role="status">
          <h2>{done.version ? `Registered as version ${done.version}` : 'Registered'}</h2>
          <p>
            “{done.name}” is now on the blockchain
            {done.version ? ` as version ${done.version}` : ''}. Anyone can verify this exact file from now on.
          </p>
          <dl className="facts">
            <dt>File hash</dt>
            <dd title={done.file_hash}>
              {short(done.file_hash, 14, 10)}
              <Copy value={done.file_hash} label="file hash" />
            </dd>
            <dt>Rows</dt>
            <dd>{done.row_count}</dd>
            <dt>Registered</dt>
            <dd>{niceDate(done.registered_at)}</dd>
            <dt>Block</dt>
            <dd>{done.block_number}</dd>
            <dt>Row details</dt>
            <dd>{done.rows_public ? 'Public: anyone can see which rows of a file differ' : 'Private'}</dd>
          </dl>
          <div className="result-actions">
            <Link className="btn btn-dark" to="/profile">
              View my datasets
            </Link>
            <button type="button" className="btn btn-dark" onClick={startOver}>
              Register another
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="mode-switch" role="group" aria-label="What do you want to register?">
            <button
              type="button"
              className={`mode${mode === 'new' ? ' on' : ''}`}
              aria-pressed={mode === 'new'}
              onClick={() => chooseMode('new')}
            >
              <strong>Register a new dataset</strong>
              <small>A dataset that is not registered yet</small>
            </button>
            <button
              type="button"
              className={`mode${mode === 'version' ? ' on' : ''}`}
              aria-pressed={mode === 'version'}
              onClick={() => chooseMode('version')}
            >
              <strong>Register a version</strong>
              <small>An update of a dataset that is already registered</small>
            </button>
          </div>

          {mode === 'version' && (
            <>
              <label className="field original-field">
                <span>Hash of the original dataset (v1)</span>
                <input
                  type="text"
                  value={originalHash}
                  placeholder="0x…"
                  spellCheck={false}
                  autoComplete="off"
                  aria-invalid={hashMessage !== null}
                  onChange={e => changeHash(e.target.value)}
                />
                {hashMessage ? (
                  <small className="field-error" role="alert">
                    {hashMessage}
                  </small>
                ) : (
                  lookup.state === 'idle' && (
                    <small>
                      Paste the file hash of the first version. You can copy it from the version history on the Verify
                      page, or from your profile if it is your own dataset.
                    </small>
                  )
                )}
              </label>
              <OriginalStatus lookup={lookup} onRetry={() => void findOriginal(originalHash)} />
            </>
          )}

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
                const chosen = e.target.files?.[0]
                if (chosen) chooseFile(chosen)
                e.target.value = ''
              }}
            />
            <strong>{checking ? 'Checking…' : file?.name || 'Drop a CSV file here'}</strong>
            <span>
              {checking
                ? 'Fingerprinting and comparing with registered datasets'
                : file
                  ? 'or click to choose another'
                  : 'or click to choose a file'}
            </span>
          </div>

          {problem && !(mode === 'version' && lookup.state === 'missing') && (
            <div className="result bad" role="alert">
              <h2>Cannot continue</h2>
              <p>{problem}</p>
              {unrelated && (
                <button type="button" className="btn btn-dark" onClick={() => chooseMode('new')}>
                  Register it as a new dataset instead
                </button>
              )}
            </div>
          )}

          {mode === 'version' && file && !HASH.test(originalHash) && !problem && (
            <p className="field-hint wait-hint">Paste the hash of the original dataset above to continue.</p>
          )}

          {check && !checking && <CheckCard check={check} mode={mode} onUseOriginal={useOriginal} />}

          {file && check?.status === wanted && (
            <form className="register-form" onSubmit={e => e.preventDefault()}>
              <label className="field">
                <span>Name</span>
                <input
                  type="text"
                  value={name}
                  maxLength={MAX_NAME}
                  placeholder="e.g. Karachi daily weather 2025"
                  onChange={e => {
                    setName(e.target.value)
                    setNameTouched(true)
                  }}
                />
                <small>This is saved on the blockchain for good and cannot be changed later.</small>
              </label>

              <label className="field">
                <span>
                  Description <em>(optional)</em>
                </span>
                <textarea
                  value={description}
                  maxLength={MAX_DESCRIPTION}
                  rows={3}
                  placeholder={
                    mode === 'version' ? 'What changed in this version…' : 'What is in this dataset, where it came from…'
                  }
                  onChange={e => setDescription(e.target.value)}
                />
              </label>

              <label className={`check-field${rowsLocked ? ' locked' : ''}`}>
                <input
                  type="checkbox"
                  checked={rowsPublic && !rowsLocked}
                  disabled={rowsLocked}
                  onChange={e => setRowsPublic(e.target.checked)}
                />
                <span>
                  <strong>Allow others to see which rows changed</strong>
                  {rowsLocked ? (
                    <small className="check-note">
                      Not ticked, and it cannot be: {check?.original?.mine ? 'you' : 'the owner of the original (v1)'}{' '}
                      did not allow this for the original. So {check?.original?.mine ? 'only you' : 'only they'} can see
                      which rows changed in this version.
                    </small>
                  ) : (
                    <>
                      <small>
                        We publish a scrambled fingerprint of every row (never the rows themselves) and save one summary
                        of them on the blockchain. Anyone can then drop a file on the Verify page and see, in their own
                        browser, which of its rows differ from this dataset. Leave it unticked if your rows are easy to
                        guess (for example only yes/no answers or short codes), because someone could test guesses
                        against the list. It cannot be changed later.
                      </small>
                      {mode === 'version' && (
                        <small className="check-note">
                          Either way, you and the owner of the original (v1) can see the row numbers that changed in your
                          version. Tick it to let everyone else see them too.
                        </small>
                      )}
                    </>
                  )}
                </span>
              </label>

              {commitError && (
                <p className="auth-error" role="alert">
                  {commitError}
                </p>
              )}

              <SlideToCommit
                label={mode === 'version' ? 'Slide to register version' : 'Slide to register'}
                busyLabel="Writing to the blockchain…"
                disabled={!canSlide}
                busy={busy}
                onCommit={() => void commit()}
              />
              {!name.trim() && <p className="field-hint">Give the dataset a name to continue.</p>}
            </form>
          )}
        </>
      )}
    </section>
  )
}

// The box that says what will happen to the chosen file.
// Right under the hash box: which dataset is that hash? (shown the moment the hash is complete)
function OriginalStatus({ lookup, onRetry }: { lookup: Lookup; onRetry: () => void }) {
  if (lookup.state === 'idle') return null
  if (lookup.state === 'searching')
    return (
      <div className="hash-status" role="status">
        <small>Looking for this dataset…</small>
      </div>
    )
  if (lookup.state === 'missing')
    return (
      <div className="hash-status bad" role="alert">
        <strong>No dataset found</strong>
        <p>No registered dataset has this hash. Check that you copied the hash of the original dataset.</p>
      </div>
    )
  if (lookup.state === 'failed')
    return (
      <div className="hash-status bad" role="alert">
        <strong>Could not look it up</strong>
        <p>We could not reach the server just now. Please try again in a moment.</p>
        <button type="button" className="btn btn-dark" onClick={onRetry}>
          Try again
        </button>
      </div>
    )

  const { info } = lookup
  const original = info.versions.find(v => v.version === 1) ?? info.versions[0]
  const pasted = info.versions.find(v => v.is_this)
  return (
    <div className="hash-status good" role="status">
      <small>Original dataset found</small>
      <strong>{original.name}</strong>
      <small>
        by {original.owner_name}
        {original.mine ? ' (you)' : ''} · registered {niceDate(original.registered_at)} ·{' '}
        {info.total === 1 ? '1 version so far' : `${info.total} versions so far`}
      </small>
      {pasted && pasted.version !== 1 && (
        <p>
          The hash you pasted is version {pasted.version}. Your file will be registered as a new version based on the
          original (v1) shown here.
        </p>
      )}
      {original.status === 'revoked' && (
        <p>This dataset is revoked at the moment, but you can still register a version of it.</p>
      )}
    </div>
  )
}

function CheckCard({
  check,
  mode,
  onUseOriginal,
}: {
  check: CheckResult
  mode: Mode
  onUseOriginal: (originalHash: string) => void
}) {
  const facts = (
    <dl className="facts">
      <dt>File hash</dt>
      <dd title={check.file_hash}>
        {short(check.file_hash, 14, 10)}
        <Copy value={check.file_hash} label="file hash" />
      </dd>
      <dt>Rows</dt>
      <dd>{check.row_count}</dd>
    </dl>
  )
  const by = (d: { mine: boolean; owner_name: string }) => (d.mine ? 'by you' : `by ${d.owner_name}`)

  if (check.status === 'duplicate' && check.existing) {
    return (
      <div className="result bad" role="status">
        <h2>Already registered</h2>
        <p>
          This exact file is already on the blockchain as “{check.existing.name}”
          {check.existing.mine ? ' (yours)' : ` by ${check.existing.owner_name}`}, registered on{' '}
          {niceDate(check.existing.registered_at)}. The same file cannot be registered twice.
        </p>
        {facts}
        <Link className="btn btn-dark" to="/verify">
          Verify a file
        </Link>
      </div>
    )
  }

  // too close to an existing dataset to be registered the way the researcher chose
  if (check.status === 'version_required' && check.match && check.original) {
    const m = check.match
    const o = check.original
    return (
      <div className="result warn" role="status">
        <h2>This looks like a version</h2>
        <p>
          {m.percent}% of this file’s rows are the same as “{m.name}” ({m.version ? `version ${m.version}, ` : ''}
          {by(m)}).{' '}
          {mode === 'new'
            ? 'A file that similar cannot be registered as a new dataset. '
            : 'It does not belong to the dataset whose hash you gave. '}
          Register it as a version of “{o.name}” ({by(o)}) instead.
        </p>
        {facts}
        <dl className="facts">
          <dt>Original (v1)</dt>
          <dd title={o.file_hash}>
            {short(o.file_hash, 14, 10)}
            <Copy value={o.file_hash} label="original hash" />
          </dd>
        </dl>
        <button type="button" className="btn btn-dark" onClick={() => onUseOriginal(o.file_hash)}>
          Register it as a version of “{o.name}”
        </button>
      </div>
    )
  }

  if (check.status === 'version' && check.parent && check.original) {
    const p = check.parent
    const o = check.original
    return (
      <div className="result good" role="status">
        <h2>Ready: version {check.next_version}</h2>
        <p>
          This will be registered as version {check.next_version} of “{o.name}” ({by(o)}).
          {p.percent !== undefined && ` ${p.percent}% of its rows are the same as the original.`}
          {!o.mine && ` ${o.owner_name} will be notified.`}
        </p>
        {facts}
      </div>
    )
  }

  return (
    <div className="result good" role="status">
      <h2>Ready: a new dataset</h2>
      <p>
        This file does not closely match any registered dataset, so it will be registered as a new, independent dataset.
      </p>
      {facts}
    </div>
  )
}
