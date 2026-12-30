import type { ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function AuthSectionOne({ title, description, children }: {
  title: string
  description: string
  children: ReactNode
}) {
  return <div className="auth-layout">
    <section className="auth-form-panel" aria-labelledby="auth-heading">
      <div className="auth-panel-content">
        <h1 id="auth-heading">{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
      </div>
    </section>
    <aside className="auth-art">
      <div className="auth-art-content">
        <h2>Find medicine<br />closer to home.</h2>
        <Link className="auth-art-link" to="/#directory-heading">
          Browse nearby pharmacies <ArrowUpRight size={17} aria-hidden />
        </Link>
      </div>
    </aside>
  </div>
}
