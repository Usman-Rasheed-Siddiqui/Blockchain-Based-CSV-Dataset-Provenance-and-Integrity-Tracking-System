import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import {
  checkDataset,
  myDatasets,
  registerDataset,
  type CheckResult,
  type DatasetSummary,
  type MyDataset,
  type Registered,
} from '../api/datasets'
import { errorMessage } from '../api/client'
import axios from 'axios'
import { short } from '../chain/registry'
import Copy from '../site/Copy'
import { niceDate } from '../site/format'
import SlideToCommit from '../site/SlideToCommit'
import { useToast } from '../site/Toast'

const MAX_NAME = 120
const MAX_DESCRIPTION = 1000

// The dataset this file will be registered as a new version of.
type Parent = { file_hash: string; name: string }

export default function Register() {
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(0) // to ignore answers to out-of-date checks

  const [dragging, setDragging] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [check, setCheck] = useState<CheckResult | null>(null)
  const [checking, setChecking] = useState(false)
  const [problem, setProblem] = useState('') // why the file cannot be used at all
  const [parent, setParent] = useState<Parent | null>(null)
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [description, setDescription] = useState('')
  const [mine, setMine] = useState<MyDataset[]>([])
  const [busy, setBusy] = useState(false)
  const [commitError, setCommitError] = useState('')
  const [done, setDone] = useState<Registered | null>(null)

  // my own datasets, for the "is this a new version of one of mine?" list
  useEffect(() => {
    let cancelled = false
    myDatasets()
      .then(list => !cancelled && setMine(list.filter(d => d.status === 'active')))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [done])

  async function runCheck(next: File, parentHash?: string) {
    const id = ++latest.current
    setChecking(true)
    setProblem('')
    setCommitError('')
    try {
      const result = await checkDataset(next, parentHash)
      if (id !== latest.current) return
      setCheck(result)
    } catch (e) {
      if (id !== latest.current) return
      setCheck(null)
      setProblem(errorMessage(e, 'Could not check the file.'))
    } finally {
      if (id === latest.current) setChecking(false)
    }
  }

  function chooseFile(next: File) {
    setFile(next)
    setCheck(null)
    setParent(null)
    setDone(null)
    if (!nameTouched) setName(next.name.replace(/\.csv$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, MAX_NAME))
    void runCheck(next)
  }

  function chooseParent(next: Parent | null) {
    setParent(next)
    if (file) void runCheck(file, next?.file_hash)
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    const dropped = e.dataTransfer.files[0]
    if (dropped) chooseFile(dropped)
  }

  async function commit() {
    if (!file || !check?.can_register || !name.trim() || busy) return
    setBusy(true)
    setCommitError('')
    try {
      const dataset = await registerDataset(file, { name: name.trim(), description: description.trim(), parentHash: parent?.file_hash })
      setDone(dataset)
      toast('Dataset registered')
    } catch (e) {
      if (axios.isAxiosError(e) && e.response?.status === 409) {
        // someone registered it first, or the file turned out to need a version: look again
        setCommitError(String(e.response.data?.detail ?? 'This file cannot be registered as it is.'))
        void runCheck(file, parent?.file_hash)
      } else {
        setCommitError(errorMessage(e, 'Could not register the dataset.'))
      }
    } finally {
      setBusy(false)
    }
  }

  function startOver() {
    latest.current++
    setFile(null)
    setCheck(null)
    setParent(null)
    setName('')
    setNameTouched(false)
    setDescription('')
    setDone(null)
    setProblem('')
    setCommitError('')
  }

  const ownVersionValue = parent && mine.some(d => d.file_hash === parent.file_hash) ? parent.file_hash : ''
  const canSlide = Boolean(file && check?.can_register && name.trim())

  return (
    <section className="page-hero register">
      <h1 className="page-h1">
        Register
        <span className="step">a dataset</span>
      </h1>
      <p className="page-p">
        Choose your CSV. We work out its fingerprint, check it against the datasets already registered, and save the
        fingerprint on the blockchain. Your file is read once and never stored.
      </p>

      {done ? (
        <div className="result good" role="status">
          <h2>Registered</h2>
          <p>
            “{done.name}” is now on the blockchain
            {done.parent_id ? ' as a new version' : ''}. Anyone can verify this exact file from now on.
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
              {checking ? 'Fingerprinting and comparing with registered datasets' : file ? 'or click to choose another' : 'or click to choose a file'}
            </span>
          </div>

          {problem && (
            <div className="result bad" role="alert">
              <h2>Cannot use this file</h2>
              <p>{problem}</p>
            </div>
          )}

          {check && !checking && <CheckCard check={check} onPickMatch={m => chooseParent({ file_hash: m.file_hash, name: m.name })} />}

          {file && check?.can_register && (
            <form
              className="register-form"
              onSubmit={e => {
                e.preventDefault()
              }}
            >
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
                  placeholder="What is in this dataset, where it came from…"
                  onChange={e => setDescription(e.target.value)}
                />
              </label>

              {mine.length > 0 && check.status !== 'duplicate' && (
                <label className="field">
                  <span>
                    Is this a new version of one of your datasets? <em>(optional)</em>
                  </span>
                  <select
                    value={ownVersionValue}
                    onChange={e => {
                      const chosen = mine.find(d => d.file_hash === e.target.value)
                      chooseParent(chosen ? { file_hash: chosen.file_hash, name: chosen.name } : null)
                    }}
                  >
                    <option value="">No, this is a new dataset</option>
                    {mine.map(d => (
                      <option key={d.id} value={d.file_hash}>
                        Yes, a new version of “{d.name}”
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {commitError && (
                <p className="auth-error" role="alert">
                  {commitError}
                </p>
              )}

              <SlideToCommit
                label="Slide to register"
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
function CheckCard({ check, onPickMatch }: { check: CheckResult; onPickMatch: (match: DatasetSummary) => void }) {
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

  if (check.status === 'version_required' && check.match) {
    const m = check.match
    return (
      <div className="result warn" role="status">
        <h2>This has to be a new version</h2>
        <p>
          {m.percent}% of this file’s rows are the same as “{m.name}” {m.mine ? 'by you' : `by ${m.owner_name}`}. A file
          that similar cannot be registered as a separate dataset. Register it as a new version instead.
          {!m.mine && ' The owner will be notified.'}
        </p>
        {facts}
        <button type="button" className="btn btn-dark" onClick={() => onPickMatch(m)}>
          Register as a new version of “{m.name}”
        </button>
      </div>
    )
  }

  if (check.status === 'version' && check.parent) {
    const p = check.parent
    return (
      <div className="result good" role="status">
        <h2>Ready: a new version</h2>
        <p>
          This will be registered as a new version of “{p.name}” {p.mine ? 'by you' : `by ${p.owner_name}`}
          {p.percent !== undefined ? ` (${p.percent}% of the rows are shared)` : ''}.
          {!p.mine && ' The owner will be notified.'}
        </p>
        {facts}
      </div>
    )
  }

  return (
    <div className="result good" role="status">
      <h2>Ready: a new dataset</h2>
      <p>This file does not match any registered dataset closely, so it will be registered as a new, independent dataset.</p>
      {facts}
    </div>
  )
}
