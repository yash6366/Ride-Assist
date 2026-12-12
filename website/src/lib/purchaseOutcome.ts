import type { OrderStatus } from '../services/coupon.service'

/** Heading for the post-checkout page: never claims success before the backend verified it and issued a code. */
export function describePurchaseOutcome(error: string | undefined, coupon: Pick<OrderStatus, 'status' | 'couponCode' | 'couponWithheld'> | undefined) {
  if (error) return { success: false, eyebrow: 'Purchase status', title: 'We could not confirm this purchase', detail: 'If money was deducted, contact support with your order reference.' }
  if (!coupon) return { success: false, eyebrow: 'Purchase status', title: 'Checking your payment…', detail: 'This usually takes a few seconds.' }
  if (coupon.status === 'failed') return { success: false, eyebrow: 'Purchase status', title: 'Payment not completed', detail: 'No activation code was issued. You can try the checkout again.' }
  if (coupon.status === 'captured' && coupon.couponWithheld) return { success: true, eyebrow: 'Verified purchase', title: 'Payment Successful!', detail: 'Your activation code is shown only in the browser tab you paid in, and is sent to your WhatsApp.' }
  if (coupon.couponCode) return { success: true, eyebrow: 'Verified purchase', title: 'Payment Successful!', detail: 'Your RideAssist subscription activation code is ready.' }
  return { success: false, eyebrow: 'Purchase status', title: 'Confirming your payment…', detail: 'Your activation code will appear here once the payment is verified.' }
}
