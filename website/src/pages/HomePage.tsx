import { Link } from 'react-router-dom'
import { ArrowRight, Check, ChevronRight, Download, Route as RouteIcon, ShieldCheck, Smartphone } from 'lucide-react'
import { PhonePreview } from '../components/PhonePreview'
import { SectionTitle } from '../components/SectionTitle'
import { features, platforms, steps } from '../data/features'
import { formatRupees, plans } from '../data/plans'

const lowestPrice = Math.min(...plans.map((plan) => plan.price))

export function HomePage() {
  return (
    <main>
      <section className="hero-section">
        <div className="container hero-grid">
          <div className="hero-copy">
            <div className="hero-badge"><span /> Smart ride request management</div>
            <h1>Smarter Rides.<br /><em>Faster Decisions.</em></h1>
            <p>RideAssist helps drivers manage incoming ride requests through configurable fare filtering, ride preferences and convenient automation.</p>
            <div className="hero-actions">
              <Link className="button button-primary button-large" to="/download"><Download size={18} /> Download RideAssist</Link>
              <Link className="button button-secondary button-large" to="#features">Explore Features <ArrowRight size={18} /></Link>
            </div>
            <div className="hero-trust"><Check size={16} /> Android app <span /><ShieldCheck size={16} /> Secure activation</div>
          </div>
          <PhonePreview />
        </div>
      </section>

      <section className="intro-section" id="features">
        <div className="container">
          <SectionTitle eyebrow="Built for control" title="Take Control of Your Ride Preferences" text="Review the ride requests that matter, with preferences you can configure for your own routine." />
          <div className="feature-grid">
            {features.map(({ icon: Icon, title, text }) => (
              <article className="feature-card" key={title}>
                <div className="feature-icon"><Icon size={21} /></div>
                <h3>{title}</h3>
                <p>{text}</p>
                <ChevronRight className="feature-arrow" size={18} />
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="steps-section" id="how-it-works">
        <div className="container">
          <SectionTitle eyebrow="Get started" title="From download to activation" />
          <div className="steps-grid">
            {steps.map(([number, title, text]) => (
              <article className="step-card" key={number}>
                <span>{number}</span><h3>{title}</h3><p>{text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="platform-section" id="platforms">
        <div className="container platform-grid">
          <div>
            <SectionTitle eyebrow="Platform flexibility" title="Designed around the apps you already use" text="Friendly labels help identify the third-party ride apps below. RideAssist is independent and is not affiliated with these services." />
          </div>
          <div className="platform-list">
            {platforms.map((name) => (
              <div className="platform-item" key={name}>
                <span className="platform-icon"><Smartphone size={18} /></span>
                <b>{name}</b>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="pricing-preview">
        <div className="container pricing-banner">
          <div><span className="eyebrow">Simple subscriptions</span><h2>Choose the plan that fits your schedule.</h2></div>
          <div className="banner-price"><span>Plans from</span><strong>{formatRupees(lowestPrice)}</strong></div>
          <Link className="button button-white" to="/pricing">View Pricing <ArrowRight size={18} /></Link>
        </div>
      </section>

      <section className="final-cta">
        <div className="container final-cta-inner">
          <div className="cta-icon"><RouteIcon size={28} /></div>
          <h2>Make Every Ride Decision Smarter</h2>
          <p>Download RideAssist and activate a plan when you are ready.</p>
          <div className="hero-actions centered">
            <Link className="button button-primary button-large" to="/download"><Download size={18} /> Download App</Link>
            <Link className="button button-secondary button-large" to="/pricing">Subscribe Now</Link>
          </div>
        </div>
      </section>
    </main>
  )
}
