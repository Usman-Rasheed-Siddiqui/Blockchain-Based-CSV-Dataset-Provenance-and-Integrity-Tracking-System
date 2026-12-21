import { Link } from 'react-router'
import AutoVideo from '../site/AutoVideo'
import { ABOUT_VIDEO, CREATOR, CREATOR_URL } from '../site/config'

const STEPS = [
  {
    n: '01',
    title: 'Fingerprint',
    text: 'Your browser turns the CSV into a short unique code, called a hash. Change a single character in the file and the code changes completely.',
  },
  {
    n: '02',
    title: 'Register',
    text: 'The researcher registers the dataset on the website. The hash, the owner and the time are saved on the blockchain, where nobody can quietly edit them.',
  },
  {
    n: '03',
    title: 'Verify',
    text: 'Anyone drops a file on the Verify page. If its hash is on the chain, it is the original. If not, it was changed or never registered.',
  },
  {
    n: '04',
    title: 'Track versions',
    text: 'Made a new version? Register it with a link to the earlier one, and the whole history stays connected. Owners can also revoke a dataset.',
  },
]

const ON_CHAIN = [
  'The fingerprint (hash) of the file',
  'Who registered it, and when',
  'Name, description and row count',
  'A link to the earlier version, if any',
  'A Merkle root, to prove single rows',
]

const OFF_CHAIN = [
  'The CSV file itself',
  'Any of your rows or values',
  'Anything you did not choose to register',
]

const BUILT_WITH = ['Solidity', 'Hardhat', 'Ethers.js', 'React', 'Vite', 'Microsoft Azure']

export default function About() {
  return (
    <>
      {/* ============ INTRO ============ */}
      <section className="about about-top">
        <div className="about-left">
          <h1 className="about-h2">
            <span className="line">About</span>
            <span className="line step">Verichain</span>
          </h1>
          <p className="about-p">
            Research data gets copied, edited and shared again and again. Later, nobody can say which file is the
            original. Verichain fixes that by saving a fingerprint of each dataset on a blockchain, so anyone can
            check a file in seconds.
          </p>
          <Link className="btn btn-accent" to="/verify">
            Verify a file
            <span className="btn-line" />
          </Link>
        </div>

        <div className="about-right">
          <AutoVideo className="about-video" sources={ABOUT_VIDEO} />
          <div className="about-tint" />
        </div>
      </section>

      {/* ============ HOW IT WORKS ============ */}
      <section className="sec">
        <h2 className="sec-h2">
          How it
          <span className="step">works</span>
        </h2>
        <div className="how">
          {STEPS.map(s => (
            <article key={s.n} className="how-card">
              <span className="how-num">{s.n}</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ============ WHAT IS STORED ============ */}
      <section className="sec alt">
        <h2 className="sec-h2">
          What is
          <span className="step">stored</span>
        </h2>
        <p className="sec-p">
          Only a small record goes on the blockchain. Your data stays with you: files are hashed inside your browser and
          are never uploaded.
        </p>
        <div className="split">
          <div className="split-col">
            <h3>On the blockchain</h3>
            <ul className="list yes">
              {ON_CHAIN.map(t => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
          <div className="split-col">
            <h3>Never stored</h3>
            <ul className="list no">
              {OFF_CHAIN.map(t => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ============ BUILT WITH / STATUS ============ */}
      <section className="sec">
        <h2 className="sec-h2">
          Built
          <span className="step">with</span>
        </h2>
        <div className="chips">
          {BUILT_WITH.map(t => (
            <span key={t}>{t}</span>
          ))}
        </div>
        <p className="sec-p">
          Right now Verichain runs on a local test chain. Next up: storing row hashes on IPFS, alerts when a dataset
          looks like a copy of someone else&apos;s, and moving to a private blockchain hosted on Microsoft Azure. No
          coins, wallets or accounts are needed to use it.
        </p>
      </section>

      {/* ============ CREATOR + CTA ============ */}
      <section className="sec alt">
        <h2 className="sec-h2">
          Who built
          <span className="step">this</span>
        </h2>
        <p className="sec-p">
          Verichain is a student project by {CREATOR}, exploring how blockchain can make research data something you can
          trust.
        </p>
        <div className="cta-row">
          <Link className="btn btn-accent" to="/register">
            Register a dataset
            <span className="btn-line" />
          </Link>
          <a className="btn btn-creator on-light" href={CREATOR_URL} target="_blank" rel="noopener noreferrer">
            Visit the Creator
            <span className="arrow" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M7 17L17 7M9 7h8v8" />
              </svg>
            </span>
          </a>
        </div>
      </section>
    </>
  )
}
