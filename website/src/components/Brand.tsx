import { Link } from 'react-router-dom'
import { Route as RouteIcon } from 'lucide-react'

export function Brand({ onClick }: { onClick?: () => void }) {
  return (
    <Link className="brand" to="/" aria-label="RideAssist home" onClick={onClick}>
      <span className="brand-mark"><RouteIcon size={20} /></span>
      <span>RIDEASSIST</span>
    </Link>
  )
}
