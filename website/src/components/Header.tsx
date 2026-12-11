import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { Menu, X } from 'lucide-react'
import { Brand } from './Brand'

const links = [
  ['Features', '/#features'], ['How It Works', '/#how-it-works'], ['Platforms', '/#platforms'],
  ['Pricing', '/pricing'], ['Download', '/download'], ['Contact', '/contact'],
] as const

export function Header() {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)

  return (
    <header className="header" onKeyDown={(event) => { if (event.key === 'Escape') close() }}>
      <div className="container nav">
        <Brand onClick={close} />
        <nav className={open ? 'nav-links open' : 'nav-links'} aria-label="Primary navigation">
          {links.map(([label, href]) => href.startsWith('/#') ? (
            <Link key={label} to={href} onClick={close}>{label}</Link>
          ) : (
            <NavLink key={label} to={href} onClick={close}>{label}</NavLink>
          ))}
          <div className="mobile-actions">
            <Link className="button button-primary" to="/pricing" onClick={close}>Subscribe Now</Link>
          </div>
        </nav>
        <div className="nav-actions">
          <Link className="button button-primary" to="/pricing">Subscribe Now</Link>
        </div>
        <button className="menu-button" type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Toggle navigation">
          {open ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  )
}
