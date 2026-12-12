import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Check, Copy, Download, Info } from 'lucide-react'
import { formatRupees } from '../data/plans'
import { errorMessage, isApiConfigured } from '../services/api'
import { getOrderStatus } from '../services/coupon.service'
import type { OrderStatus } from '../services/coupon.service'
import { describePurchaseOutcome } from '../lib/purchaseOutcome'

type LoadState = { id: string; data?: OrderStatus; error?: string }

function formatDate(iso: string | null) {
  return iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
}

export function PaymentSuccessPage() {
  const [params] = useSearchParams()
  const purchaseId = params.get('order')
  const [state, setState] = useState<LoadState | null>(null)
  const [copied, setCopied] = useState(false)

  const setupError = !isApiConfigured()
    ? 'Payment result unavailable because the API is not configured.'
    : !purchaseId ? 'Purchase reference is missing.' : ''

  useEffect(() => {
    if (setupError || !purchaseId) return
    const controller = new AbortController()
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    const load = (attempt: number) =>
      getOrderStatus(purchaseId, controller.signal).then((data) => {
        setState({ id: purchaseId, data })
        // Poll briefly while verification or WhatsApp delivery is still completing
        const awaitingCoupon = !data.couponCode && (data.status === 'created' || data.status === 'authorized')
        if ((data.whatsappDelivery === 'pending' || awaitingCoupon) && attempt < 4) {
          retryTimer = setTimeout(() => void load(attempt + 1).catch(() => undefined), 3000)
        }
      })
    load(0)
      .catch((caught) => {
        if (!controller.signal.aborted) setState({ id: purchaseId, error: errorMessage(caught, 'Unable to retrieve the verified purchase.') })
      })
    return () => {
      controller.abort()
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [purchaseId, setupError])

  const current = state?.id === purchaseId ? state : null
  const error = setupError || current?.error
  const coupon = current?.data

  const headline = describePurchaseOutcome(error, coupon)

  async function copyCoupon() {
    if (!coupon?.couponCode) return
    try {
      await navigator.clipboard.writeText(coupon.couponCode)
      setCopied(true)
    } catch {
      // Clipboard can be blocked; the code stays visible to copy by hand.
    }
  }

  return (
    <main className="page success-page">
      <div className="container">
        <div className="success-card">
          {/* Only claim success once the backend has verified the payment and issued a code. */}
          {headline.success && <div className="success-icon"><Check size={30} /></div>}
          <span className="eyebrow">{headline.eyebrow}</span>
          <h1>{headline.title}</h1><p>{headline.detail}</p>
          {error ? <div className="form-error" role="alert"><Info size={17} /> {error}</div> : coupon ? (
            <>
              <div className="success-details">
                <div><span>Order</span><b>{coupon.orderId}</b></div><div><span>Plan</span><b>{coupon.planName ?? '—'}</b></div>
                <div><span>Amount paid</span><b>{typeof coupon.amountInr === 'number' ? formatRupees(coupon.amountInr) : '—'}</b></div>
                <div><span>Purchase date</span><b>{formatDate(coupon.paidAt ?? coupon.createdAt)}</b></div>
              </div>
              {coupon.couponCode ? (
                <div className="coupon-box"><span>Activation code</span><strong>{coupon.couponCode}</strong><button type="button" onClick={copyCoupon} aria-label="Copy activation code"><Copy size={18} /> {copied ? 'Copied' : 'Copy'}</button></div>
              ) : (
                <div className="form-error"><Info size={17} /> {coupon.couponWithheld
                  ? 'For your security the activation code is only shown in the browser tab you paid in. Check your WhatsApp, or contact support with your order reference.'
                  : 'Your activation code is not available yet. Please contact support.'}</div>
              )}
              {coupon.couponCode && coupon.whatsappDelivery === 'sent' && (
                <p className="coupon-status"><span className="status-dot" /> We've also sent this code to your WhatsApp number.</p>
              )}
              {coupon.couponCode && coupon.whatsappDelivery === 'pending' && (
                <p className="coupon-status">Sending this code to your WhatsApp…</p>
              )}
              {coupon.couponCode && coupon.whatsappDelivery === 'failed' && (
                <p className="coupon-status">We couldn't send this code to WhatsApp. Please copy it now and keep it safe.</p>
              )}
              <p className="coupon-status"><span className="status-dot" /> Payment status: {coupon.status}{coupon.couponExpiresAt ? ` · Code valid until ${formatDate(coupon.couponExpiresAt)}` : ''}</p>
            </>
          ) : <div className="loading-state">Retrieving verified purchase details…</div>}
          <div className="success-actions"><Link className="button button-primary" to="/download"><Download size={18} /> Download RideAssist</Link><Link className="button button-secondary" to="/contact">How to Activate</Link></div>
        </div>
      </div>
    </main>
  )
}
