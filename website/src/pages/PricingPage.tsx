import { Link } from 'react-router-dom'
import { Check } from 'lucide-react'
import { formatRupees, plans } from '../data/plans'

const included = ['Ride preference controls', 'Fare and distance filtering', 'Subscription activation', 'RideAssist account access']

export function PricingPage() {
  return (
    <main className="page">
      <section className="page-hero">
        <div className="container"><span className="eyebrow">Subscription plans</span><h1>Choose Your RideAssist Plan</h1><p>Activate RideAssist for the duration that works for you.</p></div>
      </section>
      <div className="container pricing-grid">
        {plans.map((plan) => (
          <article className={plan.id === 'yearly' ? 'plan-card featured' : 'plan-card'} key={plan.id}>
            {plan.id === 'yearly' && <div className="popular">Long-term plan</div>}
            <h2>{plan.name}</h2>
            <div className="plan-price"><sup>₹</sup>{plan.price.toLocaleString('en-IN')}</div>
            <p className="plan-duration">{plan.duration}</p>
            <ul>
              {included.map((item) => <li key={item}><Check size={17} /> {item}</li>)}
            </ul>
            <Link className="button button-primary plan-button" to={`/checkout?plan=${plan.id}`} aria-label={`Purchase ${plan.name} plan for ${formatRupees(plan.price)}`}>Purchase {plan.name}</Link>
          </article>
        ))}
      </div>
    </main>
  )
}
