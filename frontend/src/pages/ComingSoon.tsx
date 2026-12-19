import { Link } from 'react-router'
import Shell from '../site/Shell'

// A simple page that uses the shared header and footer.
// Verify and Register use it until their real content is built.

interface ComingSoonProps {
  first: string
  second: string
  text: string
}

export default function ComingSoon({ first, second, text }: ComingSoonProps) {
  return (
    <Shell>
      <section className="page-hero">
        <h1 className="page-h1">
          {first}
          <span className="step">{second}</span>
        </h1>
        <p className="page-p">{text}</p>
        <Link className="btn btn-accent" to="/">
          Back to home
          <span className="btn-line" />
        </Link>
      </section>
    </Shell>
  )
}
