import { Route as RouteIcon, ShieldCheck } from 'lucide-react'

export function PhonePreview() {
  return (
    <div className="phone-wrap" aria-label="Illustrative RideAssist app interface preview">
      <div className="phone-glow" />
      <div className="phone">
        <div className="phone-speaker" />
        <div className="phone-screen">
          <div className="phone-top"><span>9:41</span><span>● ●●</span></div>
          <div className="app-head"><span className="app-logo"><RouteIcon size={15} /></span><b>RideAssist</b><span className="status-dot" /></div>
          <div className="assistant-card">
            <div><span className="eyebrow">Assistant status</span><strong>Ready</strong></div>
            <span className="toggle on"><i /></span>
          </div>
          <div className="filter-card">
            <div className="filter-head"><span>Ride preferences</span><ShieldCheck size={16} /></div>
            <div className="metric"><span>Minimum fare</span><strong>₹350</strong></div>
            <div className="metric"><span>Maximum pickup</span><strong>5 km</strong></div>
            <div className="metric"><span>Acceptance timer</span><strong>8 sec</strong></div>
          </div>
          <button className="phone-button" type="button" tabIndex={-1}>Review preferences</button>
        </div>
      </div>
    </div>
  )
}
