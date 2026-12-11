import { apiRequest } from './api'

export type SupportTopic = 'Subscription support' | 'Installation support' | 'Account support'

export type SupportRequest = {
  name: string
  email: string
  topic: SupportTopic
  message: string
}

/** Backend: POST /website/support-requests (public, rate-limited) → { ticketId, createdAt } */
export function submitSupportRequest(request: SupportRequest) {
  return apiRequest<{ ticketId: string; createdAt: string }>('/website/support-requests', {
    method: 'POST',
    body: JSON.stringify(request),
  })
}
