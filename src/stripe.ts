// Client helpers for the Stripe routes. Secret keys stay on the server.

export interface StripeStatus {
  active: boolean
  status: string
  customerId: string | null
  subscriptionId: string | null
  currentPeriodEnd: number | null
  cancelAtPeriodEnd: boolean
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('Could not reach the payment server. Check your connection.')
  }
  const data = await res.json().catch(() => null) as any
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Payment request failed. Try again.')
  }
  return data as T
}

export async function startAdFreeCheckout(): Promise<string> {
  const data = await post<{ url?: string }>('/api/stripe/checkout', {})
  if (typeof data.url !== 'string' || !data.url.startsWith('https://checkout.stripe.com/')) {
    throw new Error('Payment server returned an invalid checkout link.')
  }
  return data.url
}

export async function verifyCheckoutSession(sessionId: string): Promise<StripeStatus> {
  return post<StripeStatus>('/api/stripe/session', { sessionId })
}

export async function fetchStripeStatus(subscriptionId: string): Promise<StripeStatus> {
  return post<StripeStatus>('/api/stripe/status', { subscriptionId })
}

export async function openBillingPortal(customerId: string): Promise<string> {
  const data = await post<{ url?: string }>('/api/stripe/portal', { customerId })
  if (typeof data.url !== 'string' || !data.url.startsWith('https://billing.stripe.com/')) {
    throw new Error('Payment server returned an invalid billing link.')
  }
  return data.url
}
