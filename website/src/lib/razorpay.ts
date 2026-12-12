import type { RazorpayPaymentResult } from '../services/payment.service'

export type RazorpayOptions = {
  key: string
  amount: number
  currency: string
  name: string
  description: string
  order_id: string
  prefill?: { name?: string; email?: string; contact?: string }
  handler: (payment: RazorpayPaymentResult) => void
  modal?: { ondismiss?: () => void }
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => {
      open(): void
      on?: (event: string, handler: (response: { error?: { description?: string } }) => void) => void
    }
  }
}

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js'
let loading: Promise<boolean> | null = null

export function loadRazorpay(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true)
  if (loading) return loading
  loading = new Promise((resolve) => {
    const script = document.createElement('script')
    script.src = CHECKOUT_SRC
    script.async = true
    script.onload = () => resolve(true)
    script.onerror = () => {
      loading = null
      script.remove()
      resolve(false)
    }
    document.body.appendChild(script)
  })
  return loading
}
