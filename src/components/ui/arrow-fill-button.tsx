// Adapted from the supplied Hyperiux Vault component (https://vault.hyperiux.com).
import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

type Appearance = {
  children: ReactNode
  variant?: 'solid' | 'outline'
  size?: 'default' | 'compact'
}

type ButtonProps = Appearance & ComponentPropsWithoutRef<'button'>
type LinkProps = Appearance & ComponentPropsWithoutRef<typeof Link>

function ButtonContent({ children }: { children: ReactNode }) {
  return <>
    <span className="arrow-fill-label">{children}</span>
    <span className="arrow-fill-layer" aria-hidden="true" />
    <span className="arrow-fill-label arrow-fill-reveal" aria-hidden="true">{children}</span>
    <span className="arrow-fill-icon" aria-hidden="true">
      <ArrowRight className="arrow-fill-outgoing" size={16} strokeWidth={1.8} />
      <ArrowRight className="arrow-fill-incoming" size={16} strokeWidth={1.8} />
    </span>
  </>
}

export function ArrowFillButton({ children, variant = 'solid', size = 'default', className = '', type = 'button', ...props }: ButtonProps) {
  return <button {...props} type={type} className={`arrow-fill-button ${className}`} data-variant={variant} data-size={size}>
    <ButtonContent>{children}</ButtonContent>
  </button>
}

export function ArrowFillLink({ children, variant = 'solid', size = 'default', className = '', ...props }: LinkProps) {
  return <Link {...props} className={`arrow-fill-button ${className}`} data-variant={variant} data-size={size}>
    <ButtonContent>{children}</ButtonContent>
  </Link>
}
