import { Link } from 'react-router-dom'
import { Brand } from './Brand'

const YEAR = new Date().getFullYear()

export function Footer() {
  return (
    <footer>
      <div className="container footer-grid">
        <div><Brand /><p>Smart ride request management for drivers.</p></div>
        <div><b>Explore</b><Link to="/#features">Features</Link><Link to="/pricing">Pricing</Link><Link to="/download">Download</Link></div>
        <div><b>Support</b><Link to="/contact">Contact</Link><Link to="/faq">FAQ</Link></div>
        <div><b>Legal</b><Link to="/privacy">Privacy Policy</Link><Link to="/terms">Terms of Service</Link></div>
      </div>
      <div className="container footer-bottom"><span>© {YEAR} RideAssist</span><span>Android application</span></div>
    </footer>
  )
}
