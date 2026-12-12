/**
 * Per-order access token issued by POST /website/payments/create-order. The backend releases the activation
 * code (and accepts a failure report) only when this token is sent as X-Order-Access-Token, so a shared or
 * leaked /payment-success?order=… link never exposes the code. Kept in sessionStorage: same tab only.
 */
const KEY_PREFIX = 'rideassist.orderAccess.'

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    return null
  }
}

export function rememberOrderAccessToken(orderId: string, token: string | undefined, storage = defaultStorage()) {
  if (!storage || !orderId || !token) return
  try {
    storage.setItem(KEY_PREFIX + orderId, token)
  } catch {
    // Storage full / blocked: the code is still shown from the verify response and sent by WhatsApp.
  }
}

export function orderAccessHeaders(orderId: string, storage = defaultStorage()): Record<string, string> {
  if (!storage || !orderId) return {}
  try {
    const token = storage.getItem(KEY_PREFIX + orderId)
    return token ? { 'X-Order-Access-Token': token } : {}
  } catch {
    return {}
  }
}
