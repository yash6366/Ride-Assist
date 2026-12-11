import { apiRequest } from './api'

/** Backend: GET /website/payments/orders/:orderId/status */
export type OrderStatus = {
  id: string
  orderId: string
  paymentId: string | null
  amountPaise: number
  amountInr: number
  currency: string
  status: string
  verified: boolean
  planCode: string
  planName: string
  couponCode: string | null
  couponExpiresAt: string | null
  /** Whether the code was also sent to the buyer's WhatsApp number */
  whatsappDelivery: 'sent' | 'failed' | 'pending' | 'not_configured' | null
  paidAt: string | null
  createdAt: string
}

export function getOrderStatus(orderId: string, signal?: AbortSignal) {
  return apiRequest<OrderStatus>(`/website/payments/orders/${encodeURIComponent(orderId)}/status`, { signal })
}
