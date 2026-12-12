import { apiRequest } from './api'
import { findPlan } from '../data/plans'
import type { PlanId } from '../data/plans'
import { orderAccessHeaders, rememberOrderAccessToken } from '../lib/orderAccess'

export type CheckoutCustomer = { name: string; phone: string; email: string }

/** Backend: POST /website/payments/create-order */
export type SubscriptionOrder = {
  transactionId: string
  /** Secret for this browser only: unlocks the activation code on the status endpoint. */
  orderAccessToken?: string
  razorpayKeyId: string
  orderId: string
  amountPaise: number
  amountInr: number
  currency: string
  planCode: string
  planName: string
  idempotentReplay: boolean
}

export type RazorpayPaymentResult = {
  razorpay_payment_id: string
  razorpay_order_id: string
  razorpay_signature: string
}

/** Backend: POST /website/payments/verify */
export type VerifiedPayment = {
  verified: boolean
  alreadyProcessed: boolean
  transactionId: string
  razorpayOrderId: string
  razorpayPaymentId: string
  amountInr: number
  planCode: string
  planName: string
  couponCode: string
  couponExpiresAt: string | null
}

export async function createSubscriptionOrder(planId: PlanId, customer: CheckoutCustomer, idempotencyKey?: string) {
  const plan = findPlan(planId)
  if (!plan) throw new Error('Unknown subscription plan.')
  const order = await apiRequest<SubscriptionOrder>('/website/payments/create-order', {
    method: 'POST',
    body: JSON.stringify({
      planCode: plan.code,
      customerName: customer.name,
      customerEmail: customer.email,
      customerPhone: `+91${customer.phone}`,
      idempotencyKey,
    }),
  })
  rememberOrderAccessToken(order?.orderId, order?.orderAccessToken)
  return order
}

/** The backend checks the signature, captures the payment and issues the coupon. */
export function verifySubscriptionPayment(payment: RazorpayPaymentResult) {
  return apiRequest<VerifiedPayment>('/website/payments/verify', {
    method: 'POST',
    body: JSON.stringify({
      razorpayOrderId: payment.razorpay_order_id,
      razorpayPaymentId: payment.razorpay_payment_id,
      razorpaySignature: payment.razorpay_signature,
    }),
  })
}

/** Backend: POST /website/payments/failure — marks a pending order failed (e.g. checkout closed). */
export function reportPaymentFailure(orderId: string, reason: string) {
  return apiRequest<{ transactionId: string; status: string }>('/website/payments/failure', {
    method: 'POST',
    headers: orderAccessHeaders(orderId),
    body: JSON.stringify({ razorpayOrderId: orderId, reason }),
  })
}
