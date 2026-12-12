import { Link } from 'react-router-dom'

export function PrivacyPolicyPage() {
  return (
    <main className="page">
      <section className="page-hero">
        <div className="container">
          <span className="eyebrow">Legal</span>
          <h1>Privacy Policy</h1>
          <p>How RideAssist handles driver, payment, and notification data.</p>
        </div>
      </section>
      <div className="container" style={{ paddingBlock: '2rem', maxWidth: '48rem', display: 'grid', gap: '1rem' }}>
        <p>
          RideAssist processes ride notification metadata strictly to evaluate your configured fare and route preferences.
          Sensitive account credentials and tokens are encrypted and stored using platform security controls.
        </p>
        <p>
          Website subscription payments are processed securely through Razorpay. RideAssist stores order references,
          payment verification status, and coupon delivery records without storing raw card or UPI credentials.
        </p>
        <p>
          For account deletion or privacy inquiries, contact our team via the{' '}
          <Link to="/contact">Support page</Link>.
        </p>
      </div>
    </main>
  )
}

export function TermsOfServicePage() {
  return (
    <main className="page">
      <section className="page-hero">
        <div className="container">
          <span className="eyebrow">Legal</span>
          <h1>Terms of Service</h1>
          <p>Terms governing the RideAssist Android companion and subscription plans.</p>
        </div>
      </section>
      <div className="container" style={{ paddingBlock: '2rem', maxWidth: '48rem', display: 'grid', gap: '1rem' }}>
        <p>
          RideAssist is an independent driver companion application that reads ride notifications with your explicit
          permission and compares them against your chosen fare and route rules.
        </p>
        <p>
          Subscriptions purchased on this website issue a single-use 6-digit activation coupon valid for the selected
          plan duration once redeemed in the RideAssist Android app.
        </p>
        <p>
          Need help with activation or billing? Reach out on the <Link to="/contact">Support page</Link>.
        </p>
      </div>
    </main>
  )
}

export function FaqPage() {
  return (
    <main className="page">
      <section className="page-hero">
        <div className="container">
          <span className="eyebrow">Support</span>
          <h1>Frequently Asked Questions</h1>
          <p>Quick answers about purchasing, activating, and using RideAssist.</p>
        </div>
      </section>
      <div className="container" style={{ paddingBlock: '2rem', maxWidth: '48rem', display: 'grid', gap: '1.25rem' }}>
        <div>
          <h3>How do I activate my subscription after paying?</h3>
          <p>Copy the 6-digit coupon code shown after payment (also sent to WhatsApp), open RideAssist on Android, and enter it under Subscription → Activate with Coupon.</p>
        </div>
        <div>
          <h3>Which ride apps are supported?</h3>
          <p>RideAssist supports notification-based fare filtering for Uber Driver, Rapido Captain, Namma Yatri Driver, Ola Driver, inDrive Driver, and Porter Partner.</p>
        </div>
        <div>
          <h3>Still need help?</h3>
          <p>Send us a message on the <Link to="/contact">Contact page</Link> and our team will respond by email.</p>
        </div>
      </div>
    </main>
  )
}
