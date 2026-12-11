import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Info, ShieldCheck, TicketCheck } from 'lucide-react'
import { findPlan, formatRupees, plans } from '../data/plans'
import { loadRazorpay } from '../lib/razorpay'
import { errorMessage } from '../services/api'
import { createSubscriptionOrder, reportPaymentFailure, verifySubscriptionPayment } from '../services/payment.service'
import type { CheckoutCustomer } from '../services/payment.service'

const PHONE_PATTERN = /^[6-9]\d{9}$/
const EMAIL_PATTERN = /^\S+@\S+\.\S+$/

export function CheckoutPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const plan = findPlan(params.get('plan')) ?? plans[0]
  const [form, setForm] = useState<CheckoutCustomer>({ name: '', phone: '', email: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    const customer = { name: form.name.trim(), phone: form.phone, email: form.email.trim() }
    if (!customer.name || !PHONE_PATTERN.test(customer.phone) || !EMAIL_PATTERN.test(customer.email)) {
      setError('Enter a valid name, 10-digit mobile number and email address.')
      return
    }
    setLoading(true)
    let checkoutOpened = false
    try {
      const order = await createSubscriptionOrder(plan.id, customer, crypto.randomUUID())
      if (!order?.razorpayKeyId || !order.orderId || !Number.isFinite(order.amountPaise) || order.amountPaise <= 0) {
        throw new Error('The payment service returned an invalid order. Please contact support.')
      }
      const loaded = await loadRazorpay()
      if (!loaded || !window.Razorpay) throw new Error('Unable to load Razorpay Checkout.')
      let paid = false
      const checkout = new window.Razorpay({
        key: order.razorpayKeyId,
        amount: order.amountPaise,
        currency: order.currency || 'INR',
        name: 'RideAssist',
        description: `${plan.name} subscription`,
        order_id: order.orderId,
        prefill: { name: customer.name, email: customer.email, contact: `+91${customer.phone}` },
        handler: async (payment) => {
          paid = true
          setLoading(true)
          setError('')
          try {
            const result = await verifySubscriptionPayment(payment)
            if (!result?.verified) throw new Error('Payment could not be verified.')
            navigate(`/payment-success?order=${encodeURIComponent(result.razorpayOrderId)}`)
          } catch (caught) {
            setError(
              `${errorMessage(caught, 'Payment verification failed.')} Please contact support with your Razorpay payment ID: ${payment.razorpay_payment_id}`
            )
            setLoading(false)
          }
        },
        modal: {
          ondismiss: () => {
            setLoading(false)
            if (!paid) reportPaymentFailure(order.orderId, 'Checkout closed by customer').catch(() => undefined)
          },
        },
      })
      checkout.open()
      checkoutOpened = true
    } catch (caught) {
      setError(errorMessage(caught, 'Payment could not be started.'))
    } finally {
      if (!checkoutOpened) setLoading(false)
    }
  }

  return (
    <main className="page checkout-page">
      <div className="container checkout-grid">
        <form className="checkout-form" onSubmit={submit} noValidate>
          <span className="eyebrow">Secure checkout</span><h1>Complete your purchase</h1>
          <label>Full name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" placeholder="Enter your full name" /></label>
          <label>Mobile number<div className="phone-input"><span>+91</span><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} inputMode="tel" autoComplete="tel-national" placeholder="10-digit mobile number" /></div></label>
          <label>Email address<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" placeholder="you@example.com" /></label>
          {error && <div className="form-error" role="alert"><Info size={17} /> {error}</div>}
          <button className="button button-primary pay-button" type="submit" disabled={loading}>{loading ? 'Preparing payment…' : `Pay ${formatRupees(plan.price)}`}</button>
        </form>
        <aside className="order-summary">
          <h2>Order summary</h2>
          <div className="summary-plan"><span className="feature-icon"><TicketCheck size={20} /></span><div><b>{plan.name} plan</b><small>{plan.duration}</small></div></div>
          <div className="summary-row"><span>Subscription</span><b>{formatRupees(plan.price)}</b></div>
          <div className="summary-row total"><span>Total</span><b>{formatRupees(plan.price)}</b></div>
          <p><ShieldCheck size={16} /> Payment is processed securely by Razorpay.</p>
        </aside>
      </div>
    </main>
  )
}
