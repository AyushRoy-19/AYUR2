import { useEffect, useState, type ReactNode } from 'react'
import { GrainGradient } from '@paper-design/shaders-react'
import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'

const gradientColors = ['#082820', '#21886f', '#7cdcb5', '#123f31']

export default function AuthSectionOne({ title, description, children }: {
  title: string
  description: string
  children: ReactNode
}) {
  const [showGradient, setShowGradient] = useState(false)

  useEffect(() => {
    const settings = window.matchMedia('(min-width: 701px) and (prefers-reduced-motion: no-preference)')
    let canRender: boolean | undefined
    function syncGradient() {
      if (settings.matches) canRender ??= Boolean(document.createElement('canvas').getContext('webgl2'))
      setShowGradient(settings.matches && Boolean(canRender))
    }
    syncGradient()
    settings.addEventListener('change', syncGradient)
    return () => settings.removeEventListener('change', syncGradient)
  }, [])

  return <div className="auth-layout">
    <section className="auth-form-panel" aria-labelledby="auth-heading">
      <div className="auth-panel-content">
        <h1 id="auth-heading">{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
      </div>
    </section>
    <aside className="auth-art">
      {showGradient && <GrainGradient
        aria-hidden="true" className="auth-grain"
        shape="corners" colors={gradientColors} colorBack="#0a3126"
        speed={0.32} softness={0.6} intensity={0.55} noise={0.22}
        frame={2854.5} minPixelRatio={1}
      />}
      <div className="auth-art-content">
        <h2>Find medicine<br />closer to home.</h2>
        <Link className="auth-art-link" to="/#directory-heading">
          Browse nearby pharmacies <ArrowUpRight size={17} aria-hidden />
        </Link>
      </div>
    </aside>
  </div>
}
