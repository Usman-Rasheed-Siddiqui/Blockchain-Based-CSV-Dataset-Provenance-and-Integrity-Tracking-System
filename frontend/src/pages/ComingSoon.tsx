import { Link } from 'react-router'

// A simple page for things that are not built yet (Register, 404).
// The header and footer come from Layout.

interface ComingSoonProps {
  first: string
  second: string
  text: string
}

export default function ComingSoon({ first, second, text }: ComingSoonProps) {
  return (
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
  )
}
