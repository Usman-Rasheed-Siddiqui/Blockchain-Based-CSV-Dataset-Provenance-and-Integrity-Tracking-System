import { Link } from 'react-router'
import AutoVideo from '../site/AutoVideo'
import { ABOUT_VIDEO, HERO_VIDEO } from '../site/config'
import Shell from '../site/Shell'

export default function Home() {
  return (
    <Shell>
      {/* ============ HERO ============ */}
      <section className="hero">
        <AutoVideo className="hero-video" sources={HERO_VIDEO} />
        <div className="hero-scrim" />

        <h1 className="hero-h1">
          <span className="line">Trust</span>
          <span className="line">the</span>
          <span className="line">dataset</span>
          <span className="line step">behind</span>
          <span className="line step">your</span>
          <span className="line step accent">research</span>
        </h1>

        <div className="hero-cta">
          <Link className="btn btn-accent" to="/verify">
            Verify a file
            <span className="btn-line" />
          </Link>
        </div>
      </section>

      {/* ============ ABOUT ============ */}
      <section className="about" id="about">
        <div className="about-left">
          <h2 className="about-h2">
            <span className="line">About</span>
            <span className="line step">Verichain</span>
          </h2>
          <p className="about-p">
            Verichain saves a tamper-proof fingerprint of your CSV dataset on the blockchain. Anyone can later upload a
            file and see whether it is the original, which rows were changed, and how the dataset evolved across
            versions. Open, verifiable and free of middlemen.
          </p>
          <Link className="btn btn-accent" to="/register">
            Register a dataset
            <span className="btn-line" />
          </Link>
        </div>

        <div className="about-right">
          <AutoVideo className="about-video" sources={ABOUT_VIDEO} />
          <div className="about-tint" />
        </div>
      </section>
    </Shell>
  )
}
